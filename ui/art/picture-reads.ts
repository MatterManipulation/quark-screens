// What a picture says as a whole, beside each layer's own facts: how it draws all its text,
// whether another renderer drew it, and how heavily it draws each kind of ink. Pure.
import { type ColourFact, type InkWeight, inkWeight } from "./colour.js";
import type { LayerKind, Raw } from "./facts.js";
import { groupLimit, sameLimit, unlikeLimit } from "./status.js";
import { middleOf } from "./text-facts.js";

/** How this picture draws all its text against ours: a place and a width every text layer
 * shares (another engine's baseline and advances), each layer judged against it. */
export type TextNorm = { readonly dx: number; readonly dy: number; readonly scale: number };

/** The middle place and width of the text layers that could be read, when three or more. */
export function textNorm(raws: readonly Raw[]): TextNorm | undefined {
  const read = raws.filter(
    (raw) =>
      raw.kind === "text" &&
      !raw.why &&
      !raw.bare &&
      !raw.rewrapped &&
      raw.similarity >= unlikeLimit,
  );
  const dx = middleOf(
    read.map((raw) => raw.dx),
    3,
  );
  const dy = middleOf(
    read.map((raw) => raw.dy),
    3,
  );
  const scale = middleOf(
    read.map((raw) => raw.scale ?? 1),
    3,
  );
  return dx === undefined || dy === undefined || scale === undefined
    ? undefined
    : { dx, dy, scale };
}

/** A place this far from a whole pixel (px) is between pixels; this many layers found between
 * pixels say the reference was drawn at another subpixel phase (text snaps to the grid, so a
 * picture drawn half a pixel over shows it in its icons and shapes). */
const offGridShare = 0.25;
const offGridLayers = 3;

/** Whether, beside a text layer itself, the picture says another renderer drew the reference:
 * another text layer's letters drawn differently too, or layers found off the pixel grid. */
export function otherRendering(raws: readonly Raw[]): (raw: Raw) => boolean {
  const read = raws.filter((raw) => !raw.why && !raw.bare && raw.similarity >= unlikeLimit);
  const lettersDiffer = (raw: Raw) =>
    raw.kind === "text" && (raw.group >= groupLimit || raw.similarity < sameLimit);
  const differing = read.filter(lettersDiffer).length;
  const offGrid = (n: number) => Math.abs(n - Math.round(n)) >= offGridShare;
  const between = read.filter((raw) => offGrid(raw.dx) || offGrid(raw.dy)).length;
  return (raw) =>
    between >= offGridLayers || differing - (read.includes(raw) && lettersDiffer(raw) ? 1 : 0) >= 1;
}

/** The median ink weight of one kind of layer across the picture, when three or more say. */
export function weightOf(raws: readonly Raw[], kind: LayerKind): InkWeight {
  const all = raws
    .filter((raw) => raw.kind === kind && raw.measures?.ink)
    .map((raw) => inkWeight(raw.measures?.ink as NonNullable<ColourFact["ink"]>));
  const middle = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length >= 3 ? sorted[Math.floor(sorted.length / 2)] : undefined;
  };
  const l = middle(all.flatMap((w) => (w.l === undefined ? [] : [w.l])));
  const c = middle(all.flatMap((w) => (w.c === undefined ? [] : [w.c])));
  return { ...(l !== undefined && { l }), ...(c !== undefined && { c }) };
}
