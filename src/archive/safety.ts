// Safety copies: the whole store (its database and its pictures) copied into Screens' own
// data folder, on a timer and before risky acts, kept for SAFETY_DAYS. A copy appears under
// its name only once it is whole: it is filled in a hidden folder, then renamed.
import { randomUUID } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { SAFETY_DAYS } from "./keep.js";

export const SAFETY_FOLDER = "safety";
const DB = "screens-v2.sqlite";
const META = "copy.json";
export const DAY = 24 * 60 * 60 * 1000;
const EVERY_ONE_FOR = 2 * DAY;

/** Why a copy was taken. */
export type CopyReason = "timer" | "update" | "delete" | "import" | "cleanup";

export type CopyFile = {
  readonly id: string;
  readonly title: string;
  /** When it was in Deleted at the time of the copy. */
  readonly deleted?: number;
};

export type CopyInfo = {
  readonly name: string;
  readonly at: number;
  readonly reason: CopyReason;
  /** The file the act was about, by its title. */
  readonly about?: string;
  readonly files: readonly CopyFile[];
  /** What the store held, so a timer skips a copy when nothing changed. */
  readonly fingerprint?: string;
};

const reasons: readonly CopyReason[] = ["timer", "update", "delete", "import", "cleanup"];

function syncFolder(path: string) {
  if (process.platform === "win32") return;
  const handle = openSync(path, "r");
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
}

/** The files a copied database holds, whatever its version. */
function filesIn(dbPath: string): CopyFile[] {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const columns = (db.prepare("PRAGMA table_info(files)").all() as { name: string }[]).map(
      (column) => column.name,
    );
    const deleted = columns.includes("deleted") ? "deleted" : "NULL AS deleted";
    const rows = db
      .prepare(`SELECT id, title, ${deleted} FROM files ORDER BY updated DESC`)
      .all() as { id: string; title: string; deleted: number | null }[];
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      ...(row.deleted !== null && { deleted: row.deleted }),
    }));
  } finally {
    db.close();
  }
}

/** Every picture beside the database, linked (pictures never change once written), else copied. */
function carryPictures(dataDir: string, into: string) {
  const from = join(dataDir, "assets");
  const to = join(into, "assets");
  mkdirSync(to, { mode: 0o700 });
  const names = statSync(from, { throwIfNoEntry: false }) ? readdirSync(from) : [];
  for (const name of names) {
    if (name.endsWith(".part")) continue;
    try {
      linkSync(join(from, name), join(to, name));
    } catch {
      copyFileSync(join(from, name), join(to, name));
    }
  }
}

function stamp(at: number) {
  return new Date(at)
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/:/g, "-");
}

type Started = { readonly folder: string; readonly hidden: string; readonly at: number };

function begin(dataDir: string): Started {
  const folder = join(dataDir, SAFETY_FOLDER);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const hidden = join(folder, `.part-${randomUUID()}`);
  mkdirSync(hidden, { mode: 0o700 });
  return { folder, hidden, at: Date.now() };
}

function finish(
  dataDir: string,
  started: Started,
  reason: CopyReason,
  extra: { about?: string; fingerprint?: string },
): CopyInfo {
  const { folder, hidden, at } = started;
  carryPictures(dataDir, hidden);
  const base = `${stamp(at)}-${reason}`;
  let name = base;
  for (let nth = 2; statSync(join(folder, name), { throwIfNoEntry: false }); nth++)
    name = `${base}-${nth}`;
  const info: CopyInfo = {
    name,
    at,
    reason,
    ...(extra.about && { about: extra.about }),
    files: filesIn(join(hidden, DB)),
    ...(extra.fingerprint && { fingerprint: extra.fingerprint }),
  };
  writeFileSync(join(hidden, META), JSON.stringify(info), { mode: 0o600, flush: true });
  renameSync(hidden, join(folder, name));
  syncFolder(folder);
  return info;
}

/** A copy whose database is written synchronously (VACUUM INTO, before a migration). */
export function takeCopySync(
  dataDir: string,
  reason: CopyReason,
  writeDb: (target: string) => void,
  extra: { about?: string; fingerprint?: string } = {},
): CopyInfo {
  const started = begin(dataDir);
  try {
    writeDb(join(started.hidden, DB));
    return finish(dataDir, started, reason, extra);
  } finally {
    rmSync(started.hidden, { recursive: true, force: true });
  }
}

/** A copy whose database is written by SQLite's online backup, while Screens runs. */
export async function takeCopy(
  dataDir: string,
  reason: CopyReason,
  writeDb: (target: string) => Promise<unknown>,
  extra: { about?: string; fingerprint?: string } = {},
): Promise<CopyInfo> {
  const started = begin(dataDir);
  try {
    await writeDb(join(started.hidden, DB));
    return finish(dataDir, started, reason, extra);
  } finally {
    rmSync(started.hidden, { recursive: true, force: true });
  }
}

function infoOf(folder: string, name: string): CopyInfo | undefined {
  try {
    const value = JSON.parse(readFileSync(join(folder, name, META), "utf8")) as CopyInfo;
    if (value.name !== name || typeof value.at !== "number" || !reasons.includes(value.reason))
      return;
    return value;
  } catch {
    return;
  }
}

/** The copies kept, newest first. */
export function listCopies(dataDir: string): CopyInfo[] {
  const folder = join(dataDir, SAFETY_FOLDER);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter((name) => !name.startsWith("."))
    .flatMap((name) => infoOf(folder, name) ?? [])
    .sort((a, b) => b.at - a.at);
}

/** Which copies go: older than SAFETY_DAYS, and past two days all but the newest timer copy of
 * each day (a copy made before an act stays its SAFETY_DAYS). The newest copy always stays. */
export function copiesToDrop(copies: readonly CopyInfo[], now: number): string[] {
  const sorted = [...copies].sort((a, b) => b.at - a.at);
  const days = new Set<string>();
  return sorted.flatMap((copy, index) => {
    if (index === 0 || now - copy.at < EVERY_ONE_FOR) return [];
    if (now - copy.at > SAFETY_DAYS * DAY) return [copy.name];
    if (copy.reason !== "timer") return [];
    const day = new Date(copy.at).toISOString().slice(0, 10);
    if (days.has(day)) return [copy.name];
    days.add(day);
    return [];
  });
}

/** A copy made before Screens changed how it keeps files: an older Screens opens it in the
 * store's place, so it stays as it is for its days. */
export const isWayBack = (copy: CopyInfo, now: number): boolean =>
  copy.reason === "update" && now - copy.at <= SAFETY_DAYS * DAY;

/** A copy cut short (a crash mid-copy) leaves a hidden folder; one over an hour old goes. */
const PART_STALE_MS = 60 * 60 * 1000;

export function pruneCopies(dataDir: string, now: number): string[] {
  const folder = join(dataDir, SAFETY_FOLDER);
  const dropped = copiesToDrop(listCopies(dataDir), now);
  for (const name of dropped) rmSync(join(folder, name), { recursive: true, force: true });
  const names = statSync(folder, { throwIfNoEntry: false }) ? readdirSync(folder) : [];
  for (const name of names.filter((item) => item.startsWith(".part-"))) {
    const at = statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? now;
    if (now - at > PART_STALE_MS) rmSync(join(folder, name), { recursive: true, force: true });
  }
  return dropped;
}

/** A kept copy's folder, only by a name the list gives. */
export function copyFolder(dataDir: string, name: string): string | undefined {
  return listCopies(dataDir).some((copy) => copy.name === name)
    ? join(dataDir, SAFETY_FOLDER, name)
    : undefined;
}
export const copyDbName = DB;
