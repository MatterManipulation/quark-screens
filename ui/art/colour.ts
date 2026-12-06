// A layer's colours: its fill compared pixel for pixel at the found place, and its ink (text,
// strokes, borders) compared as each picture's own strongest ink, since how much of a thin
// stroke reaches full colour is the rasterizer's (weight, gamma, scale), not the design's.
import { type Mask, seen } from "./mask.js";
import {
  areaOf,
  channelGap,
  clampRect,
  deltaE,
  grow,
  labOf,
  type Picture,
  type Rect,
} from "./pixels.js";

export const pixel = (picture: Picture, x: number, y: number): number[] => {
  const i = (y * picture.width + x) * 4;
  return [picture.data[i] ?? 0, picture.data[i + 1] ?? 0, picture.data[i + 2] ?? 0];
};

/** The pixel averaged with its row neighbours: a picture's strongest pixels read without the
 * colour fringes subpixel rendering gives its edges. */
const smoothed = (picture: Picture, x: number, y: number): number[] => {
  const left = pixel(picture, Math.max(0, x - 1), y);
  const middle = pixel(picture, x, y);
  const right = pixel(picture, Math.min(picture.width - 1, x + 1), y);
  return [0, 1, 2].map((c) => ((left[c] ?? 0) + (middle[c] ?? 0) + (right[c] ?? 0)) / 3);
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? (sorted[Math.floor(sorted.length / 2)] ?? 0) : 0;
};
const medianColour = (colours: readonly number[][]) =>
  [0, 1, 2].map((c) => median(colours.map((rgb) => rgb[c] ?? 0)));

/** A pixel this far (largest channel) from the fill is ink. */
const inkGap = 24;
/** A fill pixel is this close to the most common colour. */
const fillGap = 4;
/** The share of a side's ink, farthest from its fill, that says its colour. */
const peakShare = 0.1;
/** Pixels a colour needs before it is judged. */
const enough = 4;

/** The most common colour in `area` (4-level bins), among the pixels the mask keeps. */
export function dominant(picture: Picture, area: Rect, mask?: Mask): number[] {
  const counts = new Map<number, { n: number; at: number[] }>();
  let best: { n: number; at: number[] } | undefined;
  const box = clampRect(area, picture);
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      if (!seen(mask, x, y)) continue;
      const rgb = pixel(picture, x, y);
      const key = ((rgb[0] ?? 0) >> 2) * 4096 + ((rgb[1] ?? 0) >> 2) * 64 + ((rgb[2] ?? 0) >> 2);
      const entry = counts.get(key) ?? { n: 0, at: rgb };
      entry.n++;
      counts.set(key, entry);
      if (!best || entry.n > best.n) best = entry;
    }
  return best?.at ?? [0, 0, 0];
}

/** A side's ink in `area` against its fill (its own most common colour, unless the fill is
 * given), if it has ink: the median of its strongest pixels. Ink drawn in one colour (`summed`:
 * text, icons) takes its hue from all its ink summed instead (subpixel rendering spreads each
 * channel's ink a third of a pixel apart but keeps how much there is, so the sum has no colour
 * fringes) and its strength from its strongest pixels along that hue. */
function peakInk(
  picture: Picture,
  area: Rect,
  mask?: Mask,
  given?: readonly number[],
  summed = false,
): { ink: number[]; fill: number[] } | undefined {
  const box = clampRect(area, picture);
  const fill = given ? [...given] : dominant(picture, box, mask);
  const ink: number[][] = [];
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      if (!seen(mask, x, y)) continue;
      const rgb = summed ? pixel(picture, x, y) : smoothed(picture, x, y);
      if (channelGap(rgb, fill) > inkGap) ink.push(rgb.map((v, c) => v - (fill[c] ?? 0)));
    }
  if (ink.length < enough) return;
  const top = (n: number) => Math.max(enough, Math.ceil(n * peakShare));
  if (!summed) {
    const strongest = [...ink].sort((a, b) => channelGap(b, [0, 0, 0]) - channelGap(a, [0, 0, 0]));
    return {
      fill,
      ink: medianColour(
        strongest.slice(0, top(strongest.length)).map((d) => d.map((v, c) => v + (fill[c] ?? 0))),
      ),
    };
  }
  const sum = [0, 1, 2].map((c) => ink.reduce((n, d) => n + (d[c] ?? 0), 0));
  const length = Math.hypot(...sum);
  if (!length) return;
  const unit = sum.map((v) => v / length);
  const along = ink
    .map((d) => d.reduce((n, v, c) => n + v * (unit[c] ?? 0), 0))
    .sort((a, b) => b - a);
  const strength = median(along.slice(0, top(along.length)));
  return {
    fill,
    ink: fill.map((v, c) => Math.min(255, Math.max(0, v + (unit[c] ?? 0) * strength))),
  };
}

