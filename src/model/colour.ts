// Colour arithmetic shared by `look` (on computed styles) and `try` (on the model's tokens):
// parse, lay a translucent colour over a ground, and the WCAG contrast ratio.

export type Rgba = readonly [number, number, number, number];
export type Rgb = readonly [number, number, number];

const hexPattern = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** A colour as red, green, blue (0–255) and alpha (0–1); undefined for what can't be read. */
export function parseColour(value: string): Rgba | undefined {
  const text = value.trim();
  if (text === "transparent") return [0, 0, 0, 0];
  const hex = hexPattern.exec(text)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
    const byte = (at: number) => Number.parseInt(full.slice(at, at + 2), 16);
    return [byte(0), byte(2), byte(4), full.length === 8 ? byte(6) / 255 : 1];
  }
  const match = /^rgba?\(([^)]+)\)$/i.exec(text);
  if (!match) return undefined;
  const parts = (match[1] ?? "").split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return undefined;
  const channel = (part: string) =>
    part.endsWith("%") ? (Number.parseFloat(part) / 100) * 255 : Number.parseFloat(part);
  const alpha = parts[3];
  const a =
    alpha === undefined
      ? 1
      : alpha.endsWith("%")
        ? Number.parseFloat(alpha) / 100
        : Number.parseFloat(alpha);
  const rgba: Rgba = [channel(parts[0] ?? ""), channel(parts[1] ?? ""), channel(parts[2] ?? ""), a];
  return rgba.every(Number.isFinite) ? rgba : undefined;
}

/** A translucent colour laid over an opaque ground. */
export function over([r, g, b, a]: Rgba, ground: Rgb): Rgb {
  return [r * a + ground[0] * (1 - a), g * a + ground[1] * (1 - a), b * a + ground[2] * (1 - a)];
}

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** WCAG contrast ratio of two opaque colours, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Large text (24 px, or 18.66 px bold) needs 3:1; body text 4.5:1. */
export const neededContrast = (size: number, weight: number) =>
  size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;

/** The same colour written two ways (#FFF, #ffffff, rgb(255 255 255)) as one key. */
export function colourKey(value: string): string | undefined {
  const rgba = parseColour(value);
  return rgba
    ? rgba.map((n, i) => (i === 3 ? Math.round(n * 100) : Math.round(n))).join(",")
    : undefined;
}
