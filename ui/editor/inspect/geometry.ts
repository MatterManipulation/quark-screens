// Inspect's measurements: a layer's box and size, its
// distances to its parent's edges, or, with another layer picked, the gaps between the two.
// Boxes are in the screen's own pixels; the geometry is plain so it is tested without a page.
import type { Box } from "../HandMarks.js";

/** One red line with its length: horizontal (`y` fixed) or vertical (`x` fixed). */
export type Span = {
  readonly axis: "x" | "y";
  /** Where the line starts and ends along its axis. */
  readonly from: number;
  readonly to: number;
  /** Where it sits across its axis. */
  readonly at: number;
};

const right = (box: Box) => box.x + box.w;
const bottom = (box: Box) => box.y + box.h;
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  right(inner) <= right(outer) + 0.5 &&
  bottom(inner) <= bottom(outer) + 0.5;

/** Lines from a box to each edge of a box around it, at the box's middle; none of length 0. */
export function toEdges(box: Box, outer: Box): readonly Span[] {
  const midX = box.x + box.w / 2;
  const midY = box.y + box.h / 2;
  return [
    { axis: "x" as const, from: outer.x, to: box.x, at: midY },
    { axis: "x" as const, from: right(box), to: right(outer), at: midY },
    { axis: "y" as const, from: outer.y, to: box.y, at: midX },
    { axis: "y" as const, from: bottom(box), to: bottom(outer), at: midX },
  ].filter((span) => span.to - span.from >= 0.5);
}

/** The gaps between two boxes: to the edges when one holds the other, else across each gap. */
export function between(a: Box, b: Box): readonly Span[] {
  if (inside(a, b)) return toEdges(a, b);
  if (inside(b, a)) return toEdges(b, a);
  const spans: Span[] = [];
  // Where the two overlap on the other axis, else the first box's middle.
  const acrossY = (() => {
    const top = Math.max(a.y, b.y);
    const end = Math.min(bottom(a), bottom(b));
    return end > top ? (top + end) / 2 : a.y + a.h / 2;
  })();
  const acrossX = (() => {
    const left = Math.max(a.x, b.x);
    const end = Math.min(right(a), right(b));
    return end > left ? (left + end) / 2 : a.x + a.w / 2;
  })();
  if (b.x >= right(a)) spans.push({ axis: "x", from: right(a), to: b.x, at: acrossY });
  else if (a.x >= right(b)) spans.push({ axis: "x", from: right(b), to: a.x, at: acrossY });
  if (b.y >= bottom(a)) spans.push({ axis: "y", from: bottom(a), to: b.y, at: acrossX });
  else if (a.y >= bottom(b)) spans.push({ axis: "y", from: bottom(b), to: a.y, at: acrossX });
  return spans.filter((span) => span.to - span.from >= 0.5);
}

/** A length as a builder reads it: whole pixels, or one decimal when it isn't whole. */
export function px(length: number): string {
  const rounded = Math.round(length * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** A layer's box in its frame, and its parent layer's, measured on the page. */
export function boxesIn(
  frame: HTMLElement,
  layer: string,
): { readonly box: Box; readonly parent?: Box } | undefined {
  const art = frame.querySelector<HTMLElement>(".screens-art");
  const target = frame.querySelector<HTMLElement>(`[data-layer="${CSS.escape(layer)}"]`);
  if (!art || !target) return undefined;
  const a = art.getBoundingClientRect();
  const scale = a.width / (art.offsetWidth || 1) || 1;
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return {
      x: (r.x - a.x) / scale,
      y: (r.y - a.y) / scale,
      w: r.width / scale,
      h: r.height / scale,
    };
  };
  const up = target.parentElement?.closest("[data-layer]");
  return {
    box: boxOf(target),
    ...(up && art.contains(up) && { parent: boxOf(up) }),
  };
}
