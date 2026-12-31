// Screens keeps its records in its own database file; older files are left untouched.
import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { openDatabase, STORE_VERSION, upgrade } from "./store-open.js";
import { versionPacks, versionReader } from "./store-pack.js";

export type Author = {
  readonly kind: "person" | "matter" | "quark" | "outside";
  readonly id?: string;
  readonly name: string;
};

export type FileRow = {
  readonly id: string;
  readonly title: string;
  readonly created: number;
  readonly updated: number;
  readonly archived: boolean;
  readonly rev: number;
  /** A person has edited or kept work here, so agent edits become proposals. */
  readonly touched: boolean;
};

export type VersionRow = {
  readonly file: string;
  readonly rev: number;
  readonly at: number;
  readonly by: Author | null;
  readonly note: string;
  readonly kind: "create" | "person" | "agent" | "keep" | "restore";
  /** Saved on purpose (Save a version, save_version, Keep), not cut automatically. */
  readonly saved: boolean;
};

/** How a Version is written: who, its note and kind, and whether it was saved on purpose. */
export type VersionMeta = {
  readonly by: Author | null;
  readonly note: string;
  readonly kind: VersionRow["kind"];
  /** Keep is always saved on purpose; other kinds say so. */
  readonly saved?: boolean;
};

const savedFlag = (version: VersionMeta) => (version.saved || version.kind === "keep" ? 1 : 0);

export type ProposalRow = {
  readonly file: string;
  readonly id: string;
  readonly base: number;
  /** The accepted design the proposal was made against, for an exact three-way Keep. */
  readonly baseDoc: string;
  /** Moves on each agent edit, so Keep takes only what the person reviewed. */
  readonly rev: number;
  readonly by: Author;
  readonly note: string;
  readonly at: number;
  /** The first option's design (the only one for a change without options). */
  readonly doc: string;
  /** Named options as JSON ([{ name, doc, boundary? }]), or null for one unnamed change. */
  readonly options: string | null;
  /** The agent that offered it, as its call gave it (JSON); null on a change stored before. */
  readonly agent: string | null;
  /** The agent's story lines (JSON), or null when it gave none. */
  readonly story: string | null;
};

/** A picture coming in with an imported file. */
export type ImportedAsset = {
  readonly id: string;
  readonly type: string;
  readonly w: number;
  readonly h: number;
  readonly bytes: Uint8Array;
  readonly extension: string;
};

export type ImportedFile = {
  readonly id: string;
  readonly title: string;
  readonly rev: number;
  readonly touched: boolean;
  readonly doc: string;
  readonly versions: readonly {
    readonly rev: number;
    readonly at: number;
    readonly by: Author | null;
    readonly note: string;
    readonly kind: VersionRow["kind"];
    readonly saved?: boolean;
    /** JSON in bytes (BundleVersion). */
    readonly doc: Buffer;
  }[];
  readonly notes: readonly { readonly n: number }[];
  readonly assets: readonly ImportedAsset[];
};

const decodeAuthor = (value: string | null): Author | null =>
  value === null ? null : (JSON.parse(value) as Author);

function flushFolder(path: string) {
  if (process.platform === "win32") return;
  const handle = openSync(path, "r");
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
}

