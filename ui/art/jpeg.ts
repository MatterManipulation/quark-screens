// A JPEG reference stores its picture lossily: colour at half resolution, and each 8×8 block's
// detail rounded by the file's own quantisation tables, which rings beside every sharp edge.
// So ours is compared as that same file would store it: its tables are read from the file and
// ours goes through the same rounding. Then what's left is what was drawn, not how it was stored.
import type { Picture } from "./pixels.js";

/** How a JPEG file stores its picture. Tables in natural (row by row) order. */
export type JpegStorage = {
  readonly luma: readonly number[];
  readonly chroma: readonly number[];
  /** Colour stored at half width and height (4:2:0). */
  readonly halfColour: boolean;
};

/** Natural index of each zigzag position. */
const zigzag = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** The tables and colour sampling a baseline or progressive JPEG file declares, if it is one. */
export function jpegStorage(bytes: Uint8Array): JpegStorage | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  const tables = new Map<number, number[]>();
  const sampling: number[] = [];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return;
    const marker = bytes[at + 1] ?? 0;
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
    const end = at + 2 + length;
    if (marker === 0xdb) {
      for (let p = at + 4; p < end; ) {
        const id = (bytes[p] ?? 0) & 15;
        const wide = (bytes[p] ?? 0) >> 4 === 1;
        const table = new Array<number>(64).fill(1);
        for (let k = 0; k < 64; k++) {
          const value = wide
            ? ((bytes[p + 1 + 2 * k] ?? 0) << 8) | (bytes[p + 2 + 2 * k] ?? 0)
            : (bytes[p + 1 + k] ?? 1);
          table[zigzag[k] ?? 0] = Math.max(1, value);
        }
        tables.set(id, table);
        p += 1 + (wide ? 128 : 64);
      }
    } else if (marker >= 0xc0 && marker <= 0xc2) {
      const count = bytes[at + 9] ?? 0;
      for (let c = 0; c < count; c++) sampling.push(bytes[at + 11 + 3 * c] ?? 0x11);
    } else if (marker === 0xda) break;
    at = end;
  }
  const luma = tables.get(0);
  if (!luma) return;
  return {
    luma,
    chroma: tables.get(1) ?? luma,
    halfColour: sampling.length === 3 && sampling[0] === 0x22 && sampling[1] === 0x11,
  };
}

/** cos((2x+1)uπ/16) scaled for an orthonormal 8-point DCT. */
const basis = Array.from({ length: 64 }, (_, i) => {
  const u = i >> 3;
  const x = i & 7;
  return (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
});

/** A plane's 8×8 blocks transformed, rounded by `table` and transformed back, in place. */
function quantise(plane: Float32Array, width: number, height: number, table: readonly number[]) {
  const block = new Float32Array(64);
  const rows = new Float32Array(64);
  for (let by = 0; by < height; by += 8)
    for (let bx = 0; bx < width; bx += 8) {
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++)
          block[y * 8 + x] =
            (plane[Math.min(height - 1, by + y) * width + Math.min(width - 1, bx + x)] ?? 0) - 128;
      // Forward: rows then columns.
      for (let y = 0; y < 8; y++)
        for (let u = 0; u < 8; u++) {
          let sum = 0;
          for (let x = 0; x < 8; x++) sum += (basis[u * 8 + x] ?? 0) * (block[y * 8 + x] ?? 0);
          rows[y * 8 + u] = sum;
        }
      for (let u = 0; u < 8; u++)
        for (let v = 0; v < 8; v++) {
          let sum = 0;
          for (let y = 0; y < 8; y++) sum += (basis[v * 8 + y] ?? 0) * (rows[y * 8 + u] ?? 0);
          const q = table[v * 8 + u] ?? 1;
          block[v * 8 + u] = Math.round(sum / q) * q;
        }
      // Inverse: columns then rows.
      for (let u = 0; u < 8; u++)
        for (let y = 0; y < 8; y++) {
          let sum = 0;
          for (let v = 0; v < 8; v++) sum += (basis[v * 8 + y] ?? 0) * (block[v * 8 + u] ?? 0);
          rows[y * 8 + u] = sum;
        }
      for (let y = 0; y < 8 && by + y < height; y++)
        for (let x = 0; x < 8 && bx + x < width; x++) {
          let sum = 0;
          for (let u = 0; u < 8; u++) sum += (basis[u * 8 + x] ?? 0) * (rows[y * 8 + u] ?? 0);
          plane[(by + y) * width + bx + x] = sum + 128;
        }
    }
}

/** A colour plane at half size (each 2×2 averaged). */
function halved(plane: Float32Array, width: number, height: number) {
  const w = Math.ceil(width / 2);
  const h = Math.ceil(height / 2);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++)
          sum +=
            plane[Math.min(height - 1, 2 * y + dy) * width + Math.min(width - 1, 2 * x + dx)] ?? 0;
      out[y * w + x] = sum / 4;
    }
  return { plane: out, width: w, height: h };
}

/** A half-size plane back at full size, each pixel ¾ its own half-pixel and ¼ the next (as
 * decoders' smooth upsampling does). */
function doubled(half: Float32Array, w: number, h: number, width: number, height: number) {
  const out = new Float32Array(width * height);
  const at = (x: number, y: number) =>
    half[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))] ?? 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const hx = x >> 1;
      const hy = y >> 1;
      const nx = x & 1 ? hx + 1 : hx - 1;
      const ny = y & 1 ? hy + 1 : hy - 1;
      out[y * width + x] = (9 * at(hx, hy) + 3 * at(nx, hy) + 3 * at(hx, ny) + at(nx, ny)) / 16;
    }
  return out;
}

/** The picture as a JPEG stored with `storage` would give it back. Without the file's tables,
 * only its colour is stored at half resolution. */
export function likeJpeg(picture: Picture, storage?: JpegStorage): Picture {
  const { width, height } = picture;
  const n = width * height;
  const y = new Float32Array(n);
  const cb = new Float32Array(n);
  const cr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = picture.data[i * 4] ?? 0;
    const g = picture.data[i * 4 + 1] ?? 0;
    const b = picture.data[i * 4 + 2] ?? 0;
    y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    cb[i] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    cr[i] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  }
  const half = !storage || storage.halfColour;
  const colour = (plane: Float32Array) => {
    if (!half) {
      if (storage) quantise(plane, width, height, storage.chroma);
      return plane;
    }
    const small = halved(plane, width, height);
    if (storage) quantise(small.plane, small.width, small.height, storage.chroma);
    return doubled(small.plane, small.width, small.height, width, height);
  };
  if (storage) quantise(y, width, height, storage.luma);
  const blue = colour(cb);
  const red = colour(cr);
  const data = new Uint8ClampedArray(picture.data);
  for (let i = 0; i < n; i++) {
    const luma = y[i] ?? 0;
    const u = (blue[i] ?? 128) - 128;
    const v = (red[i] ?? 128) - 128;
    data[i * 4] = luma + 1.402 * v;
    data[i * 4 + 1] = luma - 0.344136 * u - 0.714136 * v;
    data[i * 4 + 2] = luma + 1.772 * u;
  }
  return { ...picture, data };
}
