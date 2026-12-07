// Pure parser, formatter, and token-aware preview helper for CSS linear/radial gradients
// used inside ColorPopover's Gradient tab.
import { starterPaint } from "../../../src/model/paint.js";
import { makeResolver } from "../../../src/model/tokens.js";
import type { Tokens } from "../../../src/model/types.js";

export type GradientKind = "linear" | "radial";

export type GradientStop = {
  readonly color: string;
  readonly at: number;
};

export type ParsedGradient = {
  readonly kind: GradientKind;
  readonly angle: number;
  readonly origin: string;
  /** Optional radial shape/size prefix (e.g. "circle", "ellipse", "120% 80%"); defaults to "circle". */
  readonly radialShape?: string;
  readonly stops: readonly GradientStop[];
};

export const radialOrigins = [
  { value: "center", label: "Center" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "top left", label: "Top left" },
  { value: "bottom right", label: "Bottom right" },
] as const;

/** Split a CSS function's argument list at top-level commas (preserving rgb()/rgba()). */
function splitArgs(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = inner.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

const directionAngles: Readonly<Record<string, number>> = {
  "to top": 0,
  "to top right": 45,
  "to right": 90,
  "to bottom right": 135,
  "to bottom": 180,
  "to bottom left": 225,
  "to left": 270,
  "to top left": 315,
};

const RADIAL_TOKEN =
  /^(?:circle|ellipse|closest-side|farthest-side|closest-corner|farthest-corner|\d+(?:\.\d+)?(?:%|px|em|rem))$/i;

function isRadialShape(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => RADIAL_TOKEN.test(tok));
}

function isLikelyColor(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return true;
  if (/^\{[A-Za-z0-9._-]+\}$/.test(s)) return true;
  if (/^(?:rgba?|hsla?|oklch|oklab|color-mix|color)\(.+\)$/i.test(s)) return true;
  if (/^[a-z]+$/i.test(s) && !/^(?:circle|ellipse|to)$/i.test(s)) return true;
  return false;
}

function parseStop(part: string): { color: string; at?: number } | undefined {
  const trimmed = part.trim();
  if (!trimmed) return;
  const pct = /\s+(-?\d+(?:\.\d+)?)%$/.exec(trimmed);
  if (pct) {
    const color = trimmed.slice(0, pct.index).trim();
    const at = Math.max(0, Math.min(100, Math.round(Number(pct[1]))));
    return isLikelyColor(color) ? { color, at } : undefined;
  }
  return isLikelyColor(trimmed) ? { color: trimmed } : undefined;
}

/** Parse a CSS linear-gradient(...) or radial-gradient(...), or undefined if not editable safely. */
export function parseGradient(raw: unknown): ParsedGradient | undefined {
  if (typeof raw !== "string") return;
  const text = raw.trim();
  const match = /^(linear|radial)-gradient\((.*)\)$/i.exec(text);
  if (!match) return;
  const kind = match[1]?.toLowerCase() as GradientKind;
  const args = splitArgs(match[2] ?? "");
  if (args.length < 2) return;

  let angle = 135;
  let origin = "center";
  let radialShape: string | undefined;
  let stopStart = 0;
  const first = args[0] ?? "";

  if (kind === "linear") {
    const deg = /^(-?\d+(?:\.\d+)?)deg$/i.exec(first);
    if (deg) {
      angle = ((Math.round(Number(deg[1])) % 360) + 360) % 360;
      stopStart = 1;
    } else if (first.toLowerCase() in directionAngles) {
      angle = directionAngles[first.toLowerCase()] ?? 135;
      stopStart = 1;
    }
  } else {
    const atMatch = /^(?:(.*?)\s+)?at\s+(.+)$/i.exec(first);
    if (atMatch?.[2]) {
      const shape = atMatch[1]?.trim();
      if (shape && !isRadialShape(shape)) return;
      radialShape = shape || undefined;
      origin = atMatch[2].trim().toLowerCase();
      stopStart = 1;
    } else if (isRadialShape(first)) {
      radialShape = first.trim();
      stopStart = 1;
    }
  }

  const stopArgs = args.slice(stopStart);
  if (stopArgs.length < 2) return;
  const rawStops: { color: string; at?: number }[] = [];
  for (const part of stopArgs) {
    const parsed = parseStop(part);
    if (!parsed) return;
    rawStops.push(parsed);
  }

  const last = rawStops.length - 1;
  const stops: GradientStop[] = rawStops.map((stop, index) => ({
    color: stop.color,
    at: stop.at ?? Math.round((index / last) * 100),
  }));
  return { kind, angle, origin, ...(radialShape && { radialShape }), stops };
}

/** Format a structured gradient back to valid CSS (keeping {color.*} token refs intact). */
export function formatGradient(gradient: ParsedGradient): string {
  const stops = [...gradient.stops]
    .sort((a, b) => a.at - b.at)
    .map((stop) => `${stop.color} ${Math.max(0, Math.min(100, Math.round(stop.at)))}%`)
    .join(", ");
  if (gradient.kind === "radial") {
    const origin = gradient.origin.trim() || "center";
    const shape = gradient.radialShape?.trim() || "circle";
    return `radial-gradient(${shape} at ${origin}, ${stops})`;
  }
  const angle = ((Math.round(gradient.angle) % 360) + 360) % 360;
  return `linear-gradient(${angle}deg, ${stops})`;
}

/** Resolve any `{color.*}` token refs inside a gradient string so a swatch/bar paints live. */
export function resolveGradientCss(value: string, tokens: Tokens, mode: string): string {
  const resolved = makeResolver(tokens, mode).value(value);
  return typeof resolved === "string" ? resolved : value;
}

/** Seed a clean 2-stop gradient when switching from a solid colour to Gradient mode. */
export function defaultGradient(base: string | undefined, tokens: Tokens): ParsedGradient {
  const clean = base?.trim();
  const safeBase = clean && !/gradient\(/i.test(clean) ? clean : undefined;
  const start = safeBase
    ? safeBase
    : tokens.set["color.accent"]
      ? "{color.accent}"
      : starterPaint.accent;
  const end =
    start === "{color.accent}" && tokens.set["color.surface"]
      ? "{color.surface}"
      : tokens.set["color.accent-soft"]
        ? "{color.accent-soft}"
        : starterPaint.clear;
  return {
    kind: "linear",
    angle: 135,
    origin: "center",
    stops: [
      { color: start, at: 0 },
      { color: end, at: 100 },
    ],
  };
}