export function openStore(dataDir: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const assetsDir = join(dataDir, "assets");
  mkdirSync(assetsDir, { recursive: true, mode: 0o700 });
  const db = openDatabase(dataDir);
  let packing: ReturnType<typeof versionPacks> | undefined;
  /** None while the store waits for its last step (store-open.ts): Versions are kept as text. */
  const packs = () => {
    if (!packing && db.pragma("user_version", { simple: true }) === STORE_VERSION)
      packing = versionPacks(db);
    return packing;
  };

  const q = {
    files: db.prepare(
      "SELECT id, title, created, updated, archived, rev, touched FROM files WHERE deleted IS NULL ORDER BY updated DESC",
    ),
    trash: db.prepare(
      "SELECT id, title, created, updated, archived, rev, touched, deleted FROM files WHERE deleted IS NOT NULL ORDER BY deleted DESC",
    ),
    row: db.prepare(
      "SELECT id, title, created, updated, archived, rev, touched, deleted FROM files WHERE id = ?",
    ),
    setDeleted: db.prepare("UPDATE files SET deleted = ? WHERE id = ?"),
    insertImported: db.prepare(
      "INSERT INTO files (id, title, created, updated, archived, rev, touched, doc) VALUES (?, ?, ?, ?, 0, ?, ?, ?)",
    ),
    allVersions: db.prepare(
      "SELECT rev, at, by, note, kind, saved, CAST(doc AS BLOB) AS doc FROM versions WHERE file = ? ORDER BY rev",
    ),
    fingerprint: db.prepare(
      `SELECT (SELECT group_concat(id || ':' || rev || ':' || updated || ':' || ifnull(deleted, '-') || ':' || archived || ':' || title, ',') FROM (SELECT * FROM files ORDER BY id))
        || '|' || (SELECT count(*) || ':' || ifnull(sum(length(note)), 0) FROM notes)
        || '|' || (SELECT count(*) || ':' || ifnull(max(at), 0) || ':' || ifnull(sum(rev), 0) FROM proposals)
        || '|' || (SELECT count(*) FROM assets)
        || '|' || (SELECT count(*) || ':' || ifnull(max(at), 0) FROM reviews)
        || '|' || (SELECT ifnull(sum(saved), 0) FROM versions) AS print`,
    ),
    doc: db.prepare("SELECT doc FROM files WHERE id = ?"),
    insertFile: db.prepare(
      "INSERT INTO files (id, title, created, updated, archived, rev, touched, doc) VALUES (?, ?, ?, ?, 0, ?, ?, ?)",
    ),
    writeFile: db.prepare(
      "UPDATE files SET doc = ?, rev = ?, updated = ?, touched = MAX(touched, ?) WHERE id = ?",
    ),
    rename: db.prepare("UPDATE files SET title = ?, updated = ? WHERE id = ?"),
    archive: db.prepare("UPDATE files SET archived = ? WHERE id = ?"),
    remove: db.prepare("DELETE FROM files WHERE id = ?"),
    insertVersion: db.prepare(
      // A revision cut again takes its old pack with it (the cascade). Only a file's newest
      // revision is; one that others are packed against is refused (the packs table's own key).
      "INSERT OR REPLACE INTO versions (file, rev, at, by, note, kind, doc, saved) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    versions: db.prepare(
      "SELECT file, rev, at, by, note, kind, saved FROM versions WHERE file = ? ORDER BY rev DESC LIMIT ? OFFSET ?",
    ),
    versionRow: db.prepare(
      "SELECT file, rev, at, by, note, kind, saved FROM versions WHERE file = ? AND rev = ?",
    ),
    markSaved: db.prepare("UPDATE versions SET saved = 1 WHERE file = ? AND rev = ?"),
    latestSaved: db.prepare(
      "SELECT v.file, max(v.rev) AS rev FROM versions v JOIN files f ON f.id = v.file WHERE v.saved = 1 AND f.deleted IS NULL GROUP BY v.file",
    ),
    version: db.prepare("SELECT doc FROM versions WHERE file = ? AND rev = ?"),
    proposals: db.prepare(
      "SELECT file, id, base, base_doc AS baseDoc, rev, by, note, at, doc, options, agent, story FROM proposals WHERE file = ? ORDER BY at",
    ),
    allProposals: db.prepare("SELECT file, id, base, rev, by, note, at FROM proposals ORDER BY at"),
    putProposal: db.prepare(
      "INSERT OR REPLACE INTO proposals (file, id, base, base_doc, rev, by, note, at, doc, options, agent, story) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    dropProposal: db.prepare("DELETE FROM proposals WHERE file = ? AND id = ?"),
    asset: db.prepare("SELECT id, type, w, h, bytes, file FROM assets WHERE id = ?"),
    putAsset: db.prepare(
      "INSERT OR IGNORE INTO assets (id, type, w, h, bytes, file) VALUES (?, ?, ?, ?, ?, ?)",
    ),
    notes: db.prepare("SELECT note FROM notes WHERE file = ? ORDER BY n"),
    putNote: db.prepare("INSERT OR REPLACE INTO notes (file, n, note) VALUES (?, ?, ?)"),
    dropNote: db.prepare("DELETE FROM notes WHERE file = ? AND n = ?"),
    review: db.prepare("SELECT rev, at FROM reviews WHERE file = ?"),
    reviews: db.prepare("SELECT file, rev, at FROM reviews ORDER BY at DESC"),
    putReview: db.prepare("INSERT OR REPLACE INTO reviews (file, rev, at) VALUES (?, ?, ?)"),
    dropReview: db.prepare("DELETE FROM reviews WHERE file = ?"),
  };

  type RawFile = Omit<FileRow, "archived" | "touched"> & { archived: number; touched: number };
  /** Writes a picture's file unless it is there; true when this call wrote it. */
  const writeAssetFile = (name: string, bytes: Uint8Array): boolean => {
    const target = join(assetsDir, name);
    if (lstatSync(target, { throwIfNoEntry: false })) return false;
    const temp = join(assetsDir, `${randomUUID()}.part`);
    try {
      writeFileSync(temp, bytes, { mode: 0o600, flag: "wx", flush: true });
      renameSync(temp, target);
      flushFolder(assetsDir);
    } catch (error) {
      rmSync(temp, { force: true });
      throw error;
    }
    return true;
  };
  const insertVersion = (
    id: string,
    v: { rev: number; at: number; doc: string | Buffer } & VersionMeta,
  ) => {
    const packed = packs();
    q.insertVersion.run(
      id,
      v.rev,
      v.at,
      v.by && JSON.stringify(v.by),
      v.note,
      v.kind,
      packed ? packed.held : v.doc.toString(),
      savedFlag(v),
    );
    packed?.add(id, v.rev, v.doc);
  };
  const insertFile = (row: ImportedFile, now: number) => {
    q.insertImported.run(row.id, row.title, now, now, row.rev, row.touched ? 1 : 0, row.doc);
    for (const v of row.versions) insertVersion(row.id, v);
    for (const note of row.notes) q.putNote.run(row.id, note.n, JSON.stringify(note));
  };
  const rowOf = (row: RawFile): FileRow => ({
    id: row.id,
    title: row.title,
    created: row.created,
    updated: row.updated,
    rev: row.rev,
    archived: row.archived === 1,
    touched: row.touched === 1,
  });
  type RawVersion = Omit<VersionRow, "by" | "saved"> & { by: string | null; saved: number };
  const versionOf = (row: RawVersion): VersionRow => ({
    ...row,
    by: decodeAuthor(row.by),
    saved: row.saved === 1,
  });
  type RawProposal = Omit<ProposalRow, "by"> & { by: string };

  return {
    assetsDir,
    close: () => db.close(),
    /** Files not in Deleted, newest first. */
    files(): FileRow[] {
      return (q.files.all() as RawFile[]).map(rowOf);
    },
    /** Files in Deleted, the last deleted first. */
    trash(): (FileRow & { readonly deleted: number })[] {
      return (q.trash.all() as (RawFile & { deleted: number })[]).map((row) => ({
        ...rowOf(row),
        deleted: row.deleted,
      }));
    },
    /** One file's row, in Deleted or not. */
    row(id: string): (FileRow & { readonly deleted: number | null }) | undefined {
      const row = q.row.get(id) as (RawFile & { deleted: number | null }) | undefined;
      return row && { ...rowOf(row), deleted: row.deleted };
    },
    /** Moves a file to Deleted (a time), or back (null). Nothing of it goes. */
    setDeleted: (id: string, at: number | null) => q.setDeleted.run(at, id),
    /** A file brought in whole (a `.screens` archive or a safety copy): its pictures, Versions
     * and notes in one transaction, so a failed import leaves nothing behind. */
    importFile(row: ImportedFile) {
      const now = Date.now();
      // Picture files go to disk first (a row never names a file that isn't there); if the
      // transaction then fails, the files this import wrote that no row names go again.
      const written: { id: string; name: string }[] = [];
      try {
        for (const asset of row.assets) {
          const name = `${asset.id}.${asset.extension}`;
          if (writeAssetFile(name, asset.bytes)) written.push({ id: asset.id, name });
        }
        db.transaction(() => {
          for (const a of row.assets)
            q.putAsset.run(a.id, a.type, a.w, a.h, a.bytes.length, `${a.id}.${a.extension}`);
          insertFile(row, now);
        })();
      } catch (error) {
        for (const item of written)
          if (!q.asset.get(item.id)) rmSync(join(assetsDir, item.name), { force: true });
        throw error;
      }
    },
    /** Every saved Version of a file with its design as stored, in bytes, oldest first. */
    allVersions(id: string): (VersionRow & { readonly doc: Buffer })[] {
      const read = versionReader(db, id).bytesAt;
      return (q.allVersions.all(id) as (Omit<RawVersion, "file"> & { doc: Buffer })[]).map(
        (row) => ({ ...versionOf({ ...row, file: id }), doc: read(row.rev, row.doc) }),
      );
    },
    /** What the store holds, in short: it moves with every change a safety copy would keep. */
    fingerprint(): string {
      return (q.fingerprint.get() as { print: string | null }).print ?? "";
    },
    /** SQLite's online backup of the whole database to `path`. */
    backup: (path: string) => db.backup(path),
    doc(id: string): string | undefined {
      return (q.doc.get(id) as { doc: string } | undefined)?.doc;
    },
    create(row: {
      id: string;
      title: string;
      doc: string;
      by: Author | null;
      touched: boolean;
      note: string;
    }) {
      const now = Date.now();
      db.transaction(() => {
        q.insertFile.run(row.id, row.title, now, now, 1, row.touched ? 1 : 0, row.doc);
        insertVersion(row.id, {
          rev: 1,
          at: now,
          by: row.by,
          note: row.note,
          kind: "create",
          doc: row.doc,
        });
      })();
    },
    /** Write the current document; a Version is kept only when `version` is given. */
    write(id: string, rev: number, doc: string, touched: boolean, version?: VersionMeta) {
      const now = Date.now();
      db.transaction(() => {
        q.writeFile.run(doc, rev, now, touched ? 1 : 0, id);
        if (version) insertVersion(id, { ...version, rev, at: now, doc });
      })();
    },
    rename: (id: string, title: string) => q.rename.run(title, Date.now(), id),
    archive: (id: string, archived: boolean) => q.archive.run(archived ? 1 : 0, id),
    /** Deletes a file for good, with its Versions, proposals and notes. */
    remove: (id: string) => q.remove.run(id),
    versions(id: string, limit: number, offset: number): VersionRow[] {
      return (q.versions.all(id, limit, offset) as RawVersion[]).map(versionOf);
    },
    /** One Version's facts without its design. */
    versionRow(id: string, rev: number): VersionRow | undefined {
      const row = q.versionRow.get(id, rev) as RawVersion | undefined;
      return row && versionOf(row);
    },
    /** An automatic Version named as saved on purpose, as it stands. */
    markSaved: (id: string, rev: number) => q.markSaved.run(id, rev),
    /** The newest Version saved on purpose, per file that has one (files in Deleted aside). */
    latestSaved(): Map<string, number> {
      const rows = q.latestSaved.all() as { file: string; rev: number }[];
      return new Map(rows.map((row) => [row.file, row.rev]));
    },
    version(id: string, rev: number): string | undefined {
      const row = q.version.get(id, rev) as { doc: string } | undefined;
      return row && versionReader(db, id).at(rev, row.doc);
    },
    /** Whether it is still as an older Screens left it: a whole copy comes before packOld. */
    waiting: () => packs() === undefined,
    /** Packs the Versions an older Screens kept as text, one a step (store-pack.ts), after the
     * store's last step if that waited. */
    *packOld() {
      if (!packs()) upgrade(db, STORE_VERSION - 1);
      yield* packs()?.packOld() ?? [];
    },
    shrink: () => packs()?.shrink(),
    proposals(file: string): ProposalRow[] {
      return (q.proposals.all(file) as RawProposal[]).map((row) => ({
        ...row,
        by: JSON.parse(row.by) as Author,
      }));
    },
    allProposals(): Omit<ProposalRow, "doc" | "baseDoc" | "options" | "agent" | "story">[] {
      return (q.allProposals.all() as RawProposal[]).map((row) => ({
        ...row,
        by: JSON.parse(row.by) as Author,
      }));
    },
    putProposal(row: ProposalRow) {
      q.putProposal.run(
        row.file,
        row.id,
        row.base,
        row.baseDoc,
        row.rev,
        JSON.stringify(row.by),
        row.note,
        row.at,
        row.doc,
        row.options,
        row.agent,
        row.story,
      );
    },
    dropProposal: (file: string, id: string) => q.dropProposal.run(file, id),
    asset(id: string) {
      return q.asset.get(id) as
        | { id: string; type: string; w: number; h: number; bytes: number; file: string }
        | undefined;
    },
    /** Content-addressed: the same bytes are kept once. */
    putAsset(id: string, type: string, w: number, h: number, bytes: Uint8Array, extension: string) {
      const name = `${id}.${extension}`;
      writeAssetFile(name, bytes);
      q.putAsset.run(id, type, w, h, bytes.length, name);
      return name;
    },
    /** A file's notes as stored JSON text, by number. */
    notes(file: string): string[] {
      return (q.notes.all(file) as { note: string }[]).map((row) => row.note);
    },
    /** Write notes in one go (a pin, or every note a Keep resolved). */
    putNotes(file: string, notes: readonly { readonly n: number }[]) {
      db.transaction(() => {
        for (const note of notes) q.putNote.run(file, note.n, JSON.stringify(note));
      })();
    },
    dropNote: (file: string, n: number) => q.dropNote.run(file, n),
    review(file: string): { rev: number; at: number } | undefined {
      return q.review.get(file) as { rev: number; at: number } | undefined;
    },
    reviews(): { file: string; rev: number; at: number }[] {
      return q.reviews.all() as { file: string; rev: number; at: number }[];
    },
    putReview: (file: string, rev: number, at: number) => q.putReview.run(file, rev, at),
    dropReview: (file: string) => q.dropReview.run(file),
    assetBytes(id: string): Buffer | undefined {
      const row = q.asset.get(id) as { file: string } | undefined;
      return row ? readFileSync(join(assetsDir, row.file)) : undefined;
    },
  };
}

export type Store = ReturnType<typeof openStore>;
