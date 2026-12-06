// Where one layer's crop of our picture sits in the reference: normalised cross-correlation on
// luminance (as OpenCV's TM_CCOEFF_NORMED) over a bounded window, the peak refined below a
// pixel. Pure; luminance planes come in as Float32Arrays of width × height.
import { type Mask, seen } from "./mask.js";
import type { Rect } from "./pixels.js";

/** How far (px) a layer is looked for around its own place. */
export const searchWindow = 8;

/** A template's luminance spread (standard deviation, 0–255) below which it is flat: nothing in it
 * to place, so its position can't be measured. */
export const flatSpread = 2;

/** Two peaks this close in score are a tie: the match is ambiguous. */
const tie = 0.004;

/** A template larger than this many pixels is searched on every other pixel, then refined. */
const sparseAbove = 6000;

export type Plane = {
  readonly luma: Float32Array;
  readonly width: number;
  readonly height: number;
};

export type Placement = {
  /** Integer offset of the best match (reference = ours + offset). */
  readonly ox: number;
  readonly oy: number;
  /** The offset refined below a pixel (a parabola through the peak and its neighbours). */
  readonly dx: number;
  readonly dy: number;
  /** The peak's normalised correlation, −1 to 1 (1: the same picture, up to brightness). */
  readonly similarity: number;
  /** The template's luminance spread (0–255). */
  readonly spread: number;
  /** An axis along which the peak is flat (a long divider has no measurable x). */
  readonly flatX: boolean;
  readonly flatY: boolean;
  /** Another peak, more than a pixel away from the best, scores within a tie of it. */
  readonly ambiguous: boolean;
};

/** The correlation of `crop` of `ours` with the reference at offset (ox, oy), sampling every
 * `step` pixels. Only the part of the crop that lands inside the reference counts. */
export function correlate(
  ours: Plane,
  reference: Plane,
  crop: Rect,
  ox: number,
  oy: number,
  step = 1,
  mask?: Mask,
): number {
  const x0 = Math.max(crop.x0, -ox, 0);
  const y0 = Math.max(crop.y0, -oy, 0);
  const x1 = Math.min(crop.x1, reference.width - ox, ours.width);
  const y1 = Math.min(crop.y1, reference.height - oy, ours.height);
  let n = 0;
  let st = 0;
  let ss = 0;
  let stt = 0;
  let sss = 0;
  let sts = 0;
  for (let y = y0; y < y1; y += step) {
    const rowT = y * ours.width;
    const rowS = (y + oy) * reference.width + ox;
    const rowM = mask ? (y - mask.area.y0) * (mask.area.x1 - mask.area.x0) - mask.area.x0 : 0;
    for (let x = x0; x < x1; x += step) {
      if (
        mask &&
        (y < mask.area.y0 ||
          y >= mask.area.y1 ||
          x < mask.area.x0 ||
          x >= mask.area.x1 ||
          mask.bits[rowM + x] !== 1)
      )
        continue;
      const t = ours.luma[rowT + x] ?? 0;
      const s = reference.luma[rowS + x] ?? 0;
      n++;
      st += t;
      ss += s;
      stt += t * t;
      sss += s * s;
      sts += t * s;
    }
  }
  if (n < 2) return 0;
  const varT = stt - (st * st) / n;
  const varS = sss - (ss * ss) / n;
  // A flat side has nothing to correlate: no match, whatever the other holds.
  if (varT <= n * 1e-3 || varS <= n * 1e-3) return 0;
  return (sts - (st * ss) / n) / Math.sqrt(varT * varS);
}

/** The template's luminance standard deviation. */
export function spreadOf(plane: Plane, crop: Rect, mask?: Mask): number {
  let n = 0;
  let sum = 0;
  let sq = 0;
  for (let y = Math.max(0, crop.y0); y < Math.min(plane.height, crop.y1); y++)
    for (let x = Math.max(0, crop.x0); x < Math.min(plane.width, crop.x1); x++) {
      if (mask && !seen(mask, x, y)) continue;
      const v = plane.luma[y * plane.width + x] ?? 0;
      n++;
      sum += v;
      sq += v * v;
    }
  return n ? Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) : 0;
}

/** The vertex of a parabola through three samples, as an offset from the middle (−0.5 to 0.5). */
function vertex(left: number, middle: number, right: number): number {
  const bend = left - 2 * middle + right;
  if (bend >= -1e-9) return 0;
  return Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend)));
}

