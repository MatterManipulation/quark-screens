// Safety copies an older Screens made hold every Version as text: each is packed as the live
// store is, in a new file beside it that takes its place only once whole.
import { rmSync } from "node:fs";
import { copyFile, open, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import { StoreFailed } from "../service.js";
import { STORE_VERSION, upgrade, versionOf } from "../store-open.js";
import { versionPacks } from "../store-pack.js";
import { copyDbName, listCopies, SAFETY_FOLDER } from "./safety.js";
import { inTurns } from "./steps.js";

const kept = <A>(action: () => A) =>
  Effect.try({ try: action, catch: (cause) => new StoreFailed({ cause }) });

/** Packs each copy still kept whole, the newest first; one that can't be packed stays as it is. */
export const packCopies = (dataDir: string) =>
  Effect.gen(function* () {
    for (const { name } of listCopies(dataDir)) {
      const file = join(dataDir, SAFETY_FOLDER, name, copyDbName);
      yield* packCopy(file).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`Screens kept safety copy ${name} unpacked: ${failure.cause}`),
        ),
      );
    }
  });

/** Whether a copy at this version has Versions still kept as text (taken before they were packed). */
function holdsText(file: string): boolean {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return versionPacks(db).anyOld();
  } finally {
    db.close();
  }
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

const packCopy = (file: string) =>
  Effect.gen(function* () {
    const at = yield* kept(() => versionOf(file));
    if (at === "new" || at > STORE_VERSION) return;
    if (at === STORE_VERSION && !(yield* kept(() => holdsText(file)))) return;
    const temp = join(dirname(file), ".packing.sqlite");
    const clear = kept(() => {
      for (const end of ["", "-journal", "-wal", "-shm"]) rmSync(`${temp}${end}`, { force: true });
    });
    // One cut short left its files; its journal or log would be played into the new one.
    yield* clear;
    yield* Effect.gen(function* () {
      yield* Effect.tryPromise({
        try: () => copyFile(file, temp),
        catch: (cause) => new StoreFailed({ cause }),
      });
      yield* Effect.scoped(
        Effect.gen(function* () {
          const db = yield* Effect.acquireRelease(
            kept(() => new Database(temp)),
            (open) => Effect.sync(() => open.close()),
          );
          // The file is no one's until its rename: a crash leaves only the hidden one.
          yield* kept(() => {
            db.pragma("journal_mode = DELETE");
            db.pragma("synchronous = OFF");
            upgrade(db, at);
          });
          const packs = versionPacks(db);
          yield* inTurns(packs.packOld(), kept);
          yield* kept(packs.shrink);
        }),
      );
      yield* Effect.tryPromise({
        try: () => putInPlace(temp, file),
        catch: (cause) => new StoreFailed({ cause }),
      });
    }).pipe(Effect.ensuring(Effect.ignore(clear)));
  });
