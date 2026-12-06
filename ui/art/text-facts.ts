// A text layer's facts, word by word: where its first word sits, how its words drift and at
// what width another engine laid them out, how alike its least alike word is, and whether
// its lines break where ours do.
import { contradictions, groups, unexplained } from "./explain.js";
import { type Measures, measureAt, type Placed, shifted, wholePlace } from "./layer-measures.js";
import { type Mask, movedMask } from "./mask.js";
import { areaOf, clampRect, grow, lumaOf, type Picture, type Rect } from "./pixels.js";
import { correlate, flatSpread, type Placement, type Plane, place } from "./register.js";
import { shiftedCrop } from "./resample.js";
import { wordsOf } from "./words.js";

/** Crops take this much of a word's surroundings. */
const pad = 2;

/** A text layer placed word by word: its first word's place, its words' drift along each line
 * (the reference's last word minus its first, against ours), and its least alike word. */
export function textMeasures(
  ours: Picture,
  reference: Picture,
  planes: { readonly ours: Plane; readonly reference: Plane },
  item: Placed,
):
  | (Measures & {
      dx: number;
      dy: number;
      ox: number;
      oy: number;
      drift: number;
      rewrapped: boolean;
      scale: number;
      parts: Part[];
    })
  | undefined {
  const layerMask = item.mask;
  const words = wordsOf(ours, item.box, layerMask);
  // Words stay near where their layer was placed: two twin labels never both take the one
  // the reference draws, whichever of their words looks alike.
  const far = (ox: number, oy: number) =>
    Math.abs(ox - item.at.ox) > wordReach || Math.abs(oy - item.at.oy) > wordReach;
  const found = words
    .map((word) => {
      const crop = clampRect(grow(word, pad), ours);
      const at = place(planes.ours, planes.reference, crop, undefined, far, item.mask);
      return { word, crop, at };
    })
    // A word too plain or too short to place (a dash, a dot) says nothing alone.
    .filter(
      (item) =>
        item.at.spread >= flatSpread &&
        !item.at.ambiguous &&
        item.word.x1 - item.word.x0 >= minWord &&
        areaOf(item.word) >= minWord * minWord * 1.5,
    );
  const first = found[0];
  if (!first) return;
  const measured = found.map((item) => ({
    ...item,
    m: wordAt(ours, reference, planes.reference, item.crop, item.word, item.at, layerMask),
  }));
  const layerScale =
    middleOf(
      measured
        .filter((item) => item.word.x1 - item.word.x0 >= longWord)
        .map((item) => item.m.scale),
    ) ??
    measured[0]?.m.scale ??
    1;
  let drift = 0;
  for (const line of new Set(measured.map((item) => item.word.y0))) {
    const on = measured.filter((item) => item.word.y0 === line);
    const a = on[0];
    const b = on.at(-1);
    if (a && b && b !== a && Math.abs(b.at.dx - a.at.dx) > Math.abs(drift))
      drift = b.at.dx - a.at.dx;
  }
  const whole = measureAt(
    ours,
    reference,
    planes.ours,
    planes.reference,
    item.crop,
    item.box,
    item.mask,
    wholePlace(first.at),
    true,
    false,
  );
  return {
    similarity: Math.min(...measured.map((item) => item.m.similarity)),
    unexplained: measured.reduce((n, item) => n + item.m.unexplained, 0),
    group: Math.max(...measured.map((item) => item.m.group)),
    contra: Math.max(...measured.map((item) => item.m.contra)),
    // Every word on both sides, measured or not: a line is as long as all its ink.
    rewrapped: linesDiffer(
      words,
      wordsOf(
        reference,
        shifted(item.box, first.at.ox, first.at.oy),
        item.mask && movedMask(item.mask, first.at.ox, first.at.oy),
      ),
    ),
    ...(whole.colour && { colour: whole.colour }),
    ox: first.at.ox,
    oy: first.at.oy,
    dx: first.at.dx,
    dy: first.at.dy,
    drift: Math.round(drift * 10) / 10,
    // What the layer accounts for: each line, in ours and where its words were found (a word
    // too small to place alone where its nearest placed neighbour on the line was). Ink
    // beyond a line's ends, or between lines, is still open.
    parts: [...new Set(words.map((word) => word.y0))].map((top) => {
      const on = words.filter((word) => word.y0 === top);
      const there = on.map((word) => {
        const own =
          measured.find((one) => one.word === word) ??
          nearestOnLine(
            measured.filter((one) => one.word.y0 === word.y0),
            word,
          );
        const ox = own ? own.m.ox : first.at.ox;
        const oy = own ? own.at.oy : first.at.oy;
        const wider = Math.ceil(
          (word.x1 - word.x0) * Math.max(0, (own?.m.scale ?? layerScale) - 1),
        );
        return { x0: word.x0 + ox, y0: word.y0 + oy, x1: word.x1 + ox + wider, y1: word.y1 + oy };
      });
      const box = on.reduce(union);
      return { box, there: there.reduce(union) };
    }),
    // The width of its long words (short ones can't tell 1% apart): their middle scale.
    scale: layerScale,
  };
}

