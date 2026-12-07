// Zero-dependency MotionKit primitives matching Matter's real Nucleus renderer
// (`src/sdk/color.ts` + `@matter/ui` `pixelArt.seeded`). Exported both as typed TS
// helpers and as a clean self-contained JS source string for sandbox injection and export.

export type Rgb = [number, number, number];

export type MotionKit = {
  /** Deterministic PRNG in [0, 1) matching `@matter/ui`'s `pixelArt.seeded`. */
  readonly seeded: (seed: number) => () => number;
  /** Parse a CSS colour (`#hex`, `rgb()`, `hsl()`, `oklch()`, or CSS keyword) into 0–255 [r, g, b]. */
  readonly rgb: (css: string) => Rgb;
  /** Lay `k` (0–1) of `a` over `b` in sRGB, returning `#rrggbb` (`a` at 1, `b` at 0). */
  readonly mix: (a: string, b: string, k: number) => string;
  /** Convert OKLCH (lightness 0–1, chroma >= 0, hue degrees) to clamped sRGB `#rrggbb`. */
  readonly fromOklch: (l: number, c: number, h: number) => string;
  /** Extract OKLCH `{ hue, chroma }` (hue in [0, 360)) from a CSS colour. */
  readonly hueOf: (css: string) => { readonly hue: number; readonly chroma: number };
};

const NAMED_COLORS: Readonly<Record<string, Rgb>> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  transparent: [0, 0, 0],
  red: [255, 0, 0],
  lime: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  aqua: [0, 255, 255],
  magenta: [255, 0, 255],
  fuchsia: [255, 0, 255],
  silver: [192, 192, 192],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  maroon: [128, 0, 0],
  olive: [128, 128, 0],
  green: [0, 128, 0],
  purple: [128, 0, 128],
  teal: [0, 128, 128],
  navy: [0, 0, 128],
  orange: [255, 165, 0],
};

function parseAngleDeg(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (s.endsWith("turn")) return Number.parseFloat(s) * 360;
  if (s.endsWith("rad")) return (Number.parseFloat(s) * 180) / Math.PI;
  if (s.endsWith("grad")) return Number.parseFloat(s) * 0.9;
  return Number.parseFloat(s);
}

function oklchToSrgb01(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const ll = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const ss = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encoded = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return [
    encoded(4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss),
    encoded(-1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss),
    encoded(-0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss),
  ];
}

