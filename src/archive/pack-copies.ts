// Safety copies an older Screens made hold every Version as text: each is packed as the live
// store is, in a new file beside it that takes its place only once whole.
import { randomUUID } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { open, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import { StoreFailed } from "../service.js";
import { STORE_VERSION, upgrade, versionOf } from "../store-open.js";
import { PACKED, versionPacks } from "../store-pack.js";
import { copyDbName, isWayBack, listCopies, SAFETY_FOLDER } from "./safety.js";
import { inTurns, type Steps } from "./steps.js";

const kept = <A>(action: () => A) =>
  Effect.try({ try: action, catch: (cause) => new StoreFailed({ cause }) });

/** Packs each copy still kept whole, the newest first, but the one to go back with; one that
 * can't be packed stays as it is. */
export const packCopies = (dataDir: string) =>
  Effect.gen(function* () {
    for (const copy of listCopies(dataDir)) {
      if (isWayBack(copy, Date.now())) continue;
      const { name } = copy;
      const file = join(dataDir, SAFETY_FOLDER, name, copyDbName);
      yield* packCopy(file).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`Screens kept safety copy ${name} unpacked: ${failure.cause}`),
        ),
      );
    }
  });

/** Whether a copy at this version still holds text, or the room text left (it was taken while the
 * store was being packed, or before it gave that room back). */
function worthPacking(file: string): boolean {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const packs = versionPacks(db);
    return packs.anyOld() || packs.mostlyEmpty();
  } finally {
    db.close();
  }
}

/** The database `from` (at version `at`) written anew into the empty `to`, a row a step: its
 * tables as they are and every row but the Versions' text, then the steps to STORE_VERSION, then
 * each Version's text packed. No text is written, so it takes only the room of what it makes. */
function* packInto(from: Database.Database, to: Database.Database, at: number): Steps<void> {
  const made = from
    .prepare(
      "SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid",
    )
    .all() as { type: string; name: string; sql: string }[];
  for (const { sql } of made) to.exec(sql);
  to.pragma(`user_version = ${at}`);
  // In the order they were made and filled, so a row comes after those it refers to.
  for (const { name } of made.filter((item) => item.type === "table")) {
    const columns = from.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(name);
    const quoted = columns.map((column) => `"${column}"`);
    const read = quoted.map((column) =>
      name === "versions" && column === '"doc"' ? `'${PACKED}'` : column,
    );
    const row = from.prepare(`SELECT ${read} FROM "${name}" WHERE rowid = ?`).raw();
    const put = to.prepare(
      `INSERT INTO "${name}" (${quoted}) VALUES (${columns.map(() => "?").join(", ")})`,
    );
    for (const id of from.prepare(`SELECT rowid FROM "${name}" ORDER BY rowid`).pluck().all()) {
      put.run(row.get(id));
      yield;
    }
  }
  upgrade(to, at);
  yield* versionPacks(to).packOld(from);
}

/** On the disk whole, then under the copy's name; off the main thread, as both take a while. */
async function putInPlace(temp: string, file: string) {
  const handle = await open(temp, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temp, file);
}

const opened = (path: string, options?: Database.Options) =>
  Effect.acquireRelease(
    kept(() => new Database(path, options)),
    (db) => Effect.sync(() => db.close()),
  );

const packCopy = (file: string) =>
  Effect.gen(function* () {
    const at = yield* kept(() => versionOf(file));
    if (at === "new" || at > STORE_VERSION) return;
    if (at === STORE_VERSION && !(yield* kept(() => worthPacking(file)))) return;
    const folder = dirname(file);
    // A name of its own: a second Screens packing this copy never writes into the same file.
    const hidden = `.packing-${randomUUID()}.sqlite`;
    const temp = join(folder, hidden);
    const clear = (start: string) =>
      kept(() => {
        for (const name of readdirSync(folder).filter((item) => item.startsWith(start)))
          rmSync(join(folder, name), { force: true });
      });
    // What one cut short left. One still at work finds its file gone and leaves the copy as it is.
    yield* clear(".packing");
    yield* Effect.gen(function* () {
      yield* Effect.scoped(
        Effect.gen(function* () {
          const from = yield* opened(file, { readonly: true, fileMustExist: true });
          const to = yield* opened(temp);
          // The file is no one's until its rename: a crash leaves only the hidden one.
          yield* kept(() => {
            to.pragma("journal_mode = MEMORY");
            to.pragma("synchronous = OFF");
          });
          yield* inTurns(packInto(from, to, at), kept);
        }),
      );
      yield* Effect.tryPromise({
        try: () => putInPlace(temp, file),
        catch: (cause) => new StoreFailed({ cause }),
      });
      // The log of the database it replaced, empty as nothing writes to a copy.
      yield* kept(() => {
        for (const end of ["-wal", "-shm"]) rmSync(`${file}${end}`, { force: true });
      });
    }).pipe(Effect.ensuring(Effect.ignore(clear(hidden))));
  });
