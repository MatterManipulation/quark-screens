// The verdict follows from the facts: `matches` only when every certain layer is in place,
// alike and the same colour and nothing is left over; `in place` when only text is drawn by
// another rasterizer; `uncertain` when a layer's facts can't be had; otherwise `differs`,
// naming the worst layers first.
import { fillLimit, inkLimit, recoloured } from "./colour.js";
import type { LayerFact, Status } from "./facts.js";
import type { Leftover } from "./leftovers.js";
import { hexOf, type Rect } from "./pixels.js";

export type Verdict = "matches" | "in place" | "uncertain" | "differs";

/** What is wrong with the case as a whole, beyond its layers. */
export type Frame = {
  /** The page grounds differ. */
  readonly ground?: { readonly ours: readonly number[]; readonly reference: readonly number[] };
  /** The reference, at its factor, isn't the screen's size (px, reference minus ours). */
  readonly size?: { readonly dw: number; readonly dh: number };
  /** How the reference draws all its text against ours (another engine): a fact, judged as
   * rasterization, never a difference by itself. */
  readonly text?: { readonly dx: number; readonly dy: number; readonly scale: number };
  /** What is looked at reaches past the reference's edge: its size (px). */
  readonly beyond?: { readonly width: number; readonly height: number };
  /** What is looked at holds nothing that can be measured. */
  readonly empty?: true;
};

const off: ReadonlySet<Status> = new Set([
  "moved",
  "resized",
  "recoloured",
  "redrawn",
  "rewrapped",
  "missing",
]);

export const isOff = (fact: LayerFact) => off.has(fact.status);

/** A case seen through `view` (a layer's crop): its facts and leftovers there, and what can't
 * be had. A view past the reference's edge never matches, nor one with nothing to measure. */
export function viewed(
  judged: {
    readonly facts: readonly LayerFact[];
    readonly leftovers: readonly Leftover[];
    readonly frame: Frame;
  },
  view: Rect | undefined,
  /** The size compared (the reference at its factor, cut to ours). */
  reference: { readonly width: number; readonly height: number },
): { facts: LayerFact[]; leftovers: Leftover[]; frame: Frame; verdict: Verdict } {
  if (!view) {
    const facts = [...judged.facts];
    const leftovers = [...judged.leftovers];
    return {
      facts,
      leftovers,
      frame: judged.frame,
      verdict: verdictOf(facts, leftovers, judged.frame),
    };
  }
  const seen = (box: Rect) =>
    box.x1 > view.x0 && box.x0 < view.x1 && box.y1 > view.y0 && box.y0 < view.y1;
  const facts = judged.facts.filter((fact) => seen(fact.box));
  const leftovers = judged.leftovers.filter((item) => seen(item.box));
  const past = view.x1 > reference.width || view.y1 > reference.height;
  const frame: Frame = {
    ...(past && { beyond: { width: reference.width, height: reference.height } }),
    ...(!facts.some((fact) => fact.status !== "ignored") && !leftovers.length && { empty: true }),
  };
  return { facts, leftovers, frame, verdict: verdictOf(facts, leftovers, frame) };
}

export function verdictOf(
  facts: readonly LayerFact[],
  left: readonly Leftover[],
  frame: Frame,
): Verdict {
  if (frame.ground || frame.size || frame.beyond || left.length || facts.some(isOff))
    return "differs";
  if (frame.empty || facts.some((fact) => fact.status === "uncertain")) return "uncertain";
  if (facts.some((fact) => fact.status === "glyphs") || frame.text) return "in place";
  return "matches";
}

/** Worst first: what a layer is (missing, redrawn, resized, recoloured) before where it is,
 * since a layer drawn wrong moves its neighbours; then by how much, then top to bottom. */
const rank: Readonly<Record<Status, number>> = {
  missing: 0,
  redrawn: 1,
  rewrapped: 1,
  resized: 2,
  recoloured: 3,
  moved: 4,
  uncertain: 5,
  glyphs: 6,
  same: 7,
  ignored: 8,
};

const amount = (fact: LayerFact) => {
  switch (fact.status) {
    case "redrawn":
      return fact.group + (1 - fact.similarity) * 100;
    case "resized":
      return Math.max(Math.abs(fact.dw ?? 0), Math.abs(fact.dh ?? 0));
    case "recoloured":
      // How far past its limit; a tone seen only as unexplained pixels comes after those.
      return fact.dE !== undefined && recoloured(fact)
        ? fact.dE / (fact.part === "ink" ? inkLimit : fillLimit)
        : fact.group / 1000;
    case "moved":
      return Math.max(Math.abs(fact.dx), Math.abs(fact.dy));
    default:
      return 1 - fact.similarity;
  }
};

