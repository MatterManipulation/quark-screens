import { createHash } from "node:crypto";
import type { Asset } from "./model/types.js";
import { sanitizeSvgFile } from "./model/vector-safe.js";
import { sniffWoff2 } from "./woff2.js";

export { maxAssetBytes } from "./model/files.js";

type Sniffed = {
  readonly type: Asset["type"];
  readonly w: number;
  readonly h: number;
  /** Canonical sanitized bytes when an upload is normalized (SVG). */
  readonly clean?: Uint8Array;
  readonly family?: string;
  readonly style?: "normal" | "italic";
  readonly weight?: string;
  readonly decompressedBytes?: number;
};

function png(bytes: Uint8Array): Sniffed | undefined {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!sig.every((byte, i) => bytes[i] === byte) || bytes.length < 24) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { type: "image/png", w: view.getUint32(16), h: view.getUint32(20) };
}

function jpeg(bytes: Uint8Array): Sniffed | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return;
    const marker = bytes[i + 1] ?? 0;
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return {
        type: "image/jpeg",
        h: ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0),
        w: ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0),
      };
    i += 2 + length;
  }
}

function webp(bytes: Uint8Array): Sniffed | undefined {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (text(0, 4) !== "RIFF" || text(8, 12) !== "WEBP") return;
  const kind = text(12, 16);
  const at = (i: number) => bytes[i] ?? 0;
  if (kind === "VP8X")
    return {
      type: "image/webp",
      w: 1 + (at(24) | (at(25) << 8) | (at(26) << 16)),
      h: 1 + (at(27) | (at(28) << 8) | (at(29) << 16)),
    };
  if (kind === "VP8L") {
    const b = (at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24)) >>> 0;
    return {
      type: "image/webp",
      w: (b & 0x3fff) + 1,
      h: ((b >> 14) & 0x3fff) + 1,
    };
  }
  if (kind === "VP8 ")
    return {
      type: "image/webp",
      w: (at(26) | (at(27) << 8)) & 0x3fff,
      h: (at(28) | (at(29) << 8)) & 0x3fff,
    };
}

function gif(bytes: Uint8Array): Sniffed | undefined {
  if (bytes.length < 10) return;
  const head = String.fromCharCode(...bytes.slice(0, 6));
  if (head !== "GIF87a" && head !== "GIF89a") return;
  const w = (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8);
  const h = (bytes[8] ?? 0) | ((bytes[9] ?? 0) << 8);
  return { type: "image/gif", w, h };
}

function svg(bytes: Uint8Array): Sniffed | undefined {
  const safe = sanitizeSvgFile(bytes);
  if (!safe) return;
  return { type: "image/svg+xml", w: safe.w, h: safe.h, clean: safe.bytes };
}

function woff2(bytes: Uint8Array, fontBudget?: number): Sniffed | undefined {
  const meta = sniffWoff2(bytes, fontBudget);
  if (!meta) return;
  return {
    type: "font/woff2",
    w: 0,
    h: 0,
    ...(meta.family && { family: meta.family }),
    style: meta.style,
    weight: meta.weight,
    decompressedBytes: meta.decompressedBytes,
  };
}

/** What a refused upload is told. SVG passes only through the strict AST allowlist sanitizer. */
export const assetRefusal = "Use PNG, JPEG, WebP, GIF, safe SVG or a WOFF2 font.";

/** A supported asset's type and metadata (and canonical safe bytes for SVG), or undefined to refuse. */
export function sniff(
  bytes: Uint8Array,
  options?: { readonly maxFontDecodedBytes?: number },
): Sniffed | undefined {
  const found =
    png(bytes) ??
    jpeg(bytes) ??
    webp(bytes) ??
    gif(bytes) ??
    svg(bytes) ??
    woff2(bytes, options?.maxFontDecodedBytes);
  if (!found) return;
  if (found.type === "font/woff2") return found;
  if (found.w < 1 || found.h < 1 || found.w > 16384 || found.h > 16384) return;
  return found;
}

export function assetId(bytes: Uint8Array): string {
  return `p-${createHash("sha256").update(bytes).digest("hex").slice(0, 20)}`;
}

/** Chosen picture names in a batch's ops; the rule lives with the model. */
export { withAssetIds } from "./model/asset-names.js";
