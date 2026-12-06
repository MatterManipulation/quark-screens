// One crop measured at a found place: how alike it is, what it leaves unexplained, the ink one
// side lacks, and its colours. Pure; shared by layers and words.
import { type ColourFact, colourFact } from "./colour.js";
import { contradictions, groups, unexplained } from "./explain.js";
import type { Layer } from "./facts.js";
import { type Mask, movedMask } from "./mask.js";
import { jumps } from "./mass.js";
import { lumaOf, type Picture, type Rect } from "./pixels.js";
import { correlate, type Placement, type Plane } from "./register.js";
import { shiftedCrop } from "./resample.js";

export const shifted = (r: Rect, ox: number, oy: number): Rect => ({
  x0: r.x0 + ox,
  y0: r.y0 + oy,
  x1: r.x1 + ox,
  y1: r.y1 + oy,
});

export type Placed = { layer: Layer; box: Rect; crop: Rect; mask: Mask; at: Placement };

export const fullMask = (area: Rect): Mask => ({
  area,
  bits: new Uint8Array((area.x1 - area.x0) * (area.y1 - area.y0)).fill(1),
});

export type Measures = {
  similarity: number;
  unexplained: number;
  group: number;
  contra: number;
  colour?: ColourFact;
  /** The largest group of pixels that jump by half the ink's contrast. */
  jump?: number;
};

/** A crop measured at a found place (ox, oy whole, dx, dy to a tenth): how alike, what is left
 * unexplained inside `box`, and its colours. */
export function measureAt(
  ours: Picture,
  reference: Picture,
  oursPlane: Plane,
  refPlane: Plane,
  crop: Rect,
  box: Rect,
  mask: Mask,
  place: { ox: number; oy: number; dx: number; dy: number },
  withColour: boolean,
  ownFill = true,
  /** Drawn in thin strokes (an icon): its jumps aren't gated by its neighbours. */
  strokes = false,
): Measures {
  const { ox, oy, dx, dy } = place;
  // Ours moved by the fraction of a pixel the peak says, in the crop's own coordinates.
  const local = shiftedCrop(ours, crop, dx - ox, dy - oy);
  const localPlane = { luma: lumaOf(local), width: local.width, height: local.height };
  const localMask = movedMask(mask, -crop.x0, -crop.y0);
  const inLocal = shifted(box, -crop.x0, -crop.y0);
  const offX = crop.x0 + ox;
  const offY = crop.y0 + oy;
  const whole = { x0: 0, y0: 0, x1: local.width, y1: local.height };
  // The better of the place refined below a pixel and the nearest whole pixel: a refinement
  // that overshoots never makes a layer look less alike than it is.
  const plain = movedMask(localMask, crop.x0, crop.y0);
  const similarity =
    Math.round(
      Math.max(
        correlate(localPlane, refPlane, whole, offX, offY, 1, localMask),
        correlate(oursPlane, refPlane, crop, ox, oy, 1, plain),
      ) * 1000,
    ) / 1000;
  const left = unexplained(local, reference, inLocal, offX, offY, undefined, localMask);
  const colour = withColour
    ? colourFact(local, reference, inLocal, offX, offY, localMask, ownFill)
    : undefined;
  return {
    similarity,
    unexplained: left.count,
    group: groups(left.mask, left.area)[0]?.n ?? 0,
    contra: contradictions(local, reference, inLocal, offX, offY, undefined, localMask).largest,
    jump: jumps(local, reference, inLocal, offX, offY, localMask, !strokes).largest,
    ...(colour && { colour }),
  };
}

export const wholePlace = (at: Placement) => ({ ox: at.ox, oy: at.oy, dx: at.dx, dy: at.dy });