function clampByte(v: number): number {
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

/** Deterministic seeded PRNG in [0, 1) — exact LCG matching `@matter/ui` `pixelArt.seeded`. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Parse `#hex`, `rgb()`, `hsl()`, `oklch()`, or CSS keyword into [r, g, b] (0–255). */
export function rgb(css: string): Rgb {
  const s = css.trim();
  const lower = s.toLowerCase();
  const named = NAMED_COLORS[lower];
  if (named) return [named[0], named[1], named[2]];

  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt((hex[0] ?? "0") + (hex[0] ?? "0"), 16);
      const g = Number.parseInt((hex[1] ?? "0") + (hex[1] ?? "0"), 16);
      const b = Number.parseInt((hex[2] ?? "0") + (hex[2] ?? "0"), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
    } else if (hex.length === 6 || hex.length === 8) {
      const value = Number.parseInt(hex.slice(0, 6), 16);
      if (!Number.isNaN(value)) return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }
  }

  const rgbMatch = /^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)/i.exec(s);
  if (rgbMatch) {
    const chan = (raw: string) =>
      Math.round(
        Math.min(
          255,
          Math.max(
            0,
            raw.endsWith("%") ? (Number.parseFloat(raw) / 100) * 255 : Number.parseFloat(raw),
          ),
        ),
      );
    return [chan(rgbMatch[1] ?? "0"), chan(rgbMatch[2] ?? "0"), chan(rgbMatch[3] ?? "0")];
  }

  const hslMatch =
    /^hsla?\(\s*([+-]?[0-9.]+(?:deg|rad|grad|turn)?)\s*[,\s]\s*([0-9.]+)%\s*[,\s]\s*([0-9.]+)%/i.exec(
      s,
    );
  if (hslMatch) {
    const h = ((parseAngleDeg(hslMatch[1] ?? "0") % 360) + 360) % 360;
    const sat = Math.min(1, Math.max(0, Number.parseFloat(hslMatch[2] ?? "0") / 100));
    const lig = Math.min(1, Math.max(0, Number.parseFloat(hslMatch[3] ?? "0") / 100));
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lig - c / 2;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [clampByte(r + m), clampByte(g + m), clampByte(b + m)];
  }

  const oklchMatch =
    /^oklch\(\s*([0-9.]+%?)\s+([0-9.]+%?)\s+([+-]?[0-9.]+(?:deg|rad|grad|turn)?)/i.exec(s);
  if (oklchMatch) {
    const rawL = oklchMatch[1] ?? "0";
    const rawC = oklchMatch[2] ?? "0";
    const l = rawL.endsWith("%") ? Number.parseFloat(rawL) / 100 : Number.parseFloat(rawL);
    const c = rawC.endsWith("%") ? (Number.parseFloat(rawC) / 100) * 0.4 : Number.parseFloat(rawC);
    const h = parseAngleDeg(oklchMatch[3] ?? "0");
    if (Number.isFinite(l) && Number.isFinite(c) && Number.isFinite(h)) {
      const [r, g, b] = oklchToSrgb01(l, c, h);
      return [clampByte(r), clampByte(g), clampByte(b)];
    }
  }

  return [0, 0, 0];
}

function channels(css: string): Rgb {
  const [r, g, b] = rgb(css);
  return [r / 255, g / 255, b / 255];
}

function toHex(values: Rgb): string {
  return `#${values
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** `k` of `a` laid over `b` (0–1): `a` at 1, `b` at 0. Matches Matter's `sdk/color.ts` `mix`. */
export function mix(a: string, b: string, k: number): string {
  const ca = channels(a);
  const cb = channels(b);
  return toHex([
    ca[0] * k + cb[0] * (1 - k),
    ca[1] * k + cb[1] * (1 - k),
    ca[2] * k + cb[2] * (1 - k),
  ]);
}

/** OKLCH hue in degrees [0, 360) and chroma. Matches Matter's `sdk/color.ts` `hueOf`. */
export function hueOf(css: string): { readonly hue: number; readonly chroma: number } {
  const [r, g, b] = channels(css).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { hue: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(a, bb) };
}

/** `#rrggbb` of an OKLCH colour, each channel held to sRGB's range. Matches Matter's `sdk/color.ts` `fromOklch`. */
export function fromOklch(l: number, c: number, h: number): string {
  return toHex(oklchToSrgb01(l, c, h));
}

export const motionKit: MotionKit = Object.freeze({
  seeded,
  rgb,
  mix,
  fromOklch,
  hueOf,
});

/**
 * Self-contained zero-dependency JS source defining `seeded`, `rgb`, `mix`, `hueOf`, `fromOklch`,
 * and `createMotionKit()` for direct injection into null-origin sandbox `srcdoc` and code-packet export.
 */
export const MOTION_KIT_SOURCE = `const __NAMED_COLORS = {
  black: [0, 0, 0], white: [255, 255, 255], transparent: [0, 0, 0],
  red: [255, 0, 0], lime: [0, 255, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255],
  magenta: [255, 0, 255], fuchsia: [255, 0, 255], silver: [192, 192, 192],
  gray: [128, 128, 128], grey: [128, 128, 128], maroon: [128, 0, 0],
  olive: [128, 128, 0], green: [0, 128, 0], purple: [128, 0, 128],
  teal: [0, 128, 128], navy: [0, 0, 128], orange: [255, 165, 0],
};
function __parseAngle(raw) {
  const s = String(raw || "0").trim().toLowerCase();
  if (s.endsWith("turn")) return Number.parseFloat(s) * 360;
  if (s.endsWith("rad")) return (Number.parseFloat(s) * 180) / Math.PI;
  if (s.endsWith("grad")) return Number.parseFloat(s) * 0.9;
  return Number.parseFloat(s);
}
function __oklch01(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const ll = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const ss = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const enc = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return [
    enc(4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss),
    enc(-1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss),
    enc(-0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss),
  ];
}
function __byte(v) {
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
function rgb(css) {
  const s = String(css || "").trim();
  const named = __NAMED_COLORS[s.toLowerCase()];
  if (named) return [named[0], named[1], named[2]];
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
    } else if (hex.length === 6 || hex.length === 8) {
      const value = Number.parseInt(hex.slice(0, 6), 16);
      if (!Number.isNaN(value)) return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }
  }
  const m = /^rgba?\\(\\s*([0-9.]+%?)\\s*[,\\s]\\s*([0-9.]+%?)\\s*[,\\s]\\s*([0-9.]+%?)/i.exec(s);
  if (m) {
    const chan = (raw) => Math.round(Math.min(255, Math.max(0, raw.endsWith("%") ? (Number.parseFloat(raw) / 100) * 255 : Number.parseFloat(raw))));
    return [chan(m[1]), chan(m[2]), chan(m[3])];
  }
  const hm = /^hsla?\\(\\s*([+-]?[0-9.]+(?:deg|rad|grad|turn)?)\\s*[,\\s]\\s*([0-9.]+)%\\s*[,\\s]\\s*([0-9.]+)%/i.exec(s);
  if (hm) {
    const h = ((__parseAngle(hm[1]) % 360) + 360) % 360;
    const sat = Math.min(1, Math.max(0, Number.parseFloat(hm[2]) / 100));
    const lig = Math.min(1, Math.max(0, Number.parseFloat(hm[3]) / 100));
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const o = lig - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [__byte(r + o), __byte(g + o), __byte(b + o)];
  }
  const om = /^oklch\\(\\s*([0-9.]+%?)\\s+([0-9.]+%?)\\s+([+-]?[0-9.]+(?:deg|rad|grad|turn)?)/i.exec(s);
  if (om) {
    const l = om[1].endsWith("%") ? Number.parseFloat(om[1]) / 100 : Number.parseFloat(om[1]);
    const c = om[2].endsWith("%") ? (Number.parseFloat(om[2]) / 100) * 0.4 : Number.parseFloat(om[2]);
    const h = __parseAngle(om[3]);
    if (Number.isFinite(l) && Number.isFinite(c) && Number.isFinite(h)) {
      const [r, g, b] = __oklch01(l, c, h);
      return [__byte(r), __byte(g), __byte(b)];
    }
  }
  return [0, 0, 0];
}
function __ch(css) {
  const [r, g, b] = rgb(css);
  return [r / 255, g / 255, b / 255];
}
function __toHex(vals) {
  return "#" + vals.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");
}
function mix(a, b, k) {
  const ca = __ch(a);
  const cb = __ch(b);
  return __toHex([ca[0] * k + cb[0] * (1 - k), ca[1] * k + cb[1] * (1 - k), ca[2] * k + cb[2] * (1 - k)]);
}
function hueOf(css) {
  const [r, g, b] = __ch(css).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { hue: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(a, bb) };
}
function fromOklch(l, c, h) {
  return __toHex(__oklch01(l, c, h));
}
function createMotionKit() {
  return Object.freeze({ seeded, rgb, mix, fromOklch, hueOf });
}`;
