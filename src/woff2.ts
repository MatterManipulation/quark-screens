// WOFF2 header check, bounded Brotli verification, and OpenType metadata extraction
// (family from `name`, weight/italic from `OS/2`, variable weight range from `fvar`).
import { brotliDecompressSync } from "node:zlib";
import { isValidFontWeight, sanitizeFontFamily } from "./model/font-meta.js";

export const maxFontBytes = 4 * 1024 * 1024;
const maxDecompressedBytes = 8 * 1024 * 1024;
const maxNameRecords = 512;
const maxNameRecordBytes = 256;
const maxNameDecodedBytes = 16_384;

export type FontMeta = {
  readonly family?: string;
  readonly style: "normal" | "italic";
  readonly weight: string;
  readonly decompressedBytes: number;
};

// W3C WOFF2 §5.1 known table tags (indices 0..62; 63 means a 4-byte tag follows).
const KNOWN_TAGS: readonly string[] = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

function readUIntBase128(bytes: Uint8Array, start: number): [number, number] | undefined {
  let accum = 0;
  let offset = start;
  for (let i = 0; i < 5; i++) {
    if (offset >= bytes.length) return;
    const byte = bytes[offset++] ?? 0;
    if (i === 0 && byte === 0x80) return;
    if (accum & 0xfe000000) return;
    accum = (accum << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return [accum >>> 0, offset];
  }
}

function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function decodeUtf16Be(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2)
    out += String.fromCharCode(((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0));
  return out;
}

function parseNameTable(table: Uint8Array): string | undefined {
  if (table.length < 6) return;
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const count = view.getUint16(2);
  const storageOffset = view.getUint16(4);
  if (6 + count * 12 > table.length || storageOffset > table.length) return;
  const limit = Math.min(count, maxNameRecords);
  let decodedBudget = 0;
  let typographic: string | undefined;
  let family: string | undefined;
  for (let i = 0; i < limit; i++) {
    const rec = 6 + i * 12;
    const platformId = view.getUint16(rec);
    const encodingId = view.getUint16(rec + 2);
    const nameId = view.getUint16(rec + 6);
    if (nameId !== 16 && nameId !== 1) continue;
    const length = view.getUint16(rec + 8);
    if (length === 0 || length > maxNameRecordBytes) continue;
    const offset = storageOffset + view.getUint16(rec + 10);
    if (offset + length > table.length) continue;
    decodedBudget += length;
    if (decodedBudget > maxNameDecodedBytes) break;
    const slice = table.subarray(offset, offset + length);
    let text: string | undefined;
    if (platformId === 3 && (encodingId === 1 || encodingId === 10)) text = decodeUtf16Be(slice);
    else if (platformId === 0) text = decodeUtf16Be(slice);
    else if (platformId === 1 && encodingId === 0) text = String.fromCharCode(...slice);
    const cleaned = text ? sanitizeFontFamily(text) : undefined;
    if (!cleaned) continue;
    if (nameId === 16) {
      if (!typographic || platformId === 3) typographic = cleaned;
    } else if (!family || platformId === 3) {
      family = cleaned;
    }
  }
  return typographic ?? family;
}

function parseOs2(table: Uint8Array): { weight?: number; italic?: boolean } {
  if (table.length < 64) return {};
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const weight = view.getUint16(4);
  const fsSelection = view.getUint16(62);
  return {
    ...(weight >= 100 && weight <= 1000 && { weight }),
    italic: (fsSelection & 0x01) !== 0,
  };
}

function parseFvarWeight(table: Uint8Array): string | undefined {
  if (table.length < 16) return;
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const axesOffset = view.getUint16(4);
  const axisCount = view.getUint16(8);
  const axisSize = view.getUint16(10);
  if (axisSize < 20 || axisCount > 64 || axesOffset + axisCount * axisSize > table.length) return;
  for (let i = 0; i < axisCount; i++) {
    const at = axesOffset + i * axisSize;
    if (readTag(table, at) !== "wght") continue;
    const min = Math.round(view.getInt32(at + 4) / 65536);
    const max = Math.round(view.getInt32(at + 12) / 65536);
    if (min >= 100 && max >= min && max <= 1000) return min === max ? String(min) : `${min} ${max}`;
  }
}

/** Validate a WOFF2 font and extract its OpenType metadata, or undefined to refuse. */
export function sniffWoff2(
  bytes: Uint8Array,
  budgetBytes: number = maxDecompressedBytes,
): FontMeta | undefined {
  const decodeLimit = Math.min(maxDecompressedBytes, Math.max(0, budgetBytes));
  if (decodeLimit < 1 || bytes.length < 48 || bytes.length > maxFontBytes) return;
  if (readTag(bytes, 0) !== "wOF2") return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flavor = view.getUint32(4);
  const declaredLength = view.getUint32(8);
  const numTables = view.getUint16(12);
  const totalCompressedSize = view.getUint32(20);
  if (declaredLength !== bytes.length || numTables < 1 || numTables > 256) return;
  if (totalCompressedSize < 1 || totalCompressedSize > bytes.length) return;
  // Reject font collections (.ttc) for now — single-face WOFF2 only.
  if (flavor === 0x74746366) return;

  type Entry = {
    readonly tag: string;
    readonly streamLength: number;
    readonly transformed: boolean;
  };
  const entries: Entry[] = [];
  let offset = 48;
  let declaredStreamTotal = 0;
  for (let i = 0; i < numTables; i++) {
    if (offset >= bytes.length) return;
    const flags = bytes[offset++] ?? 0;
    const tagIndex = flags & 0x3f;
    const transformVersion = (flags >> 6) & 0x03;
    let tag: string;
    if (tagIndex === 63) {
      if (offset + 4 > bytes.length) return;
      tag = readTag(bytes, offset);
      offset += 4;
    } else {
      const known = KNOWN_TAGS[tagIndex];
      if (!known) return;
      tag = known;
    }
    const orig = readUIntBase128(bytes, offset);
    if (!orig || orig[0] > decodeLimit) return;
    offset = orig[1];
    const hasTransform =
      tag === "glyf" || tag === "loca" ? transformVersion === 0 : transformVersion !== 0;
    let streamLength = orig[0];
    if (hasTransform) {
      const tr = readUIntBase128(bytes, offset);
      if (!tr || tr[0] > decodeLimit) return;
      streamLength = tr[0];
      offset = tr[1];
    }
    declaredStreamTotal += streamLength;
    if (declaredStreamTotal > decodeLimit) return;
    entries.push({ tag, streamLength, transformed: hasTransform });
  }

  if (offset + totalCompressedSize > bytes.length) return;
  let decompressed: Buffer;
  try {
    decompressed = brotliDecompressSync(bytes.subarray(offset, offset + totalCompressedSize), {
      maxOutputLength: decodeLimit,
    });
  } catch {
    return;
  }

  // Require exact decompressed stream consumption across the table directory.
  if (declaredStreamTotal !== decompressed.length) return;

  let family: string | undefined;
  let os2: { weight?: number; italic?: boolean } = {};
  let fvarWeight: string | undefined;
  let pos = 0;
  for (const entry of entries) {
    if (pos + entry.streamLength > decompressed.length) return;
    if (!entry.transformed) {
      const slice = decompressed.subarray(pos, pos + entry.streamLength);
      if (entry.tag === "name") family = parseNameTable(slice);
      else if (entry.tag === "OS/2") os2 = parseOs2(slice);
      else if (entry.tag === "fvar") fvarWeight = parseFvarWeight(slice);
    }
    pos += entry.streamLength;
  }

  const rawWeight = fvarWeight ?? String(os2.weight ?? 400);
  return {
    ...(family && { family }),
    style: os2.italic ? "italic" : "normal",
    weight: isValidFontWeight(rawWeight) ? rawWeight : "400",
    decompressedBytes: decompressed.length,
  };
}

/** Fallback font family derived from an uploaded filename like `Geist-Regular.woff2`. */
export function fallbackFontFamily(filename: string): string {
  const stem = filename.replace(/\.woff2$/i, "").replace(/[-_]+/g, " ");
  return sanitizeFontFamily(stem) ?? "Custom Font";
}
