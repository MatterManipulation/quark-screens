// Shared font asset descriptor validation, ASCII family sanitization, and safe @font-face
// CSS serialization used across WOFF2 sniffing, validation, archive import, live Art, and export.
import type { Asset } from "./types.js";

const familyValid = /^[A-Za-z0-9][A-Za-z0-9 -]{0,63}$/;
const weightPattern = /^([1-9]\d{2}|1000)(?:\s+([1-9]\d{2}|1000))?$/;

export function isValidFontStyle(value: unknown): value is "normal" | "italic" {
  return value === "normal" || value === "italic";
}

export function isValidFontWeight(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = weightPattern.exec(value.trim());
  if (!match) return false;
  const min = Number(match[1]);
  const max = match[2] ? Number(match[2]) : min;
  return min >= 100 && max <= 1000 && min <= max;
}

export function isValidFontFamily(value: unknown): value is string {
  return typeof value === "string" && familyValid.test(value);
}

/** Normalize any raw OpenType or filename family string into a valid `familyPattern` name. */
export function sanitizeFontFamily(raw: string): string | undefined {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\s+\d+pt)+$/i, "")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64)
    .trim();
  return familyValid.test(cleaned) ? cleaned : undefined;
}

export function customFontFamily(asset: Asset): string {
  const fromFamily =
    typeof asset.family === "string" ? sanitizeFontFamily(asset.family) : undefined;
  const fromName =
    typeof asset.name === "string"
      ? sanitizeFontFamily(asset.name.replace(/\.woff2$/i, ""))
      : undefined;
  return fromFamily || fromName || "Custom Font";
}

/** Emit a CSS-safe `@font-face` rule with validated style/weight and JSON-escaped family. */
export function fontFaceRule(options: {
  readonly family: string;
  readonly style?: unknown;
  readonly weight?: unknown;
  readonly srcUrl: string;
  readonly display?: "block" | "swap";
}): string {
  const safeFamily = sanitizeFontFamily(options.family) ?? "Custom Font";
  const style = isValidFontStyle(options.style) ? options.style : "normal";
  const weight = isValidFontWeight(options.weight) ? options.weight.trim() : "400";
  const display = options.display ? `font-display:${options.display};` : "";
  return `@font-face{font-family:${JSON.stringify(safeFamily)};font-style:${style};font-weight:${weight};${display}src:url(${JSON.stringify(options.srcUrl)}) format("woff2");}`;
}
