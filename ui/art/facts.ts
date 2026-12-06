// One fact per visible leaf layer: where its crop of our picture sits in the reference, how
// alike it is there, its colours and its ink's size, and what is left unexplained. Pure.
import {
  type ColourFact,
  colourDifference,
  fillLimit,
  type InkWeight,
  inkBox,
  recoloured as isRecoloured,
  strokeCoverage,
} from "./colour.js";
import { measureAt, type Placed, shifted, wholePlace } from "./layer-measures.js";
import { type Mask, movedMask, seenIn, visibleMask } from "./mask.js";
import { otherRendering, type TextNorm, textNorm, weightOf } from "./picture-reads.js";
import { areaOf, clampRect, deltaE, grow, intersect, type Picture, type Rect } from "./pixels.js";
import { flatSpread, type Plane, place, spreadOf } from "./register.js";
import { contraLimit, groupLimit, sameLimit, statusOf, unlikeLimit } from "./status.js";
import { type Part, textMeasures } from "./text-facts.js";
import { assignUniquely } from "./twins.js";

export type LayerKind = "text" | "icon" | "picture" | "shape";

/** A drawn layer's box in design px, read off our drawing. */
export type Layer = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Holds other layers: its own fill and border are the leftovers' to explain. */
  readonly frame?: true;
  readonly kind?: LayerKind;
  /** Drawn see-through (opacity below 1): its pixels mix with what is behind it. */
  readonly faint?: true;
  /** Cut by a parent that clips, or by the screen's edge. */
  readonly clipped?: true;
  /** Paints nothing of its own (no fill, border, shadow, words or picture): it hides nothing. */
  readonly clear?: true;
};

export type Status =
  | "same"
  | "rewrapped"
  | "glyphs"
  | "moved"
  | "resized"
  | "recoloured"
  | "redrawn"
  | "missing"
  | "uncertain"
  | "ignored";

export type LayerFact = {
  readonly layer: string;
  readonly kind: LayerKind;
  readonly box: Rect;
  readonly status: Status;
  /** The reference's place minus ours, px (a tenth of a pixel). */
  readonly dx: number;
  readonly dy: number;
  readonly similarity: number;
  /** Colour difference (CIE76) of the layer's fill or ink, when it has one to judge. */
  readonly dE?: number;
  readonly colour?: { readonly ours: readonly number[]; readonly reference: readonly number[] };
  /** How much wider another engine laid this text's words out than ours (1: the same). */
  readonly scale?: number;
  /** The reference's ink minus ours, px (text and icons). */
  readonly dw?: number;
  readonly dh?: number;
  /** Pixels in the box, at the matched place, that neither side explains. */
  readonly unexplained: number;
  /** The largest connected group of them. */
  readonly group: number;
  /** The largest cluster of pixels where one side draws full ink and the other bare ground
   * all around: ink one has and the other hasn't (an erased part, another letter or icon). */
  readonly contra: number;
  /** The largest group of pixels jumping by half the ink's contrast (non-text layers). */
  readonly jump?: number;
  /** Which colour `dE` is: the layer's fill or its ink. */
  readonly part?: "fill" | "ink";
  /** Why it is uncertain or ignored. */
  readonly why?: string;
};

/** Settings every case is measured with; `tolerance` is the agent's to change. */
export type Rules = {
  /** px a layer may be off and still be in place. */
  readonly tolerance: number;
};

/** A colour difference (CIE76) at or above this is another colour (the fill's limit). */
export { fillLimit as colourLimit } from "./colour.js";

/** A layer smaller than this (px²) is tiny: too little to place by correlation alone. */
const tinyArea = 16;
/** A layer with less of its box than this showing (later layers paint over the rest) is
 * measured through those layers and the leftovers, not by itself. */
const visibleShare = 0.25;
/** Crops take this much of the layer's surroundings, so a solid shape's edges place it. */
const pad = 2;

const boxOf = (layer: Layer): Rect => ({
  x0: layer.x,
  y0: layer.y,
  x1: layer.x + layer.w,
  y1: layer.y + layer.h,
});

/** What one layer accounts for: its own pixels, at its place in ours and where it was found. */
export type Accounted = {
  readonly box: Rect;
  readonly mask?: Mask;
  readonly dx: number;
  readonly dy: number;
  /** What inside the box it accounts for, each part where it was found (a text's words):
   * when given, the rest of the box is left to the leftovers. */
  readonly parts?: readonly Part[];
};

export type Measured = {
  readonly facts: LayerFact[];
  readonly accounted: Accounted[];
  readonly text?: TextNorm;
};

