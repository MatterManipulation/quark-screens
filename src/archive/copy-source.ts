// Reads one file out of a safety copy, read-only, whatever version its database was at.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { Asset, DesignFile } from "../model/types.js";
import type { Author, VersionRow } from "../store.js";
import { versionReader } from "../store-pack.js";
import type { Source } from "./collect.js";
import { copyDbName } from "./safety.js";

const types: readonly Asset["type"][] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "font/woff2",
];

const hasTable = (db: Database.Database, name: string) =>
  db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name) !==
  undefined;

/** The file `id` in the copy at `folder` as a Source, or why it can't be read. */
export function sourceInCopy(
  folder: string,
  id: string,
  decode: (text: string) => DesignFile | undefined,
): Source | string {
  const db = new Database(join(folder, copyDbName), { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT title, rev, touched, doc FROM files WHERE id = ?").get(id) as
      | { title: string; rev: number; touched: number; doc: string }
      | undefined;
    if (!row) return "That file isn't in this safety copy.";
    const doc = decode(row.doc);
    if (!doc) return "That file's design doesn't read in this safety copy.";
    // A copy from before Versions said they were saved on purpose has no `saved`.
    const columns = db.pragma("table_info(versions)") as { name: string }[];
    const saved = columns.some(({ name }) => name === "saved") ? "saved" : "0 AS saved";
    const read = hasTable(db, "packs")
      ? versionReader(db, id).bytesAt
      : (_rev: number, bytes: Buffer) => bytes;
    const versions = (
      db
        .prepare(
          `SELECT rev, at, by, note, kind, ${saved}, CAST(doc AS BLOB) AS doc FROM versions WHERE file = ? ORDER BY rev`,
        )
        .all(id) as {
        rev: number;
        at: number;
        by: string | null;
        note: string;
        kind: VersionRow["kind"];
        doc: Buffer;
        saved: number;
      }[]
    ).map((version) => ({
      rev: version.rev,
      at: version.at,
      by: version.by === null ? null : (JSON.parse(version.by) as Author),
      note: version.note,
      kind: version.kind,
      saved: version.saved === 1 || version.kind === "keep",
      doc: read(version.rev, version.doc),
    }));
    const notes = hasTable(db, "notes")
      ? (
          db.prepare("SELECT note FROM notes WHERE file = ? ORDER BY n").all(id) as {
            note: string;
          }[]
        ).map((item) => item.note)
      : [];
    const assets = new Map(
      (
        db.prepare("SELECT id, type, file FROM assets").all() as {
          id: string;
          type: string;
          file: string;
        }[]
      ).map((item) => [item.id, item]),
    );
    return {
      title: row.title,
      rev: row.rev,
      touched: row.touched === 1,
      doc,
      versions,
      notes,
      asset: (assetId) => {
        const item = assets.get(assetId);
        const type = types.find((t) => t === item?.type);
        if (!item || !type || item.file.includes("/") || item.file.includes("\\")) return;
        const path = join(folder, "assets", item.file);
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return;
        return { type, bytes: readFileSync(path) };
      },
    };
  } finally {
    db.close();
  }
}