type Pair = { readonly ours: readonly number[]; readonly reference: readonly number[] };

export type ColourFact = {
  /** The fill, compared pixel for pixel. */
  readonly fill?: Pair;
  /** Each side's strongest ink, with the fill it stands on. */
  readonly ink?: {
    readonly ours: readonly number[];
    readonly reference: readonly number[];
    readonly grounds: Pair;
  };
};

/**
 * The larger of the fill's and the ink's colour difference. `box` is in ours; the reference's
 * is at (ox, oy) from it. `mask` keeps ours's own pixels (in ours's coordinates).
 */
export function colourFact(
  ours: Picture,
  reference: Picture,
  box: Rect,
  ox: number,
  oy: number,
  mask?: Mask,
  /** Judge the fill too (a shape's or picture's own); text and icons stand on their parent's. */
  withFill = true,
): ColourFact | undefined {
  const inner = box.x1 - box.x0 > 2 && box.y1 - box.y0 > 2 ? grow(box, -1) : box;
  const there = { x0: inner.x0 + ox, y0: inner.y0 + oy, x1: inner.x1 + ox, y1: inner.y1 + oy };
  const theirMask = mask && {
    area: {
      x0: mask.area.x0 + ox,
      y0: mask.area.y0 + oy,
      x1: mask.area.x1 + ox,
      y1: mask.area.y1 + oy,
    },
    bits: mask.bits,
  };
  const fill = dominant(ours, inner, mask);
  const fillPixels: [number, number][] = [];
  for (let y = inner.y0; y < inner.y1; y++)
    for (let x = inner.x0; x < inner.x1; x++) {
      const rx = x + ox;
      const ry = y + oy;
      if (!seen(mask, x, y) || rx < 0 || ry < 0 || rx >= reference.width || ry >= reference.height)
        continue;
      if (channelGap(pixel(ours, x, y), fill) <= fillGap) fillPixels.push([x, y]);
    }
  const fillPair =
    fillPixels.length >= enough
      ? {
          ours: medianColour(fillPixels.map(([x, y]) => pixel(ours, x, y))),
          reference: medianColour(fillPixels.map(([x, y]) => pixel(reference, x + ox, y + oy))),
        }
      : undefined;
  const oursInk = peakInk(ours, inner, mask, undefined, !withFill);
  const theirInk = areaOf(clampRect(there, reference))
    ? // The reference's fill is read at our fill's pixels, so noise can't make its ink its fill.
      peakInk(reference, there, theirMask, fillPair?.reference, !withFill)
    : undefined;
  const inkPair =
    oursInk && theirInk
      ? {
          ours: oursInk.ink,
          reference: theirInk.ink,
          grounds: { ours: oursInk.fill, reference: theirInk.fill },
        }
      : undefined;
  if (!(withFill && fillPair) && !inkPair) return;
  return { ...(withFill && fillPair && { fill: fillPair }), ...(inkPair && { ink: inkPair }) };
}

/** How strongly each side draws its ink against its ground (Lab lightness): the reference's
 * contrast over ours. A renderer that draws text heavier draws all of it heavier. */
export function inkWeight(ink: NonNullable<ColourFact["ink"]>): InkWeight {
  const a = labOf(ink.ours);
  const ga = labOf(ink.grounds.ours);
  const b = labOf(ink.reference);
  const gb = labOf(ink.grounds.reference);
  const ours = a[0] - ga[0];
  const theirs = b[0] - gb[0];
  const oursChroma = Math.hypot(a[1] - ga[1], a[2] - ga[2]);
  const theirChroma = Math.hypot(b[1] - gb[1], b[2] - gb[2]);
  return {
    ...(Math.abs(ours) >= 10 && Math.sign(ours) === Math.sign(theirs) && { l: theirs / ours }),
    // Colour as well as lightness: JPEG's colour subsampling greys every thin coloured stroke.
    ...(oursChroma >= 10 && { c: theirChroma / oursChroma }),
  };
}

/** How a picture draws thin ink against ours: its contrast in lightness and in colour. */
export type InkWeight = { readonly l?: number; readonly c?: number };

/** A fill this far apart (CIE76) is another colour: about twice what a person notices side by
 * side, above JPEG's and colour management's drift on flat colour. */
