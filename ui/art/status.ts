// What a placed layer's measures say about it: the worst of redrawn, resized, recoloured,
// moved and glyphs, by fixed limits. Pure.
import { recoloured as isRecoloured } from "./colour.js";
import type { LayerFact, LayerKind, Rules, Status } from "./facts.js";

/** At or above this similarity a layer is the same picture. */
export const sameLimit = 0.97;
/** Unexplained pixels in a connected group this large are drawn differently (a 2 × 2 mark). */
export const groupLimit = 4;
/** At or above this similarity a layer is the same shape: correlation ignores its tone. */
const toneLike = 0.99;
/** Unexplained pixels in one group this large, on the same shape, are its tone changed. Another
 * engine, scale, offset or JPEG leaves a same-shaped layer at most 16 here. */
const toneGroup = 24;

/** A text's ink may differ by this share of its width and still be the same words laid out by
 * another engine (hinting, rounded advances: 1–1.5% here); a 1 px larger font is 4–8%. */
export const textSlack = 0.025;
/** Where a blurred or rescaled ink edge is read, to within a pixel. */
const inkEdge = 1;

/** Contradicting pixels in one cluster this large are a part drawn differently (an erased
 * 2 × 2, a letter's stroke); rasterizers, scales and JPEG never leave such a cluster. */
export const contraLimit = 3;

/** Below this similarity a layer is drawn differently, whatever its edges say. Another
 * engine, scale or JPEG keeps a layer's words and strokes alike above it. */
export const unlikeLimit = 0.8;

/** Pixels, in one group, of an icon, shape or picture that jump by half its ink's contrast at
 * the place found below a pixel: a stroke added or taken away (a slash, a lid, a dot). Another
 * engine, scale, half a pixel or JPEG leaves at most 1. */
export const jumpLimit = 2;

/** The worst thing a placed layer's measures say, by the rules above. */
export function statusOf(
  fact: Pick<
    LayerFact,
    "dx" | "dy" | "similarity" | "dE" | "part" | "dw" | "dh" | "group" | "contra" | "scale" | "jump"
  > & {
    readonly inkW?: number;
    readonly inkH?: number;
    /** The ground it stands on is another colour in the reference. */
    readonly groundChanged?: boolean;
  },
  kind: LayerKind,
  rules: Rules,
): Status {
  if (fact.contra >= contraLimit || fact.similarity < unlikeLimit) return "redrawn";
  if (kind !== "text" && (fact.jump ?? 0) >= jumpLimit) return "redrawn";
  // An ink edge read at half strength sits within a pixel, either way, under any blur or scale.
  const edges = kind === "text" || kind === "icon" ? inkEdge : 0;
  // Text's width is its words' scale (its ink box can't tell a percent on a short word), when
  // its ink box agrees: wider the same way, by at least half as much (a scale that only fits
  // glyphs drawn differently leaves the ink as wide as ours).
  const scaled = (fact.scale ?? 1) - 1;
  const inkAgrees =
    Math.sign(fact.dw ?? 0) === Math.sign(scaled) &&
    Math.abs(fact.dw ?? 0) >= (Math.abs(scaled) * (fact.inkW ?? 0)) / 2;
  const wider =
    kind === "text" && fact.scale !== undefined
      ? Math.abs(scaled) > textSlack && inkAgrees
      : Math.abs(fact.dw ?? 0) > rules.tolerance + edges;
  const slackH = kind === "text" ? (fact.inkH ?? 0) * textSlack * 4 : 0;
  if (wider || Math.abs(fact.dh ?? 0) > Math.max(rules.tolerance, slackH) + edges) return "resized";
  if (isRecoloured(fact)) return "recoloured";
  // Correlation doesn't see tone: the same shape with a patch of its ink another tone is
  // another colour, however its peak reads (a stroke drawn lighter, a label greyed).
  if (!fact.groundChanged && fact.similarity >= toneLike && fact.group >= toneGroup)
    return "recoloured";
  if (Math.abs(fact.dx) > rules.tolerance || Math.abs(fact.dy) > rules.tolerance) return "moved";
  // Glyphs are text's alone: an icon or shape with no stroke jumping is drawn alike.
  if (kind !== "text") return "same";
  return fact.group < groupLimit && fact.similarity >= sameLimit ? "same" : "glyphs";
}
