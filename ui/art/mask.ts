// Which pixels of a layer's crop are its own to measure: those no later layer paints over.
import { areaOf, intersect, type Rect } from "./pixels.js";

/** 1 for each pixel of `area` (row by row) that counts. */
export type Mask = { readonly area: Rect; readonly bits: Uint8Array };

export const seen = (mask: Mask | undefined, x: number, y: number): boolean => {
  if (!mask) return true;
  const { area, bits } = mask;
  if (x < area.x0 || y < area.y0 || x >= area.x1 || y >= area.y1) return false;
  return bits[(y - area.y0) * (area.x1 - area.x0) + (x - area.x0)] === 1;
};

/** `area` with every pixel under one of `over` left out. */
export function visibleMask(area: Rect, over: readonly Rect[]): Mask {
  const width = area.x1 - area.x0;
  const bits = new Uint8Array(width * (area.y1 - area.y0)).fill(1);
  for (const cover of over) {
    const hit = intersect(area, cover);
    if (areaOf(hit) === 0) continue;
    for (let y = hit.y0; y < hit.y1; y++)
      bits.fill(
        0,
        (y - area.y0) * width + (hit.x0 - area.x0),
        (y - area.y0) * width + (hit.x1 - area.x0),
      );
  }
  return { area, bits };
}

/** The mask moved by (dx, dy). */
export const movedMask = (mask: Mask, dx: number, dy: number): Mask => ({
  area: {
    x0: mask.area.x0 + dx,
    y0: mask.area.y0 + dy,
    x1: mask.area.x1 + dx,
    y1: mask.area.y1 + dy,
  },
  bits: mask.bits,
});

/** How many pixels of `box` the mask keeps. */
export function seenIn(mask: Mask, box: Rect): number {
  let n = 0;
  const hit = intersect(mask.area, box);
  for (let y = hit.y0; y < hit.y1; y++)
    for (let x = hit.x0; x < hit.x1; x++) if (seen(mask, x, y)) n++;
  return n;
}
