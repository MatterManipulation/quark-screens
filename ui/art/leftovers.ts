// After every layer is placed: what the two pictures still disagree on that no layer explains
// (a missing divider, an extra badge, a card's fill or border), each with its box and side.

import { contradictions, type Group, groups, unexplained } from "./explain.js";
import { type Accounted, colourLimit, type Layer } from "./facts.js";
import { faintLevel, faintLines } from "./faint-lines.js";
import { type Mask, movedMask, seen } from "./mask.js";
import {
  areaOf,
  clampRect,
  deltaE,
  groundOf,
  grow,
  intersect,
  type Picture,
  type Rect,
} from "./pixels.js";
import { shiftedCrop } from "./resample.js";
import { contraLimit } from "./status.js";

export type Edges = {
  readonly left: boolean;
  readonly right: boolean;
  readonly top: boolean;
  readonly bottom: boolean;
};

export type Leftover = {
  readonly box: Rect;
  readonly side: "reference" | "ours" | "both";
  /** The smallest frame of ours holding it, if any. */
  readonly within?: string;
  readonly pixels: number;
};

/** A group of fewer unexplained pixels than this is noise, not a part (a 2 × 2 dot is a part). */
export const leftoverLimit = 4;
/** How far a pixel may be from its picture's ground (largest channel) and still be ground. */
const groundGap = 12;

const smallestFrame = (frames: readonly Layer[], box: Rect) =>
  frames
    .filter((f) => f.x <= box.x0 && f.y <= box.y0 && f.x + f.w >= box.x1 && f.y + f.h >= box.y1)
    .sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id;

/** How much of `area` differs from the picture's local ground (the most common colour around). */
function drawnShare(picture: Picture, area: Rect): number {
  const around = clampRect(grow(area, 3), picture);
  const ground = groundOf(picture, around);
  let drawn = 0;
  let n = 0;
  for (let y = area.y0; y < area.y1; y++)
    for (let x = area.x0; x < area.x1; x++) {
      const i = (y * picture.width + x) * 4;
      const gap = Math.max(
        Math.abs((picture.data[i] ?? 0) - ground[0]),
        Math.abs((picture.data[i + 1] ?? 0) - ground[1]),
        Math.abs((picture.data[i + 2] ?? 0) - ground[2]),
      );
      n++;
      if (gap > groundGap) drawn++;
    }
  return n ? drawn / n : 0;
}

/**
 * Whether a part is our drawing moved by no more than the tolerance (in half pixels): at some
 * such shift nothing of it is left unexplained and no ink one side lacks remains. A frame's
 * border or fill drawn half a pixel over is explained by what we draw.
 */
function foundNearby(
  ours: Picture,
  reference: Picture,
  box: Rect,
  tolerance: number,
  /** The part's own pixels (in ours): only they must be explained. */
  part: Mask,
): boolean {
  const region = clampRect(grow(box, Math.ceil(tolerance) + 2), ours);
  const own = movedMask(part, -region.x0, -region.y0);
  const inLocal = {
    x0: box.x0 - region.x0,
    y0: box.y0 - region.y0,
    x1: box.x1 - region.x0,
    y1: box.y1 - region.y0,
  };
  // Ink one side draws where the other is bare within a pixel is never a matter of place.
  if (contradictions(ours, reference, box, 0, 0, region, part).largest >= contraLimit) return false;
  const steps = Math.round(tolerance * 2);
  for (let sy = -steps; sy <= steps; sy++)
    for (let sx = -steps; sx <= steps; sx++) {
      const fx = sx / 2;
      const fy = sy / 2;
      const ox = Math.round(fx);
      const oy = Math.round(fy);
      const local = shiftedCrop(ours, region, fx - ox, fy - oy);
      const offX = region.x0 + ox;
      const offY = region.y0 + oy;
      const left = unexplained(
        local,
        reference,
        inLocal,
        offX,
        offY,
        undefined,
        own,
        leftoverLimit,
      );
      // And from the reference's side: what it draws there must be ours moved too (a rule only
      // the reference draws is never explained by our ground beside it).
      const theirs = unexplained(
        reference,
        local,
        box,
        -offX,
        -offY,
        undefined,
        part,
        leftoverLimit,
      );
      if (left.count < leftoverLimit && theirs.count < leftoverLimit) return true;
    }
  return false;
}

/** A group's own pixels as a mask over its box (another part beside it isn't its to explain). */
function ownMask(group: Group, width: number): Mask {
  const w = group.x1 - group.x0;
  const bits = new Uint8Array(w * (group.y1 - group.y0));
  for (const p of group.pixels ?? []) {
    const x = p % width;
    const y = (p - x) / width;
    bits[(y - group.y0) * w + (x - group.x0)] = 1;
  }
  return { area: { x0: group.x0, y0: group.y0, x1: group.x1, y1: group.y1 }, bits };
}

