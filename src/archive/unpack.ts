// Reads a `.screens` archive and checks it whole before anything is written: the manifest,
// every part's hash, every picture's type, and the design itself. A bad archive is refused
// with one plain line saying why.
import { strFromU8, unzipSync } from "fflate";
import { assetId, sniff } from "../assets.js";
import { readNote } from "../model/comments.js";
import { isIcon } from "../model/icons.js";
import { like } from "../model/like.js";
import type { Asset, DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import type { VersionRow } from "../store.js";
import {
  ARCHIVE_FORMAT,
  archiveLimits,
  assetIdPattern,
  assetPathIn,
  type Bundle,
  type BundleAsset,
  type BundleVersion,
  type Manifest,
  sha256,
  versionPathIn,
  versionsFolder,
} from "./format.js";
import { countsOf } from "./pack.js";
import { atOnce, type Steps } from "./steps.js";

export type Unpacked =
  | { readonly ok: true; readonly bundle: Bundle; readonly manifest: Manifest }
  | { readonly ok: false; readonly reason: string };

const DAMAGED = "This isn't a Screens file, or it's damaged.";
const types: readonly Asset["type"][] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "font/woff2",
];
const kinds: readonly VersionRow["kind"][] = ["create", "person", "agent", "keep", "restore"];

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const whole = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min;
/** A revision: a whole number from 1 within the store's bounds. */
const revision = (value: unknown): value is number =>
  whole(value, 1) && (value as number) <= archiveLimits.rev;
const hex = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

function parse(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    return undefined;
  }
}

/** Why an archive is more than Screens opens, by its list of entries alone, none unpacked. */
export function tooLarge(bytes: Uint8Array): string | undefined {
  if (bytes.byteLength > archiveLimits.fileBytes) return "This file is too large to open.";
  let count = 0;
  let total = 0;
  unzipSync(bytes, {
    filter: (file) => {
      count += 1;
      // An entry stored as it is gives its `size`, whatever `originalSize` claims.
      total += Math.max(file.size, file.originalSize);
      return false;
    },
  });
  return count > archiveLimits.entries || total > archiveLimits.unpackedBytes
    ? "This file holds more than Screens opens at once."
    : undefined;
}

/** The archive's entries but its Versions, refused unread when all would unpack past the limits. */
function entriesOf(bytes: Uint8Array): Record<string, Uint8Array> | string {
  try {
    return (
      tooLarge(bytes) ??
      unzipSync(bytes, { filter: (file) => !file.name.startsWith(versionsFolder) })
    );
  } catch {
    return DAMAGED;
  }
}

/** One Version's entry, unpacked only when it is read: all of them at once are most of a large
 * archive, held beside the Versions already read. */
function versionBytes(bytes: Uint8Array, rev: number): Uint8Array | undefined {
  const name = versionPathIn(rev);
  try {
    return unzipSync(bytes, { filter: (file) => file.name === name })[name];
  } catch {
    return undefined;
  }
}

function manifestOf(value: unknown): Manifest | string {
  if (!record(value) || value.kind !== "screens-file" || !whole(value.format, 1)) return DAMAGED;
  if (value.format > ARCHIVE_FORMAT)
    return "This file was saved by a newer Screens. Update Screens to open it.";
  const assets = value.assets;
  const versions = value.versions;
  if (
    typeof value.title !== "string" ||
    !revision(value.rev) ||
    typeof value.touched !== "boolean" ||
    !record(value.counts) ||
    !record(value.doc) ||
    !hex(value.doc.sha256) ||
    !Array.isArray(assets) ||
    !Array.isArray(versions) ||
    (value.notes !== undefined && !(record(value.notes) && hex(value.notes.sha256)))
  )
    return DAMAGED;
  if (versions.length > archiveLimits.versions) return "This file holds too many Versions.";
  return value as unknown as Manifest;
}

function assetsOf(
  manifest: Manifest,
  entries: Record<string, Uint8Array>,
): Map<string, BundleAsset> | string {
  const out = new Map<string, BundleAsset>();
  let remainingFontDecoded = archiveLimits.fontDecodedBytes;
  for (const item of manifest.assets as readonly unknown[]) {
    if (!record(item) || typeof item.id !== "string" || !assetIdPattern.test(item.id))
      return DAMAGED;
    const type = types.find((t) => t === item.type);
    if (!type || !hex(item.sha256) || out.has(item.id)) return DAMAGED;
    const bytes = entries[assetPathIn(item.id, type)];
    if (!bytes) return "A picture it lists is missing.";
    if (sha256(bytes) !== item.sha256) return "A picture in it is damaged.";
    if (type === "font/woff2" && remainingFontDecoded <= 0)
      return "This file holds more font data than Screens opens at once.";
    const found = sniff(
      bytes,
      type === "font/woff2" ? { maxFontDecodedBytes: remainingFontDecoded } : undefined,
    );
    if (found?.type !== type)
      return type === "font/woff2"
        ? "A font in it isn't valid or exceeds Screens' font size limit."
        : "A picture in it isn't the kind it says.";
    if (type === "font/woff2") remainingFontDecoded -= found.decompressedBytes ?? 0;
    if (found.clean && sha256(found.clean) !== sha256(bytes))
      return "A picture in it isn't a safe canonical SVG.";
    // A picture's ID is its content's hash everywhere Screens keeps one: an ID that names
    // other bytes could stand in for another file's picture in the shared store.
    if (assetId(bytes) !== item.id) return "A picture in it doesn't match its name.";
    out.set(item.id, { type, bytes });
  }
  return out;
}

