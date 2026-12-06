// Colour maths for the token picker: read hex and rgb(a), move through hue, saturation
// and value, and write the shortest hex back. No React here.

export type Rgba = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};
export type Hsva = {
  readonly h: number;
  readonly s: number;
  readonly v: number;
  readonly a: number;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const byte = (value: number) => Math.round(Math.min(255, Math.max(0, value)));

/** "#abc", "#aabbccdd", "rgb(1 2 3 / 50%)", "rgba(1,2,3,0.5)"; else undefined. */
export function parseColor(text: string): Rgba | undefined {
  const raw = text.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(raw);
  if (hex) {
    let digits = hex[1] ?? "";
    if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join("");
    const at = (index: number) => Number.parseInt(digits.slice(index, index + 2), 16);
    return { r: at(0), g: at(2), b: at(4), a: digits.length === 8 ? at(6) / 255 : 1 };
  }
  const fn = /^rgba?\(\s*([^)]*)\)$/.exec(raw);
  if (!fn) return undefined;
  const parts = (fn[1] ?? "")
    .replace(/\s*\/\s*/, " / ")
    .split(/[\s,]+/)
    .filter((part) => part && part !== "/");
  if (parts.length < 3 || parts.length > 4) return undefined;
  const channel = (part: string) =>
    part.endsWith("%") ? (Number.parseFloat(part) / 100) * 255 : Number.parseFloat(part);
  const [r, g, b] = parts.slice(0, 3).map(channel);
  const alpha = parts[3];
  const a =
    alpha === undefined
      ? 1
      : alpha.endsWith("%")
        ? Number.parseFloat(alpha) / 100
        : Number.parseFloat(alpha);
  if ([r, g, b, a].some((value) => value === undefined || !Number.isFinite(value)))
    return undefined;
  return { r: byte(r as number), g: byte(g as number), b: byte(b as number), a: clamp01(a) };
}

const two = (value: number) => byte(value).toString(16).padStart(2, "0");

/** "#rrggbb", or "#rrggbbaa" when it lets something through. */
export function formatColor({ r, g, b, a }: Rgba): string {
  const alpha = Math.round(clamp01(a) * 255);
  return `#${two(r)}${two(g)}${two(b)}${alpha === 255 ? "" : two(alpha)}`;
}

export function rgbToHsv({ r, g, b, a }: Rgba): Hsva {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === red) h = ((green - blue) / delta) % 6;
    else if (max === green) h = (blue - red) / delta + 2;
    else h = (red - green) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max, a };
}

export function hsvToRgb({ h, s, v, a }: Hsva): Rgba {
  const hue = (((h % 360) + 360) % 360) / 60;
  const chroma = v * s;
  const x = chroma * (1 - Math.abs((hue % 2) - 1));
  const [r, g, b] =
    hue < 1
      ? [chroma, x, 0]
      : hue < 2
        ? [x, chroma, 0]
        : hue < 3
          ? [0, chroma, x]
          : hue < 4
            ? [0, x, chroma]
            : hue < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const m = v - chroma;
  return { r: byte((r + m) * 255), g: byte((g + m) * 255), b: byte((b + m) * 255), a };
}

/** The picker's own paints, made from numbers so the window names no colour itself. */
export const pickerPaint = {
  hueAt: (h: number) => formatColor(hsvToRgb({ h, s: 1, v: 1, a: 1 })),
  white: () => formatColor({ r: 255, g: 255, b: 255, a: 1 }),
  black: () => formatColor({ r: 0, g: 0, b: 0, a: 1 }),
  /** The hue strip: red round to red, in sixths. */
  hues: () =>
    `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360]
      .map((h) => pickerPaint.hueAt(h))
      .join(", ")})`,
  /** Saturation left to right over value top to bottom, at a hue. */
  field: (h: number) =>
    `linear-gradient(0deg, ${pickerPaint.black()}, transparent), linear-gradient(90deg, ${pickerPaint.white()}, ${pickerPaint.hueAt(h)})`,
  /** See-through from nothing to the colour itself. */
  alpha: (color: Rgba) => `linear-gradient(90deg, transparent, ${formatColor({ ...color, a: 1 })})`,
};