/** Every part left over, largest first. `accounted` says where each layer was found. */
export function leftovers(
  ours: Picture,
  reference: Picture,
  layers: readonly Layer[],
  accounted: readonly Accounted[],
  tolerance: number,
  ignore: readonly Rect[] = [],
  /** Screen edges the reference's picture moved away from: their outermost row or column
   * holds what lay beyond the screen, and isn't judged. */
  movedFrom: Edges = { left: false, right: false, top: false, bottom: false },
  /** The reference is a JPEG: a faint line must stand out beyond what JPEG drifts by. */
  lossy = false,
): Leftover[] {
  const whole = {
    x0: 0,
    y0: 0,
    x1: Math.min(ours.width, reference.width),
    y1: Math.min(ours.height, reference.height),
  };
  const width = whole.x1;
  // 1 where no layer accounts for the pixel and nothing declared covers it.
  const open = new Uint8Array(width * whole.y1).fill(1);
  const clear = (area: Rect, only?: Mask) => {
    const box = clampRect(area, { width: whole.x1, height: whole.y1 });
    for (let y = box.y0; y < box.y1; y++)
      for (let x = box.x0; x < box.x1; x++) if (!only || seen(only, x, y)) open[y * width + x] = 0;
  };
  // A layer accounts for its own pixels, at its place in ours and where it was found.
  for (const item of accounted) {
    const near = item.mask;
    const moved = { x0: item.box.x0 + Math.round(item.dx), y0: item.box.y0 + Math.round(item.dy) };
    const parts = item.parts ?? [
      {
        box: item.box,
        there: {
          ...moved,
          x1: moved.x0 + item.box.x1 - item.box.x0,
          y1: moved.y0 + item.box.y1 - item.box.y0,
        },
      },
    ];
    for (const { box, there } of parts) {
      clear(grow(box, 1), near);
      clear(grow(there, 1), near && movedMask(near, there.x0 - box.x0, there.y0 - box.y0));
    }
  }
  for (const area of ignore) clear(area);
  if (movedFrom.left) clear({ x0: 0, y0: 0, x1: 1, y1: whole.y1 });
  if (movedFrom.right) clear({ x0: whole.x1 - 1, y0: 0, x1: whole.x1, y1: whole.y1 });
  if (movedFrom.top) clear({ x0: 0, y0: 0, x1: whole.x1, y1: 1 });
  if (movedFrom.bottom) clear({ x0: 0, y0: whole.y1 - 1, x1: whole.x1, y1: whole.y1 });
  // Every pixel counts, the screen's outermost rows and columns too (a footer's rule).
  const mask = unexplained(ours, reference, whole).mask.map((bit, p) => bit & (open[p] ?? 0));
  const frames = layers.filter((layer) => layer.frame);
  const within = (box: Rect) => smallestFrame(frames, box);
  // Faint hairlines, where nothing else is left over (judge cut both to one size).
  const faint = faintLines(
    ours,
    reference,
    open.map((bit, p) => (mask[p] ? 0 : bit)),
    lossy ? faintLevel * 2 : faintLevel,
  ).map((line) => {
    const frame = within(line.box);
    return { ...line, ...(frame && { within: frame }) };
  });
  const parts = groups(mask, whole, true)
    .filter((group) => group.n >= leftoverLimit)
    .filter((group) => !foundNearby(ours, reference, group, tolerance, ownMask(group, width)))
    .map((group) => {
      const box: Rect = { x0: group.x0, y0: group.y0, x1: group.x1, y1: group.y1 };
      const inOurs = drawnShare(ours, box);
      const inReference = drawnShare(reference, box);
      const side: Leftover["side"] =
        inReference > 0.5 && inOurs < 0.1
          ? "reference"
          : inOurs > 0.5 && inReference < 0.1
            ? "ours"
            : "both";
      const frame = within(box);
      return { box, side, pixels: group.n, ...(frame && { within: frame }) };
    });
  return [...parts, ...faint].sort((a, b) => b.pixels - a.pixels);
}

/** Most of the screen declared: what's left can't say what the page's ground is. */
const declaredMost = 0.5;

/** Whether the two pictures' page grounds are different colours, outside what was declared
 * never compared (a live camera view can be the whole page's ground). */
export function groundDiffers(
  ours: Picture,
  reference: Picture,
  skip: readonly Rect[] = [],
): { ours: number[]; reference: number[] } | undefined {
  const whole = { x0: 0, y0: 0, x1: ours.width, y1: ours.height };
  const declared = skip.reduce((n, r) => n + areaOf(intersect(r, whole)), 0);
  if (declared >= areaOf(whole) * declaredMost) return;
  const a = groundOf(ours, undefined, skip);
  const b = groundOf(reference, undefined, skip);
  return deltaE(a, b) >= colourLimit ? { ours: a, reference: b } : undefined;
}