/** The first asset a design names that the archive doesn't carry or whose type disagrees. */
const missingPicture = (doc: DesignFile, assets: ReadonlyMap<string, BundleAsset>) =>
  Object.entries(doc.assets ?? {}).find(([id, meta]) => {
    const carried = assets.get(id);
    return !carried || carried.type !== meta.type;
  })?.[1];

type ReadVersion = Omit<BundleVersion, "doc"> & { readonly doc: Record<string, unknown> };

function versionOf(value: unknown, rev: number): ReadVersion | undefined {
  if (!record(value) || value.rev !== rev || !whole(value.at) || typeof value.note !== "string")
    return;
  const kind = kinds.find((k) => k === value.kind);
  const by = value.by;
  if (!kind || !record(value.doc) || !(by === null || (record(by) && typeof by.name === "string")))
    return;
  return {
    rev,
    at: value.at,
    by: by as BundleVersion["by"],
    note: value.note,
    kind,
    ...(value.saved === true && { saved: true as const }),
    doc: value.doc,
  };
}

/** Every saved Version, each a whole design whose pictures the archive carries; one a step. */
function* versionsOf(
  manifest: Manifest,
  archive: Uint8Array,
  assets: ReadonlyMap<string, BundleAsset>,
  design: DesignFile,
): Steps<BundleVersion[] | string> {
  // Each is read as the one before it but for what differs, so only that is checked again.
  let before: unknown = design;
  const out: BundleVersion[] = [];
  const seen = new Set<number>();
  for (const item of manifest.versions as readonly unknown[]) {
    if (!record(item) || !revision(item.rev) || !hex(item.sha256) || seen.has(item.rev))
      return DAMAGED;
    yield;
    seen.add(item.rev);
    const bytes = versionBytes(archive, item.rev);
    if (!bytes || sha256(bytes) !== item.sha256) return `Version ${item.rev} in it is damaged.`;
    const version = versionOf(parse(bytes), item.rev);
    if (!version) return `Version ${item.rev} in it doesn't read.`;
    const read = like(before, version.doc);
    const design = checkFile(read, { icon: isIcon });
    if (!design.ok) return `Version ${item.rev} in it doesn't read.`;
    before = read;
    if (missingPicture(design.value, assets))
      return `A picture Version ${item.rev} uses is missing.`;
    out.push({ ...version, doc: Buffer.from(JSON.stringify(version.doc)) });
  }
  return out;
}

/** The notes, each one whole, numbered once, its picture carried. */
function notesOf(
  manifest: Manifest,
  entries: Record<string, Uint8Array>,
  assets: ReadonlyMap<string, BundleAsset>,
): { readonly n: number }[] | string {
  if (!manifest.notes) return [];
  const bytes = entries["notes.json"];
  if (!bytes || sha256(bytes) !== manifest.notes.sha256) return "Its notes are damaged.";
  const notes = parse(bytes);
  if (
    !Array.isArray(notes) ||
    notes.length > archiveLimits.notes ||
    !notes.every((note) => readNote(note) !== undefined) ||
    new Set(notes.map((note) => (note as { n: number }).n)).size !== notes.length
  )
    return "Its notes don't read.";
  const crops = notes.flatMap((note) => {
    const crop = (note as { crop?: unknown }).crop;
    return crop === undefined ? [] : [crop];
  });
  if (crops.some((crop) => typeof crop !== "string" || !assets.has(crop)))
    return "A picture a note uses is missing.";
  return notes as { readonly n: number }[];
}

/** The archive checked whole, or the one line that says why it can't be opened. */
export function* unpackSteps(bytes: Uint8Array): Steps<Unpacked> {
  const entries = entriesOf(bytes);
  if (typeof entries === "string") return { ok: false, reason: entries };
  const head = entries["manifest.json"];
  const manifest = head ? manifestOf(parse(head)) : DAMAGED;
  if (typeof manifest === "string") return { ok: false, reason: manifest };
  const docBytes = entries["doc.json"];
  if (!docBytes || sha256(docBytes) !== manifest.doc.sha256)
    return { ok: false, reason: "Its design is damaged." };
  const checked = checkFile(parse(docBytes), { icon: isIcon });
  if (!checked.ok)
    return {
      ok: false,
      reason: `Its design doesn't read: ${checked.problems[0]?.message ?? "unknown problem"}`,
    };
  const assets = assetsOf(manifest, entries);
  if (typeof assets === "string") return { ok: false, reason: assets };
  const missing = missingPicture(checked.value, assets);
  if (missing) return { ok: false, reason: `A picture it uses is missing: ${missing.name}.` };
  const versions = yield* versionsOf(manifest, bytes, assets, checked.value);
  if (typeof versions === "string") return { ok: false, reason: versions };
  const notes = notesOf(manifest, entries, assets);
  if (typeof notes === "string") return { ok: false, reason: notes };
  const title = manifest.title.trim().slice(0, 120) || "Untitled";
  const bundle: Bundle = {
    title,
    rev: manifest.rev,
    touched: manifest.touched,
    doc: checked.value,
    versions,
    notes,
    assets,
  };
  // What it holds must be what its manifest says it holds.
  const counts = countsOf(bundle);
  if (Object.entries(counts).some(([key, n]) => manifest.counts[key] !== n))
    return { ok: false, reason: "What it holds doesn't match its list." };
  return { ok: true, manifest, bundle };
}

export const unpackArchive = (bytes: Uint8Array): Unpacked => atOnce(unpackSteps(bytes));
