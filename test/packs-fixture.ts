// A store as Screens left it before Versions were packed (version 6): each design as text.
import { join } from "node:path";
import Database from "better-sqlite3";
import { openStore } from "../src/store.js";
import { STORE_VERSION, upgrade, versionOf } from "../src/store-open.js";
import { versionReader } from "../src/store-pack.js";

export const DB = "screens-v2.sqlite";

/** `dir`'s store back to version 6, every Version's design as text in its row. */
export function backToText(dir: string) {
  const store = openStore(dir);
  const texts = [...store.files(), ...store.trash()].flatMap(({ id }) =>
    store.allVersions(id).map(({ rev, doc }) => ({ id, rev, doc: doc.toString() })),
  );
  store.close();
  const raw = new Database(join(dir, DB));
  const put = raw.prepare("UPDATE versions SET doc = ? WHERE file = ? AND rev = ?");
  for (const { id, rev, doc } of texts) put.run(doc, id, rev);
  raw.exec("DROP TABLE IF EXISTS packs");
  raw.pragma("user_version = 6");
  raw.close();
}

/** How many Versions the database at `path` still keeps as text. */
export function textLeft(path: string): number {
  const db = new Database(path, { readonly: true });
  try {
    return db.prepare("SELECT count(*) FROM versions WHERE doc <> 'null'").pluck().get() as number;
  } finally {
    db.close();
  }
}

/** What takes a text store back from version `n + 1` to `n`. */
const BACK: Readonly<Record<number, string>> = {
  5: "ALTER TABLE proposals DROP COLUMN agent; ALTER TABLE proposals DROP COLUMN story",
  4: "ALTER TABLE versions DROP COLUMN saved",
  3: "ALTER TABLE files DROP COLUMN deleted",
  2: "DROP TABLE notes; DROP TABLE reviews",
  1: "ALTER TABLE proposals DROP COLUMN options",
};

/** The text store at `path` (version 6) as version `at` kept it. */
export function backToVersion(path: string, at: number) {
  const db = new Database(path);
  for (let n = 5; n >= at; n--) db.exec(BACK[n] as string);
  db.pragma(`user_version = ${at}`);
  db.close();
}

/** Every row and column of every table at `path`, brought to this version in memory as opening
 * it would, each Version with its design. */
export function contents(path: string) {
  const at = versionOf(path);
  const file = new Database(path, { readonly: true });
  const image = file.serialize();
  file.close();
  // Its header's "has a log" (2) to "has none" (1): one in memory can't have a log.
  const db = new Database(image.fill(1, 18, 20));
  try {
    if (at !== "new" && at < STORE_VERSION) upgrade(db, at);
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name");
    const all = (tables.pluck().all() as string[]).map((name) => [
      name,
      db.prepare(`SELECT * FROM ${name}`).all() as Record<string, unknown>[],
    ]);
    const { packs: _packs, ...rows } = Object.fromEntries(all) as Record<string, object[]>;
    const versions = (rows.versions as { file: string; rev: number; doc: string }[]).map((row) => ({
      ...row,
      doc: versionReader(db, row.file).at(row.rev, row.doc),
    }));
    return { ...rows, versions };
  } finally {
    db.close();
  }
}
