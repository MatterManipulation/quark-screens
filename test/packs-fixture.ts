// A store as Screens left it before Versions were packed (version 6): each design as text.
import { join } from "node:path";
import Database from "better-sqlite3";
import { openStore } from "../src/store.js";

export const DB = "screens-v2.sqlite";

/** `dir`'s store back to version 6, every Version's design as text in its row. */
export function backToText(dir: string) {
  const store = openStore(dir);
  const texts = [...store.files(), ...store.trash()].flatMap(({ id }) =>
    store.allVersions(id).map(({ rev, doc }) => ({ id, rev, doc })),
  );
  store.close();
  const raw = new Database(join(dir, DB));
  const put = raw.prepare("UPDATE versions SET doc = ? WHERE file = ? AND rev = ?");
  for (const { id, rev, doc } of texts) put.run(doc, id, rev);
  raw.exec("DROP TABLE packs");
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
