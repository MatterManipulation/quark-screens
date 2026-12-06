// A frame's `scroll`: true scrolls it; px or "end" also shows it scrolled that far along its
// axis (down a column, across a row; a screen's root always down), as a state of a long page
// does. Every viewer reads it here, so the board, Try it, pictures and export agree.
import type { Node } from "./types.js";

/** How far a frame is shown scrolled: px along its axis, or to the end. */
export type ScrollAt = number | "end";

/** The frame scrolls (true, an offset or "end"). */
export const scrolls = (value: unknown): boolean =>
  value === true || value === "end" || typeof value === "number";

/** Where the frame is shown scrolled to, when it is anywhere but the start. */
export function scrollAt(node: Pick<Node, "scroll">): ScrollAt | undefined {
  const value = node.scroll;
  if (value === "end") return "end";
  return typeof value === "number" && value > 0 ? value : undefined;
}

/** The axis a frame scrolls along: a screen's root always scrolls down. */
export const scrollAxis = (node: Pick<Node, "dir">, root: boolean): "x" | "y" =>
  !root && node.dir === "row" ? "x" : "y";

/** The offset a browser takes: an offset past the end stops at the end. */
export const scrollOffset = (at: ScrollAt, room: number): number =>
  Math.max(0, at === "end" ? room : Math.min(at, room));