/**
 * Every leaf layer's fact, in paint order (`layers` as the document draws them: a later layer
 * paints over an earlier one, so each is measured only where it shows). `ignore` areas and
 * `changing` layers are left out, as declared.
 */
export function layerFacts(
  ours: Picture,
  reference: Picture,
  planes: { readonly ours: Plane; readonly reference: Plane },
  layers: readonly Layer[],
  rules: Rules,
  declared: {
    readonly ignore?: readonly Rect[];
    readonly changing?: readonly string[];
    /** The reference was rescaled or stored lossily: its text is another rasterization. */
    readonly otherRenderer?: boolean;
  } = {},
): Measured {
  const ignored: LayerFact[] = [];
  const accounted: Accounted[] = [];
  const placed: Placed[] = [];
  const boxes = layers.map((layer) => clampRect(boxOf(layer), ours));
  layers.forEach((layer, index) => {
    const box = boxes[index] as Rect;
    if (layer.frame || areaOf(box) === 0) return;
    const kind = layer.kind ?? "shape";
    const skip = declared.changing?.includes(layer.id)
      ? "declared as changing every time"
      : undefined;
    if (skip) {
      ignored.push(blankFact(layer.id, kind, box, skip));
      accounted.push({ box, dx: 0, dy: 0 });
      return;
    }
    const crop = clampRect(grow(box, pad), ours);
    const over = boxes
      .slice(index + 1)
      .filter((other, at) => !layers[index + 1 + at]?.clear && areaOf(intersect(other, crop)) > 0);
    // Declared areas are left out of every measure of it, like layers painted over it; what
    // shows beside them is compared as any layer is.
    const ignore = declared.ignore ?? [];
    const mask = visibleMask(crop, [...over, ...ignore]);
    if (seenIn(mask, box) < areaOf(box) * visibleShare) {
      const declaredMost = seenIn(visibleMask(crop, over), box) >= areaOf(box) * visibleShare;
      ignored.push(
        blankFact(
          layer.id,
          kind,
          box,
          declaredMost
            ? "mostly inside a declared ignore area"
            : "mostly painted over by later layers",
        ),
      );
      return;
    }
    const at = place(planes.ours, planes.reference, crop, undefined, undefined, mask);
    placed.push({ layer, box, crop, mask, at });
  });
  const assigned = assignUniquely(placed, planes.ours, planes.reference);
  const raws = assigned.map((item) => measureLayer(ours, reference, planes, item));
  // Ink lightness is judged against how this picture draws each kind of ink overall.
  const weights = { text: weightOf(raws, "text"), icon: weightOf(raws, "icon") };
  const text = textNorm(raws);
  const otherwise = otherRendering(raws);
  const facts = raws.map((raw) =>
    finish(
      raw,
      raw.kind === "text" || raw.kind === "icon" ? weights[raw.kind] : {},
      rules,
      !!declared.otherRenderer || otherwise(raw),
    ),
  );
  return {
    ...(text && { text }),
    facts: [...facts, ...ignored],
    accounted: [
      ...assigned.map((item, index) => ({
        box: item.box,
        mask: item.mask,
        dx: facts[index]?.dx ?? 0,
        dy: facts[index]?.dy ?? 0,
        ...(raws[index]?.parts && { parts: raws[index]?.parts }),
      })),
      ...accounted,
    ],
  };
}

const blankFact = (layer: string, kind: LayerKind, box: Rect, why: string): LayerFact => ({
  layer,
  kind,
  box,
  status: "ignored",
  dx: 0,
  dy: 0,
  similarity: 0,
  unexplained: 0,
  group: 0,
  contra: 0,
  why,
});

/** Why a layer's place can't be trusted by itself, if it can't. */
function doubt(item: Placed): string | undefined {
  const { at, layer, box } = item;
  if (at.spread < flatSpread) return "flat: nothing in it to place";
  // Ambiguous only among good places: when nothing fits well, the layer is drawn differently.
  if (at.ambiguous && at.similarity >= unlikeLimit) return "ambiguous: it fits more than one place";
  if (areaOf(box) < tinyArea && at.similarity < sameLimit) return "tiny";
  if (layer.faint && at.similarity < sameLimit) return "see-through";
  if (layer.clipped && at.similarity < sameLimit) return "clipped";
  return undefined;
}

export type Raw = Omit<LayerFact, "status" | "dE" | "colour" | "part"> & {
  readonly parts?: readonly Part[];
  readonly measures?: ColourFact;
  readonly why?: string;
  readonly bare: boolean;
  readonly rewrapped?: boolean;
};

