// Where a layer's ink jumps: at the place found below a pixel, pixels one side draws at half
// its ink's strength or more apart from the other. Another renderer, scale or half a pixel
// softens edges; a stroke added or taken away (a slash, a lid) jumps.
import { explainedBy, groups, inkScale } from "./explain.js";
import { type Mask, seen } from "./mask.js";
import { grow, type Picture, type Rect } from "./pixels.js";

/** Pixels (largest 8-connected group) where the two sides, registered below a pixel, differ by
 * at least `share` of the stronger side's ink contrast: a stroke one has and the other hasn't,
 * not an edge drawn softer. */
export function jumps(
  ours: Picture,
  reference: Picture,
  box: Rect,
  ox: number,
  oy: number,
  mask?: Mask,
  /** Also require that neither side's neighbours explain the other (fills and borders, where
   * a gradient or a soft edge moved a pixel jumps without being drawn differently). Thin
   * strokes leave it out: their neighbours always hold some ink. */
  gated = true,
  share = 0.5,
): { n: number; largest: number } {
  const a = inkScale(ours, box, grow(box, 2));
  const there = { x0: box.x0 + ox, y0: box.y0 + oy, x1: box.x1 + ox, y1: box.y1 + oy };
  const b = inkScale(reference, there, grow(there, 2));
  // Too faint to tell ink from ground: nothing jumps.
  if (Math.max(a.contrast, b.contrast) < 12) return { n: 0, largest: 0 };
  const limit = Math.max(a.contrast, b.contrast) * share;
  const width = box.x1 - box.x0;
  const bits = new Uint8Array(Math.max(0, width * (box.y1 - box.y0)));
  let n = 0;
  for (let y = Math.max(0, box.y0); y < Math.min(ours.height, box.y1); y++)
    for (let x = Math.max(0, box.x0); x < Math.min(ours.width, box.x1); x++) {
      const rx = x + ox;
      const ry = y + oy;
      if (!seen(mask, x, y) || rx < 0 || ry < 0 || rx >= reference.width || ry >= reference.height)
        continue;
      const i = (y * ours.width + x) * 4;
      const j = (ry * reference.width + rx) * 4;
      let gap = 0;
      for (let c = 0; c < 3; c++) {
        const da = (ours.data[i + c] ?? 0) - (a.ground[c] ?? 0);
        const db = (reference.data[j + c] ?? 0) - (b.ground[c] ?? 0);
        gap = Math.max(gap, Math.abs(da - db));
      }
      // An edge drawn a little over is explained by what the other side draws beside it.
      if (
        gap < limit ||
        (gated &&
          explainedBy(ours, x, y, reference, rx, ry) &&
          explainedBy(reference, rx, ry, ours, x, y))
      )
        continue;
      bits[(y - box.y0) * width + (x - box.x0)] = 1;
      n++;
    }
  return { n, largest: n ? (groups(bits, box)[0]?.n ?? 0) : 0 };
}