export const fillLimit = 5;
/** Ink (text, strokes, borders) this far apart is another colour. Thin ink is drawn by each
 * renderer, scale and JPEG's colour subsampling its own way, so it is allowed twice the fill's. */
export const inkLimit = 10;

export type ColourDifference = {
  readonly dE: number;
  readonly part: "fill" | "ink";
  readonly ours: readonly number[];
  readonly reference: readonly number[];
};

/** How far a thin stroke's strongest ink may sit along its ground-to-ink line (its contrast,
 * against ours): a stroke 1–2 px wide reaches more or less of its colour by where it falls on
 * the pixels (half a pixel over, another scale). Its hue, off that line, may not. */
export const strokeCoverage: readonly [number, number] = [0.75, 4 / 3];

/** Distance (Lab) from `theirs` to the nearest of `ground + t·(ink − ground)`, t in `range`. */
function alongDistance(
  ground: readonly number[],
  ink: readonly number[],
  theirs: readonly number[],
  range: readonly [number, number],
): number {
  const d = [0, 1, 2].map((c) => (ink[c] ?? 0) - (ground[c] ?? 0));
  const e = [0, 1, 2].map((c) => (theirs[c] ?? 0) - (ground[c] ?? 0));
  const dd = d.reduce((n, v) => n + v * v, 0);
  const best = dd ? d.reduce((n, v, c) => n + v * (e[c] ?? 0), 0) / dd : 1;
  const t = Math.min(range[1], Math.max(range[0], best));
  return Math.hypot(...[0, 1, 2].map((c) => t * (d[c] ?? 0) - (e[c] ?? 0)));
}

/** The colour difference of a layer: its fill's, and its ink's, the nearer of as drawn and as
 * drawn at the picture's own ink weight. Thin strokes (`coverage`) may also reach more or less
 * of their colour. The one furthest past its limit. */
export function colourDifference(
  fact: ColourFact,
  weight: InkWeight = {},
  coverage: readonly [number, number] = [1, 1],
): ColourDifference | undefined {
  const found: ColourDifference[] = [];
  if (fact.fill)
    found.push({ dE: deltaE(fact.fill.ours, fact.fill.reference), part: "fill", ...fact.fill });
  if (fact.ink) {
    const ground = labOf(fact.ink.grounds.ours);
    const ink = labOf(fact.ink.ours);
    const scale = [weight.l ?? 1, weight.c ?? 1, weight.c ?? 1];
    const weighted = [0, 1, 2].map(
      (c) => (ground[c] ?? 0) + ((ink[c] ?? 0) - (ground[c] ?? 0)) * (scale[c] ?? 1),
    );
    const theirs = labOf(fact.ink.reference);
    found.push({
      dE: Math.min(
        alongDistance(ground, ink, theirs, coverage),
        alongDistance(ground, weighted, theirs, coverage),
      ),
      part: "ink",
      ours: fact.ink.ours,
      reference: fact.ink.reference,
    });
  }
  const past = (item: ColourDifference) => item.dE / (item.part === "fill" ? fillLimit : inkLimit);
  const worst = found.sort((a, b) => past(b) - past(a))[0];
  return worst && { ...worst, dE: Math.round(worst.dE * 10) / 10 };
}

/** Whether a colour difference is another colour. */
export const recoloured = (difference: { dE?: number; part?: "fill" | "ink" }) =>
  (difference.dE ?? 0) >= (difference.part === "ink" ? inkLimit : fillLimit);

/** The box of the ink (far from the most common colour) inside `area` of a picture. */
export function inkBox(picture: Picture, area: Rect, mask?: Mask): Rect | undefined {
  const box = clampRect(area, picture);
  if (areaOf(box) === 0) return;
  const ground = dominant(picture, box, mask);
  let most = 0;
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++)
      if (seen(mask, x, y)) most = Math.max(most, channelGap(pixel(picture, x, y), ground));
  // Half the strongest ink: an edge counts the same at any weight or antialiasing.
  const limit = Math.max(inkGap, most / 2);
  let found: { x0: number; y0: number; x1: number; y1: number } | undefined;
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      if (!seen(mask, x, y) || channelGap(pixel(picture, x, y), ground) <= limit) continue;
      if (!found) found = { x0: x, y0: y, x1: x + 1, y1: y + 1 };
      else {
        found.x0 = Math.min(found.x0, x);
        found.y0 = Math.min(found.y0, y);
        found.x1 = Math.max(found.x1, x + 1);
        found.y1 = Math.max(found.y1, y + 1);
      }
    }
  return found;
}
