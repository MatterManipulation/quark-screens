// A reference drawn at 2× or 3× (or a phone's 2.625×) is brought to design px once, by its
// declared factor: each design pixel is the average of the screen pixels it covers (an area
// filter, separable), so nothing depends on a canvas's smoothing.
import type { Picture } from "./pixels.js";

/** The weights of source pixels that one output pixel covers along an axis. */
function spans(source: number, factor: number, size: number): { from: number; w: number[] }[] {
  return Array.from({ length: size }, (_, i) => {
    const start = i * factor;
    const end = Math.min(source, (i + 1) * factor);
    const from = Math.floor(start);
    const w: number[] = [];
    for (let s = from; s < Math.ceil(end); s++)
      w.push(Math.max(0, Math.min(end, s + 1) - Math.max(start, s)));
    return { from, w };
  });
}

/** The picture shrunk (or kept) by `factor` screen px per design px. */
/** A picture drawn `factor` times larger, each pixel repeated (the inverse of toDesignPx's
 * sizes): ours at the size a reference was stored at. */
export function enlarged(picture: Picture, factor: number): Picture {
  if (Math.abs(factor - 1) < 1e-6) return picture;
  const width = Math.max(1, Math.round(picture.width * factor));
  const height = Math.max(1, Math.round(picture.height * factor));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(picture.height - 1, Math.floor(y / factor));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(picture.width - 1, Math.floor(x / factor));
      const from = (sy * picture.width + sx) * 4;
      data.set(picture.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

export function toDesignPx(picture: Picture, factor: number): Picture {
  if (Math.abs(factor - 1) < 1e-6) return picture;
  const width = Math.max(1, Math.round(picture.width / factor));
  const height = Math.max(1, Math.round(picture.height / factor));
  const across = spans(picture.width, factor, width);
  const down = spans(picture.height, factor, height);
  // Across first: every source row to the output width.
  const middle = new Float32Array(width * picture.height * 4);
  for (let y = 0; y < picture.height; y++)
    for (let x = 0; x < width; x++) {
      const { from, w } = across[x] as { from: number; w: number[] };
      let total = 0;
      const sum = [0, 0, 0, 0];
      w.forEach((weight, k) => {
        const i = (y * picture.width + from + k) * 4;
        for (let c = 0; c < 4; c++) sum[c] = (sum[c] ?? 0) + weight * (picture.data[i + c] ?? 0);
        total += weight;
      });
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) middle[o + c] = total ? (sum[c] ?? 0) / total : 0;
    }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const { from, w } = down[y] as { from: number; w: number[] };
    for (let x = 0; x < width; x++) {
      let total = 0;
      const sum = [0, 0, 0, 0];
      w.forEach((weight, k) => {
        const i = ((from + k) * width + x) * 4;
        for (let c = 0; c < 4; c++) sum[c] = (sum[c] ?? 0) + weight * (middle[i + c] ?? 0);
        total += weight;
      });
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) data[o + c] = Math.round(total ? (sum[c] ?? 0) / total : 0);
    }
  }
  return { data, width, height };
}

/** The reference's factor: the declared one, else its width over the screen's. */
export function factorOf(referenceWidth: number, screenWidth: number, declared?: number): number {
  if (declared !== undefined && declared > 0) return declared;
  return referenceWidth / Math.max(1, screenWidth);
}

/** `area` of a picture moved by (fx, fy) px (under a pixel) and widened by `scale` about
 * `anchor` (an x), sampled bilinearly: a picture of the area's size whose pixel (x, y) is the
 * source at (anchor + (area.x0 + x − fx − anchor) / scale, area.y0 + y − fy). */
export function shiftedCrop(
  picture: Picture,
  area: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  fx: number,
  fy: number,
  scale = 1,
  anchor = area.x0,
): Picture {
  const width = Math.max(0, area.x1 - area.x0);
  const height = Math.max(0, area.y1 - area.y0);
  const data = new Uint8ClampedArray(width * height * 4);
  const clampX = (x: number) => Math.max(0, Math.min(picture.width - 1, x));
  const clampY = (y: number) => Math.max(0, Math.min(picture.height - 1, y));
  for (let y = 0; y < height; y++) {
    const sy = area.y0 + y - fy;
    const y0 = Math.floor(sy);
    const ty = sy - y0;
    const ra = clampY(y0) * picture.width;
    const rb = clampY(y0 + 1) * picture.width;
    for (let x = 0; x < width; x++) {
      const sx = anchor + (area.x0 + x - fx - anchor) / scale;
      const x0 = Math.floor(sx);
      const tx = sx - x0;
      const a = clampX(x0);
      const b = clampX(x0 + 1);
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top =
          (picture.data[(ra + a) * 4 + c] ?? 0) * (1 - tx) +
          (picture.data[(ra + b) * 4 + c] ?? 0) * tx;
        const bottom =
          (picture.data[(rb + a) * 4 + c] ?? 0) * (1 - tx) +
          (picture.data[(rb + b) * 4 + c] ?? 0) * tx;
        data[o + c] = Math.round(top * (1 - ty) + bottom * ty);
      }
    }
  }
  return { data, width, height };
}
