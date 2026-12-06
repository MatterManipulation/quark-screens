// Pictures as RGBA bytes, and the colour arithmetic `look` measures with. Pure, so every rule
// is tested without a window.

/** An RGBA picture at 1 design px per pixel. */
export type Picture = {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
};

/** A box in design px: x0, y0 inclusive, x1, y1 past its edge. */
export type Rect = {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
};

export const blankPicture = (width: number, height: number): Picture => ({
  data: new Uint8ClampedArray(width * height * 4),
  width,
  height,
});

/** Rec. 601 luminance of every pixel, 0–255. */
export function lumaOf(picture: Picture): Float32Array {
  const { data, width, height } = picture;
  const out = new Float32Array(width * height);
  for (let p = 0; p < out.length; p++) {
    const i = p * 4;
    out[p] = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
  }
  return out;
}

const linear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116);

/** CIE L*a*b* (D65) of an sRGB colour. */
export function labOf(rgb: readonly number[]): [number, number, number] {
  const r = linear(rgb[0] ?? 0);
  const g = linear(rgb[1] ?? 0);
  const b = linear(rgb[2] ?? 0);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const fx = lab(x);
  const fy = lab(y);
  const fz = lab(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference: about 2 is the smallest a person notices side by side. */
export function deltaE(a: readonly number[], b: readonly number[]): number {
  const p = labOf(a);
  const q = labOf(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** #rrggbb */
export const hexOf = (rgb: readonly number[]) =>
  `#${[0, 1, 2]
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(rgb[c] ?? 0)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export const rgbAt = (picture: Picture, x: number, y: number): [number, number, number] => {
  const i = (y * picture.width + x) * 4;
  return [picture.data[i] ?? 0, picture.data[i + 1] ?? 0, picture.data[i + 2] ?? 0];
};

/** The most common colour inside `area` (exact, every pixel), or of the whole picture. */
export function groundOf(
  picture: Picture,
  area?: Rect,
  /** Areas left out (declared, never compared). */
  skip: readonly Rect[] = [],
): [number, number, number] {
  const box = clampRect(area ?? { x0: 0, y0: 0, x1: picture.width, y1: picture.height }, picture);
  const skipped = (x: number, y: number) =>
    skip.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
  const counts = new Map<number, number>();
  let best = -1;
  let bestKey = 0;
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      if (skip.length && skipped(x, y)) continue;
      const i = (y * picture.width + x) * 4;
      // Colours within 4 levels count as one, so JPEG's noise doesn't split a flat ground.
      const key =
        ((picture.data[i] ?? 0) >> 2) * 4096 +
        ((picture.data[i + 1] ?? 0) >> 2) * 64 +
        ((picture.data[i + 2] ?? 0) >> 2);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      if (n > best) {
        best = n;
        bestKey = key;
      }
    }
  return [(bestKey >> 12) * 4 + 2, ((bestKey >> 6) & 63) * 4 + 2, (bestKey & 63) * 4 + 2];
}

export const clampRect = (area: Rect, picture: { width: number; height: number }): Rect => ({
  x0: Math.max(0, Math.min(picture.width, Math.floor(area.x0))),
  y0: Math.max(0, Math.min(picture.height, Math.floor(area.y0))),
  x1: Math.max(0, Math.min(picture.width, Math.ceil(area.x1))),
  y1: Math.max(0, Math.min(picture.height, Math.ceil(area.y1))),
});

export const areaOf = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);

export const intersect = (a: Rect, b: Rect): Rect => ({
  x0: Math.max(a.x0, b.x0),
  y0: Math.max(a.y0, b.y0),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
});

export const grow = (r: Rect, by: number): Rect => ({
  x0: r.x0 - by,
  y0: r.y0 - by,
  x1: r.x1 + by,
  y1: r.y1 + by,
});

/** The largest channel difference between two colours (0–255). */
export const channelGap = (a: readonly number[], b: readonly number[]) =>
  Math.max(
    Math.abs((a[0] ?? 0) - (b[0] ?? 0)),
    Math.abs((a[1] ?? 0) - (b[1] ?? 0)),
    Math.abs((a[2] ?? 0) - (b[2] ?? 0)),
  );
