// A text layer's words, as a person reads them: bands of rows with ink are lines, runs of
// columns with ink separated by a space's gap are words. Another engine lays the same words
// out a little wider or narrower (hinting, rounded advances), so text is placed word by word:
// where its first word starts, how far its last word drifts, how alike its least alike word is.
import { dominant, pixel } from "./colour.js";
import { type Mask, seen } from "./mask.js";
import { channelGap, clampRect, type Picture, type Rect } from "./pixels.js";

/** Ink is at least this far (largest channel) from the layer's own ground. */
const inkGap = 24;

/** The ink of `area`: 1 per pixel far from the area's most common colour (half the strongest). */
function inkOf(picture: Picture, area: Rect, mask?: Mask): Uint8Array {
  const ground = dominant(picture, area, mask);
  const width = area.x1 - area.x0;
  const gaps = new Float32Array(width * (area.y1 - area.y0));
  let most = 0;
  for (let y = area.y0; y < area.y1; y++)
    for (let x = area.x0; x < area.x1; x++) {
      if (!seen(mask, x, y)) continue;
      const gap = channelGap(pixel(picture, x, y), ground);
      gaps[(y - area.y0) * width + (x - area.x0)] = gap;
      most = Math.max(most, gap);
    }
  const limit = Math.max(inkGap, most / 2);
  return Uint8Array.from(gaps, (gap) => (gap > limit ? 1 : 0));
}

/** Runs of indexes where `has` is true, joining gaps up to `join`. */
function runs(length: number, has: (i: number) => boolean, join: number): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  let last = -1;
  for (let i = 0; i < length; i++) {
    if (!has(i)) continue;
    if (start >= 0 && i - last - 1 <= join) last = i;
    else {
      if (start >= 0) out.push([start, last + 1]);
      start = i;
      last = i;
    }
  }
  if (start >= 0) out.push([start, last + 1]);
  return out;
}

/** The words of a text layer's `box` in ours, line by line, left to right. */
export function wordsOf(picture: Picture, box: Rect, mask?: Mask): Rect[] {
  const area = clampRect(box, picture);
  const width = area.x1 - area.x0;
  const height = area.y1 - area.y0;
  if (width <= 0 || height <= 0) return [];
  const ink = inkOf(picture, area, mask);
  const row = (y: number) => {
    for (let x = 0; x < width; x++) if (ink[y * width + x]) return true;
    return false;
  };
  // A line's rows touch; accents and descenders a pixel apart stay with it.
  const lines = runs(height, row, 1);
  return lines.flatMap(([top, bottom]) => {
    const column = (x: number) => {
      for (let y = top; y < bottom; y++) if (ink[y * width + x]) return true;
      return false;
    };
    // A space is about a quarter of the line's height; letters sit closer.
    const space = Math.max(2, Math.round((bottom - top) * 0.22));
    return runs(width, column, space - 1).map(([left, right]) => ({
      x0: area.x0 + left,
      y0: area.y0 + top,
      x1: area.x0 + right,
      y1: area.y0 + bottom,
    }));
  });
}
