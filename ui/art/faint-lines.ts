// A hairline drawn faintly (a settings divider a few levels off its ground) differs by less
// than JPEG or antialiasing move a pixel, so pixel by pixel it is explained. What sets it apart
// is that it is coherent: a long, thin, straight run of pixels all moved the same way, which
// noise and soft edges never draw. Pure.
import { explainedBy } from "./explain.js";
import type { Picture, Rect } from "./pixels.js";

/** Levels (0–255, mean of the channels) a faint line's pixels differ by at least; twice that
 * against a JPEG reference, whose stored flat colour and ringing drift by a few levels. */
export const faintLevel = 3;
/** Levels a pixel may fall outside its neighbours' range and still be explained, here. */
const tightSlack = 2;
/** A run this long (px) is a line, not a speck or a letter's edge. */
export const lineLength = 32;
/** Rows (or columns) this far beside the run differ on fewer than this share of it: thin. */
const besideShare = 0.5;

export type FaintLine = {
  readonly box: Rect;
  /** The side whose line it is (the one that draws it apart from what lies beside it). */
  readonly side: "ours" | "reference";
  readonly pixels: number;
};

/** The signed difference (ours − reference, mean of channels) where a pixel differs faintly. */
function faintDifferences(
  ours: Picture,
  reference: Picture,
  open: Uint8Array,
  least: number,
): Float32Array {
  const { width, height } = ours;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!open[p]) continue;
      const i = p * 4;
      const d =
        ((ours.data[i] ?? 0) -
          (reference.data[i] ?? 0) +
          (ours.data[i + 1] ?? 0) -
          (reference.data[i + 1] ?? 0) +
          (ours.data[i + 2] ?? 0) -
          (reference.data[i + 2] ?? 0)) /
        3;
      if (Math.abs(d) < least) continue;
      if (
        explainedBy(ours, x, y, reference, x, y, tightSlack) &&
        explainedBy(reference, x, y, ours, x, y, tightSlack)
      )
        continue;
      out[p] = d;
    }
  return out;
}

/** Lightness of a pixel (mean of channels). */
const level = (picture: Picture, x: number, y: number) => {
  const i = (y * picture.width + x) * 4;
  return ((picture.data[i] ?? 0) + (picture.data[i + 1] ?? 0) + (picture.data[i + 2] ?? 0)) / 3;
};

/** Along a run (row `line` from `start` to `end`, or that column), the mean of `f` over the
 * pixels beside it on one side (`by` −1 or +1), if that side is inside the picture. */
function meanBeside(
  picture: Picture,
  across: boolean,
  line: number,
  start: number,
  end: number,
  by: number,
): number | undefined {
  const limit = across ? picture.height : picture.width;
  if (line + by < 0 || line + by >= limit) return;
  let sum = 0;
  for (let s = start; s < end; s++)
    sum += across
      ? level(picture, s, line) - level(picture, s, line + by)
      : level(picture, line, s) - level(picture, line + by, s);
  return sum / (end - start);
}

/** Whether the run is a line one side draws on flat ground: on `side` it stands apart from
 * the pixels on both sides of it, the same way; on `other` it is level with them. (A border
 * drawn half a pixel over, or JPEG's ringing beside an edge, is neither.) */
function ridge(
  side: Picture,
  other: Picture,
  across: boolean,
  line: number,
  start: number,
  end: number,
  least: number,
): boolean {
  const near = [-1, 1].map((by) => meanBeside(side, across, line, start, end, by));
  const far = [-1, 1].map((by) => meanBeside(other, across, line, start, end, by));
  const apart = near.filter((d): d is number => d !== undefined);
  const flat = far.filter((d): d is number => d !== undefined);
  if (!apart.length) return false;
  const sign = Math.sign(apart[0] ?? 0);
  return (
    apart.every((d) => Math.sign(d) === sign && Math.abs(d) >= least) &&
    flat.every((d) => Math.abs(d) <= tightSlack)
  );
}

/**
 * Long thin straight runs of faint, same-signed differences, over the pixels `open` keeps (1:
 * not accounted for by a layer, not declared, not already left over). Both pictures are the
 * same size.
 */
export function faintLines(
  ours: Picture,
  reference: Picture,
  open: Uint8Array,
  least = faintLevel,
): FaintLine[] {
  const { width, height } = ours;
  const d = faintDifferences(ours, reference, open, least);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : (d[y * width + x] ?? 0);
  const found: FaintLine[] = [];
  // Along rows (horizontal lines) and down columns (vertical ones).
  for (const across of [true, false]) {
    const lines = across ? height : width;
    const span = across ? width : height;
    const pick = (line: number, step: number) => (across ? at(step, line) : at(line, step));
    for (let line = 0; line < lines; line++) {
      let start = 0;
      for (let step = 0; step <= span; step++) {
        const here = step < span ? pick(line, step) : 0;
        const first = pick(line, start);
        if (step < span && here !== 0 && Math.sign(here) === Math.sign(first)) continue;
        const length = step - start;
        if (first !== 0 && length >= lineLength) {
          let beside = 0;
          for (let s = start; s < step; s++)
            if (pick(line - 2, s) !== 0 || pick(line + 2, s) !== 0) beside++;
          // The side whose line it is: the one it stands out on while the other lies flat (at
          // the screen's edge, against the one row or column beside it).
          const side = ridge(ours, reference, across, line, start, step, least)
            ? "ours"
            : ridge(reference, ours, across, line, start, step, least)
              ? "reference"
              : undefined;
          if (side && beside < length * besideShare)
            found.push({
              box: across
                ? { x0: start, y0: line, x1: step, y1: line + 1 }
                : { x0: line, y0: start, x1: line + 1, y1: step },
              side,
              pixels: length,
            });
        }
        start = here !== 0 ? step : step + 1;
      }
    }
  }
  return found;
}