export function ordered(facts: readonly LayerFact[]): LayerFact[] {
  return [...facts].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      amount(b) - amount(a) ||
      a.box.y0 - b.box.y0 ||
      a.box.x0 - b.box.x0,
  );
}

const way = (n: number, more: string, less: string) =>
  Math.abs(n) < 0.05 ? undefined : `${Math.abs(n)} px ${n > 0 ? more : less}`;

const place = (box: Rect) => `x ${box.x0}–${box.x1}, y ${box.y0}–${box.y1}`;

/** "title · moved: reference 3 px lower · similarity 0.99" */
export function factWords(fact: LayerFact): string {
  const moved = [way(fact.dx, "right", "left"), way(fact.dy, "lower", "higher")].filter(Boolean);
  const sized = [
    way(fact.dw ?? 0, "wider", "narrower"),
    way(fact.dh ?? 0, "taller", "shorter"),
  ].filter(Boolean);
  const said: Record<Status, string | undefined> = {
    missing: "not found in the reference",
    rewrapped: "the reference breaks its lines differently",
    redrawn: "drawn differently",
    resized: sized.length
      ? `reference ${sized.join(", ")}`
      : fact.scale !== undefined && Math.abs(fact.scale - 1) >= 0.005
        ? `reference words ${Math.round(Math.abs(fact.scale - 1) * 100)}% ${fact.scale > 1 ? "wider" : "narrower"}`
        : undefined,
    recoloured:
      fact.colour && recoloured(fact)
        ? `colour ${hexOf(fact.colour.ours)}, reference ${hexOf(fact.colour.reference)}`
        : `same shape, ${fact.group} px of it another tone`,
    moved: moved.length ? `reference ${moved.join(", ")}` : undefined,
    uncertain: fact.why,
    glyphs: "same place, glyphs drawn differently",
    same: undefined,
    ignored: fact.why,
  };
  const extras = [
    fact.status !== "moved" && moved.length && fact.status !== "missing"
      ? `reference ${moved.join(", ")}`
      : undefined,
    fact.status !== "resized" && sized.length && fact.status !== "missing"
      ? `ink ${sized.join(", ")}`
      : undefined,
    fact.status !== "recoloured" && (fact.dE ?? 0) >= 2 ? `ΔE ${fact.dE}` : undefined,
  ].filter(Boolean);
  return [
    fact.layer,
    `${fact.status}${said[fact.status] ? `: ${said[fact.status]}` : ""}`,
    ...extras,
    `similarity ${fact.similarity}`,
    place(fact.box),
  ].join(" · ");
}

/** "x 20–370, y 120–121 · in card · only in the reference" */
export function leftoverWords(item: Leftover): string {
  const side =
    item.side === "reference"
      ? "only in the reference"
      : item.side === "ours"
        ? "only in Screens"
        : "drawn differently";
  return [place(item.box), item.within && `in ${item.within}`, side].filter(Boolean).join(" · ");
}

export function frameWords(frame: Frame): string[] {
  const text = frame.text;
  return [
    text &&
      `all its text is drawn ${[
        way(text.dx, "right", "left"),
        way(text.dy, "lower", "higher"),
        Math.abs(text.scale - 1) >= 0.005 &&
          `${Math.round(Math.abs(text.scale - 1) * 1000) / 10}% ${text.scale > 1 ? "wider" : "narrower"}`,
      ]
        .filter(Boolean)
        .join(", ")} than ours, every text layer alike (another engine's text)`,
    frame.beyond &&
      `the reference ends at x ${frame.beyond.width}, y ${frame.beyond.height}: part of what is looked at lies beyond it`,
    frame.empty && "nothing here can be measured: no layer or leftover of it lies in view",
    frame.ground &&
      `page ground differs: ours ${hexOf(frame.ground.ours)}, reference ${hexOf(frame.ground.reference)}`,
    frame.size &&
      `the reference is ${[
        way(frame.size.dw, "wider", "narrower"),
        way(frame.size.dh, "taller", "shorter"),
      ]
        .filter(Boolean)
        .join(", ")} than the screen at its factor`,
  ].filter((item): item is string => Boolean(item));
}