/** The widths a word is tried at, against ours: another engine lays a word out 1–2% wider or
 * narrower, a font a pixel larger 4–8% wider; the scale found is a fact of the layer. */
const wordScales = [
  1,
  ...Array.from({ length: 17 }, (_, i) => Math.round((0.92 + i * 0.01) * 100) / 100).filter(
    (s) => s !== 1,
  ),
];

/** One word at its found place, also laid out a little wider or narrower about its left edge
 * (and up to 2 px along its line): the most alike, and what it leaves unexplained. */
function wordAt(
  ours: Picture,
  reference: Picture,
  refPlane: Plane,
  crop: Rect,
  word: Rect,
  at: Placement,
  /** The layer's own pixels (in ours): what later layers paint over isn't its words. */
  mask: Mask,
): Measures & { scale: number; ox: number } {
  const localMask = movedMask(mask, -crop.x0, -crop.y0);
  let best: { similarity: number; local: Picture; ox: number; scale: number } | undefined;
  for (const scale of wordScales)
    for (let shift = -2; shift <= 2; shift++) {
      const ox = at.ox + shift;
      const local = shiftedCrop(
        ours,
        crop,
        scale === 1 && shift === 0 ? at.dx - at.ox : 0,
        at.dy - at.oy,
        scale,
        word.x0,
      );
      const plane = { luma: lumaOf(local), width: local.width, height: local.height };
      const whole = { x0: 0, y0: 0, x1: local.width, y1: local.height };
      const similarity = correlate(
        plane,
        refPlane,
        whole,
        crop.x0 + ox,
        crop.y0 + at.oy,
        1,
        localMask,
      );
      // Ties keep the plainer reading: no change of width, then the smaller move.
      if (!best || similarity > best.similarity + 1e-9) best = { similarity, local, ox, scale };
    }
  const found = best as { similarity: number; local: Picture; ox: number; scale: number };
  const inLocal = shifted(word, -crop.x0, -crop.y0);
  const left = unexplained(
    found.local,
    reference,
    inLocal,
    crop.x0 + found.ox,
    crop.y0 + at.oy,
    undefined,
    localMask,
  );
  return {
    contra: contradictions(
      found.local,
      reference,
      inLocal,
      crop.x0 + found.ox,
      crop.y0 + at.oy,
      undefined,
      localMask,
    ).largest,
    similarity: Math.round(found.similarity * 1000) / 1000,
    unexplained: left.count,
    group: groups(left.mask, left.area)[0]?.n ?? 0,
    scale: found.scale,
    ox: found.ox,
  };
}

/** The lines of two word lists, top first, as [left, right] of their ink. */
/** A band of ink this short (px) is a speck, a ring or a rule, not a line of text. (Lines
 * set tight can share one band, so a band is never judged against another's height.) */
const thinBand = 2;

/** Each line's horizontal span, top to bottom; lines are the bands words share. */
const linesOf = (words: readonly Rect[]) => {
  const lines = new Map<number, Rect>();
  for (const word of words) {
    const line = lines.get(word.y0);
    lines.set(
      word.y0,
      line ? { ...line, x0: Math.min(line.x0, word.x0), x1: Math.max(line.x1, word.x1) } : word,
    );
  }
  return [...lines.values()]
    .filter((line) => line.y1 - line.y0 > thinBand)
    .sort((a, b) => a.y0 - b.y0)
    .map((line): [number, number] => [line.x0, line.x1]);
};

/** Whether the reference breaks the words into lines differently: another number of lines, or
 * a line longer or shorter by about a word (a tenth of it, at least 8 px). */
function linesDiffer(ours: readonly Rect[], theirs: readonly Rect[]): boolean {
  const a = linesOf(ours);
  const b = linesOf(theirs);
  if (!a.length || !b.length) return false;
  if (a.length !== b.length) return true;
  return a.some((span, i) => {
    const other = b[i] as [number, number];
    const width = span[1] - span[0];
    return Math.abs(other[1] - other[0] - width) > Math.max(8, width * 0.1);
  });
}

/** A word this wide (px) or wider tells its scale to about 1%. */
const longWord = 16;

/** The middle of some numbers, if there are any. */
export const middleOf = (values: readonly number[], least = 1): number | undefined => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length >= least ? sorted[Math.floor(sorted.length / 2)] : undefined;
};

/** Of some placed words, the one nearest `word` (by the gap between them), if any. */
function nearestOnLine<T extends { readonly word: Rect }>(
  on: readonly T[],
  word: Rect,
): T | undefined {
  const gap = (other: Rect) => Math.max(other.x0 - word.x1, word.x0 - other.x1, 0);
  return [...on].sort((a, b) => gap(a.word) - gap(b.word))[0];
}

/** Words are found within this many px of where their layer was placed. */
const wordReach = 3;

/** A part a layer accounts for in the leftovers: its box in ours, where the reference has it. */
export type Part = {
  readonly box: Rect;
  /** Where the reference draws it. */
  readonly there: Rect;
};

const union = (a: Rect, b: Rect): Rect => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

/** A word narrower than this (px) is a mark, not a word to place alone. */
const minWord = 4;