/**
 * The best place of `crop` (a box in ours) in the reference within ±`window` px, its score and
 * how sure it is. `excluded` offsets (taken by a twin layer) are skipped.
 */
export function place(
  ours: Plane,
  reference: Plane,
  crop: Rect,
  window = searchWindow,
  excluded?: (ox: number, oy: number) => boolean,
  mask?: Mask,
): Placement {
  const spread = spreadOf(ours, crop, mask);
  const size = (crop.x1 - crop.x0) * (crop.y1 - crop.y0);
  const step = size > sparseAbove ? 2 : 1;
  const side = 2 * window + 1;
  const scores = new Float64Array(side * side).fill(Number.NEGATIVE_INFINITY);
  const at = (ox: number, oy: number) => (oy + window) * side + (ox + window);
  let best = { ox: 0, oy: 0, score: Number.NEGATIVE_INFINITY };
  const consider = (ox: number, oy: number, stepHere: number) => {
    if (excluded?.(ox, oy)) return;
    const score = correlate(ours, reference, crop, ox, oy, stepHere, mask);
    scores[at(ox, oy)] = score;
    // Ties go to the smaller move: a layer stays put unless the reference says otherwise.
    const better =
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && Math.hypot(ox, oy) < Math.hypot(best.ox, best.oy));
    if (better) best = { ox, oy, score };
  };
  for (let oy = -window; oy <= window; oy++)
    for (let ox = -window; ox <= window; ox++) consider(ox, oy, step);
  if (step > 1) {
    // Refined on every pixel around the sparse peak.
    const around = best;
    best = { ox: 0, oy: 0, score: Number.NEGATIVE_INFINITY };
    for (let oy = around.oy - 2; oy <= around.oy + 2; oy++)
      for (let ox = around.ox - 2; ox <= around.ox + 2; ox++)
        if (Math.abs(ox) <= window && Math.abs(oy) <= window) consider(ox, oy, 1);
    for (let oy = -window; oy <= window; oy++)
      for (let ox = -window; ox <= window; ox++)
        if (Math.abs(ox - around.ox) > 2 || Math.abs(oy - around.oy) > 2)
          scores[at(ox, oy)] = Number.NEGATIVE_INFINITY;
  }
  const score = (ox: number, oy: number) =>
    Math.abs(ox) <= window && Math.abs(oy) <= window
      ? (scores[at(ox, oy)] ?? Number.NEGATIVE_INFINITY)
      : Number.NEGATIVE_INFINITY;
  const peak = best.score;
  const left = score(best.ox - 1, best.oy);
  const right = score(best.ox + 1, best.oy);
  const up = score(best.ox, best.oy - 1);
  const down = score(best.ox, best.oy + 1);
  const finite = (v: number) => (Number.isFinite(v) ? v : peak - 1);
  const flatX = finite(left) >= peak - 1e-3 && finite(right) >= peak - 1e-3;
  const flatY = finite(up) >= peak - 1e-3 && finite(down) >= peak - 1e-3;
  const dx = best.ox + (flatX ? 0 : vertex(finite(left), peak, finite(right)));
  const dy = best.oy + (flatY ? 0 : vertex(finite(up), peak, finite(down)));
  let ambiguous = false;
  if (step === 1 && peak > 0)
    for (let oy = -window; oy <= window && !ambiguous; oy++)
      for (let ox = -window; ox <= window; ox++) {
        if (Math.max(Math.abs(ox - best.ox), Math.abs(oy - best.oy)) <= 1) continue;
        const other = score(ox, oy);
        if (other < peak - tie) continue;
        // Only a separate peak: a ridge falling away from the best isn't a second place.
        const isPeak = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].every(([ax, ay]) => score(ox + (ax ?? 0), oy + (ay ?? 0)) <= other);
        if (isPeak && !(flatX && oy === best.oy) && !(flatY && ox === best.ox)) {
          ambiguous = true;
          break;
        }
      }
  return {
    ox: best.ox,
    oy: best.oy,
    dx: Math.round(dx * 10) / 10,
    dy: Math.round(dy * 10) / 10,
    similarity: Number.isFinite(peak) ? Math.round(peak * 1000) / 1000 : 0,
    spread,
    flatX,
    flatY,
    ambiguous,
  };
}