function measureLayer(
  ours: Picture,
  reference: Picture,
  planes: { readonly ours: Plane; readonly reference: Plane },
  item: Placed,
): Raw {
  const { layer, box, crop, mask, at } = item;
  const kind = layer.kind ?? "shape";
  const words = kind === "text" ? textMeasures(ours, reference, planes, item) : undefined;
  const why = words ? undefined : doubt(item);
  // An unsure place falls back to the layer's own: its pixels there settle it, or it stays open.
  const spot = why ? { ox: 0, oy: 0, dx: 0, dy: 0 } : (words ?? wholePlace(at));
  const m =
    words ??
    measureAt(
      ours,
      reference,
      planes.ours,
      planes.reference,
      crop,
      box,
      mask,
      spot,
      true,
      kind !== "icon",
      kind === "icon",
    );
  const ink =
    kind === "text" || kind === "icon"
      ? {
          ours: inkBox(ours, crop, mask),
          reference: inkBox(
            reference,
            shifted(crop, spot.ox, spot.oy),
            movedMask(mask, spot.ox, spot.oy),
          ),
        }
      : undefined;
  const span = (r: Rect | undefined, axis: "x" | "y") =>
    r ? (axis === "x" ? r.x1 - r.x0 : r.y1 - r.y0) : 0;
  const sized =
    ink?.ours && ink.reference ? { ours: ink.ours, reference: ink.reference } : undefined;
  // Nothing drawn where the layer should be: missing, not drawn differently.
  const spread = spreadOf(planes.reference, crop, mask);
  const bare = at.spread >= 4 * flatSpread && spread < flatSpread;
  return {
    layer: layer.id,
    kind,
    box,
    dx: spot.dx,
    dy: spot.dy,
    similarity: m.similarity,
    unexplained: m.unexplained,
    group: m.group,
    contra: m.contra,
    ...(m.jump !== undefined && { jump: m.jump }),
    ...(m.colour && { measures: m.colour }),
    ...(words?.rewrapped && { rewrapped: true }),
    ...(words && { parts: words.parts }),
    ...(words && { scale: words.scale }),
    ...(sized && {
      // Words drifting apart along a line, or the whole ink wider (one word, or a larger font).
      dw: widest(words?.drift ?? 0, span(sized.reference, "x") - span(sized.ours, "x")),
      dh: span(sized.reference, "y") - span(sized.ours, "y"),
      inkW: span(sized.ours, "x"),
      inkH: span(sized.ours, "y"),
    }),
    ...(why && { why }),
    bare,
  };
}

const widest = (a: number, b: number) => (Math.abs(a) >= Math.abs(b) ? a : b);

/** A layer's fact from its measures: its colour judged at the picture's ink weight, its
 * status by the fixed limits. */
function finish(
  raw: Raw,
  weight: InkWeight,
  rules: Rules,
  /** Something else says the reference was drawn by another renderer (text only). */
  otherRenderer = false,
): LayerFact {
  const {
    measures,
    why,
    bare,
    inkW,
    inkH,
    rewrapped,
    parts: _parts,
    ...rest
  } = raw as Raw & {
    inkW?: number;
    inkH?: number;
  };
  const colour =
    measures &&
    colourDifference(
      measures,
      weight,
      raw.kind === "icon" || raw.kind === "text" ? strokeCoverage : undefined,
    );
  const base = {
    ...rest,
    ...(colour && {
      dE: colour.dE,
      part: colour.part,
      colour: { ours: colour.ours, reference: colour.reference },
    }),
    ...(why && { why }),
  };
  if (bare) return { ...base, status: "missing" };
  if (rewrapped) return { ...base, status: "rewrapped" };
  if (why) {
    // Settled by pixels: nothing differing across 3 px at its own place, the same colour.
    if (raw.contra < contraLimit && raw.group < groupLimit && !(colour && isRecoloured(colour)))
      return { ...base, status: "same" };
    return { ...base, status: "uncertain" };
  }
  // What the layer stands on, read on both sides: when that changed, its edges blend with
  // another ground, and that is the ground's difference, not the layer's tone.
  const grounds = measures?.ink?.grounds;
  const groundChanged = !!grounds && deltaE(grounds.ours, grounds.reference) >= fillLimit;
  const status = statusOf({ ...base, inkW, inkH, groundChanged }, raw.kind, rules);
  // Letters shaped differently are another renderer's only when something else says so; else
  // a word may have changed ($8.99 for $6.99) and that can't be told from its pixels.
  if (status === "glyphs" && base.similarity < sameLimit && !otherRenderer)
    return {
      ...base,
      status: "uncertain",
      why: "its letters are shaped differently, and nothing else says another renderer drew the reference",
    };
  return { ...base, status };
}
