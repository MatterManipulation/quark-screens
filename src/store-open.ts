// Opening Screens' database the kit's way (quark contract, "A database of its own"): its
// version is read without write access; a newer or unknown one is refused untouched; an older
// one is copied whole into a safety copy before any step (but see WITHOUT_COPY); then each
// step runs in its own transaction with its version.
import { statSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { takeCopySync } from "./archive/safety.js";

export const DB_NAME = "screens-v2.sqlite";

const STEPS: readonly string[] = [
  // 1: files, their Versions, waiting proposals and pictures.
  `CREATE TABLE files (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    rev INTEGER NOT NULL,
    touched INTEGER NOT NULL DEFAULT 0 CHECK (touched IN (0, 1)),
    doc TEXT NOT NULL CHECK (json_valid(doc))
  ) STRICT;
  CREATE TABLE versions (
    file TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    at INTEGER NOT NULL,
    by TEXT CHECK (by IS NULL OR json_valid(by)),
    note TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('create', 'person', 'agent', 'keep', 'restore')),
    doc TEXT NOT NULL CHECK (json_valid(doc)),
    PRIMARY KEY (file, rev)
  ) STRICT;
  CREATE TABLE proposals (
    file TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    base INTEGER NOT NULL,
    base_doc TEXT NOT NULL CHECK (json_valid(base_doc)),
    rev INTEGER NOT NULL,
    by TEXT NOT NULL CHECK (json_valid(by)),
    note TEXT NOT NULL,
    at INTEGER NOT NULL,
    doc TEXT NOT NULL CHECK (json_valid(doc)),
    PRIMARY KEY (file, id)
  ) STRICT;
  CREATE TABLE assets (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    w INTEGER NOT NULL,
    h INTEGER NOT NULL,
    bytes INTEGER NOT NULL,
    file TEXT NOT NULL
  ) STRICT;`,
  // 2: a proposal may hold named options.
  "ALTER TABLE proposals ADD COLUMN options TEXT CHECK (options IS NULL OR json_valid(options))",
  // 3: notes pinned on a design, and the Version shared for review.
  `CREATE TABLE notes (
    file TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    note TEXT NOT NULL CHECK (json_valid(note)),
    PRIMARY KEY (file, n)
  ) STRICT;
  CREATE TABLE reviews (
    file TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    at INTEGER NOT NULL
  ) STRICT;`,
  // 4: a deleted file waits in Deleted (when it was deleted) until it is restored or deleted
  // for good.
  "ALTER TABLE files ADD COLUMN deleted INTEGER",
  // 5: a Version someone saved on purpose (Save a version, save_version, Keep), apart from the
  // automatic ones every agent edit and each ten minutes of a person's edits cut: files that
  // link this one as a library are offered only these.
  `ALTER TABLE versions ADD COLUMN saved INTEGER NOT NULL DEFAULT 0 CHECK (saved IN (0, 1));
  UPDATE versions SET saved = 1 WHERE kind = 'keep';`,
  // 6: a waiting change keeps the agent that offered it (told when the person answers; none on
  // a change stored before), and its story: what to look for on each screen or component.
  `ALTER TABLE proposals ADD COLUMN agent TEXT CHECK (agent IS NULL OR json_valid(agent));
  ALTER TABLE proposals ADD COLUMN story TEXT CHECK (story IS NULL OR json_valid(story));`,
  // 7: a packed Version's bytes (store-pack.ts), in a table of its own: a column added to
  // versions has SQLite read and check every design in it first. A key can't be replaced or
  // go while another Version is packed against it.
  `CREATE TABLE packs (
    file TEXT NOT NULL,
    rev INTEGER NOT NULL,
    key INTEGER,
    bytes BLOB NOT NULL,
    PRIMARY KEY (file, rev),
    FOREIGN KEY (file, rev) REFERENCES versions(file, rev) ON DELETE CASCADE,
    FOREIGN KEY (file, key) REFERENCES packs(file, rev)
  ) STRICT;`,
];
export const STORE_VERSION = STEPS.length;
/** Steps taken without the copy the quark contract asks for before any step (rule 3 of "A
 * database of its own"). Step 7 only creates an empty table, in one transaction with its
 * version: it reads and changes no row, so failing or cut short it leaves version 6 as it was.
 * A copy here could cost the start itself: Matter gives it ten seconds, the designs alone take
 * six of them on a large store, and copying its 1.9 GB took two to six more. What is given up
 * is a copy an older Screens opens. That is so of the "update" copies other steps take too: the
 * hourly check packs them like the rest (pack-copies.ts), and only a Screens that knows step 7
 * opens them then. It is meant: each would hold the disk for as long as it is kept. The first
 * change to a Version (packing) still waits for a whole safety copy (packVersions). A step that
 * touches what is stored never belongs here. */
const WITHOUT_COPY: ReadonlySet<number> = new Set([7]);
const copyFirst = (at: number) =>
  STEPS.some((_step, index) => index >= at && !WITHOUT_COPY.has(index + 1));

/** The version the database holds, read without write access; "new" where there is none. */
export function versionOf(file: string): number | "new" {
  if (statSync(file, { throwIfNoEntry: false }) === undefined) return "new";
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const at = Number(db.pragma("user_version", { simple: true }));
    if (at !== 0) return at;
    return db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get() === undefined ? "new" : 0;
  } finally {
    db.close();
  }
}

/** Brings an open database from version `at` to STORE_VERSION, a transaction a step. */
export function upgrade(db: Database.Database, at: number) {
  for (const [index, step] of STEPS.entries())
    if (index >= at)
      db.transaction(() => {
        db.exec(step);
        db.pragma(`user_version = ${index + 1}`);
      })();
}

/** Opens the database at STORE_VERSION: newer or unknown refused untouched, older copied first
 * (but see WITHOUT_COPY). */
export function openDatabase(dataDir: string): Database.Database {
  const file = join(dataDir, DB_NAME);
  const stat = statSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error("Screens' database path is not a file.");
  const at = versionOf(file);
  if (at !== "new" && at > STORE_VERSION)
    throw new Error(
      `This Screens database (version ${at}) was written by a newer Screens (this one reads ${STORE_VERSION}). Update Screens to open it.`,
    );
  if (at !== "new" && at < 1) throw new Error("This database isn't one Screens keeps.");
  if (at !== "new" && copyFirst(at))
    takeCopySync(dataDir, "update", (target) => {
      const source = new Database(file, { readonly: true, fileMustExist: true });
      try {
        source.prepare("VACUUM INTO ?").run(target);
      } finally {
        source.close();
      }
    });
  const db = new Database(file);
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    upgrade(db, at === "new" ? 0 : at);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
