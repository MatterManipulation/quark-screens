// A Version is kept packed: against its file's latest whole Version (its key), so an edit costs
// what it changed. A packed row's `doc` is the JSON null and its bytes are in `packs`, where
// `key` is the revision it unpacks against (none: whole in itself). A Version from before has
// its text in `doc` and no pack.
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import type Database from "better-sqlite3";

/** What a packed row's `doc` holds; no design is this. */
const PACKED = "null";
/** A pack over one part in this many of its key starts a new key: the design has moved away. */
const KEY_SHARE = 10;
const params = {
  [constants.ZSTD_c_compressionLevel]: 6,
  [constants.ZSTD_c_windowLog]: 24,
  [constants.ZSTD_c_checksumFlag]: 1,
};

type Pack = { readonly key: number | null; readonly bytes: Buffer };

/** Reads one file's Versions as stored; the last key stays unpacked for the next. */
export function versionReader(db: Database.Database, file: string) {
  const packed = db.prepare("SELECT key, bytes FROM packs WHERE file = ? AND rev = ?");
  const packAt = (rev: number) => {
    const pack = packed.get(file, rev) as Pack | undefined;
    if (!pack) throw new Error(`Version ${rev} of file ${file} is damaged: its pack is missing.`);
    return pack;
  };
  const unpacked = (rev: number, bytes: Buffer, dictionary?: Buffer) => {
    try {
      return zstdDecompressSync(bytes, dictionary && { dictionary });
    } catch (cause) {
      throw new Error(`Version ${rev} of file ${file} is damaged: its pack doesn't open.`, {
        cause,
      });
    }
  };
  let last: { rev: number; bytes: Buffer } | undefined;
  const keyAt = (rev: number) => {
    if (last?.rev !== rev) last = { rev, bytes: unpacked(rev, packAt(rev).bytes) };
    return last.bytes;
  };
  /** A Version's design from what its row's `doc` holds; a damaged one throws, never a wrong one. */
  const at = (rev: number, doc: string): string => {
    if (doc !== PACKED) return doc;
    const { key, bytes } = packAt(rev);
    return (key === null ? keyAt(rev) : unpacked(rev, bytes, keyAt(key))).toString();
  };
  return { at, keyAt };
}

export function versionPacks(db: Database.Database) {
  const keyBefore = db.prepare(
    "SELECT k.rev, length(k.bytes) AS size FROM packs p JOIN packs k ON k.file = p.file AND k.rev = ifnull(p.key, p.rev) WHERE p.file = ? AND p.rev < ? ORDER BY p.rev DESC LIMIT 1",
  );
  // One file's reader at a time, so its key is unpacked once for the Versions that follow.
  let reading: { file: string; read: ReturnType<typeof versionReader> } | undefined;
  const readerOf = (file: string) => {
    if (reading?.file !== file) reading = { file, read: versionReader(db, file) };
    return reading.read;
  };
  const put = db.prepare("INSERT INTO packs (file, rev, key, bytes) VALUES (?, ?, ?, ?)");
  const text = db.prepare("SELECT doc FROM versions WHERE file = ? AND rev = ?").pluck();
  // The size is in the row's head: no design is read.
  const old = db.prepare(
    `SELECT file, rev FROM versions WHERE octet_length(doc) > ${PACKED.length} ORDER BY file, rev`,
  );
  const drop = db.prepare("DELETE FROM packs WHERE file = ? AND rev = ?");
  const empty = db.prepare(`UPDATE versions SET doc = '${PACKED}' WHERE file = ? AND rev = ?`);
  /** A damaged key takes no more Versions, so its file can still be edited: the next is a key. */
  const keyOrNone = (file: string, rev: number) => {
    try {
      return readerOf(file).keyAt(rev);
    } catch {
      return;
    }
  };
  const packed = (file: string, rev: number, doc: string): Pack => {
    const bytes = Buffer.from(doc);
    const key = keyBefore.get(file, rev) as { rev: number; size: number } | undefined;
    const dictionary = key && keyOrNone(file, key.rev);
    if (key && dictionary) {
      const small = zstdCompressSync(bytes, { params, dictionary });
      if (small.length * KEY_SHARE <= key.size) return { key: key.rev, bytes: small };
    }
    reading = undefined;
    return { key: null, bytes: zstdCompressSync(bytes, { params }) };
  };
  const packRow = db.transaction((file: string, rev: number, doc: string) => {
    const { key, bytes } = packed(file, rev, doc);
    put.run(file, rev, key, bytes);
    if (readerOf(file).at(rev, PACKED) === doc) empty.run(file, rev);
    else drop.run(file, rev);
  });
  return {
    /** What `doc` holds of a Version whose pack `add` then keeps. */
    held: PACKED,
    add(file: string, rev: number, doc: string) {
      const { key, bytes } = packed(file, rev, doc);
      put.run(file, rev, key, bytes);
    },
    /** Whether any Version is still kept as text. */
    anyOld: () => old.get() !== undefined,
    /** Packs every Version still kept as text, one a step, each read back before its text goes
     * (one that doesn't stays text). */
    *packOld() {
      for (const { file, rev } of old.all() as { file: string; rev: number }[]) {
        const doc = text.get(file, rev) as string | undefined;
        if (doc !== undefined && doc !== PACKED) packRow(file, rev, doc);
        yield;
      }
    },
    /** Gives the disk back what packing freed. */
    shrink() {
      const pages = (name: string) => Number(db.pragma(name, { simple: true }));
      if (pages("freelist_count") * 2 < pages("page_count")) return;
      db.exec("VACUUM");
      db.pragma("wal_checkpoint(TRUNCATE)");
    },
  };
}
