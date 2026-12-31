// A frame shown scrolled (`scroll: 120` or "end") is scrolled for real once drawn, so Try it
// goes on from there, and a picture's copy keeps it (capture moves the content by it).
import { type RefObject, useLayoutEffect, useRef } from "react";
import { type ScrollAt, scrollAt, scrollAxis, scrollOffset } from "../../src/model/scroll.js";
import type { Node } from "../../src/model/types.js";

/** The attributes a drawn frame carries for its scroll, if it is shown scrolled. */
export function scrollAttrs(
  node: Node,
  root: boolean,
): { "data-scroll"?: string; "data-scroll-axis"?: "x" } {
  const at = scrollAt(node);
  if (at === undefined) return {};
  return {
    "data-scroll": String(at),
    ...(scrollAxis(node, root) === "x" && { "data-scroll-axis": "x" as const }),
  };
}

const readAt = (value: string | undefined): ScrollAt | undefined => {
  if (value === "end") return "end";
  const px = Number(value);
  return value !== undefined && Number.isFinite(px) ? px : undefined;
};

/** What each frame was last scrolled for: the ask, the room it had then, and the offset set. */
const applied = new WeakMap<
  HTMLElement,
  { readonly ask: string; readonly room: number; readonly set: number }
>();

/** The frames inside `holder` (itself included) that are shown scrolled. */
function scrolledIn(holder: HTMLElement): HTMLElement[] {
  const inside = [...holder.querySelectorAll<HTMLElement>("[data-scroll]")];
  return holder.hasAttribute("data-scroll") ? [holder, ...inside] : inside;
}

/**
 * Scroll each frame that asks for it. A new ask always scrolls; new room (fonts arriving, an
 * edit above) follows only while the frame is still where it was put, so a person who
 * scrolled in Try it, or a field kept above the keyboard, isn't pulled back.
 * Frames that stopped asking (a state left) go back to their start.
 */
export function applyScrolls(holder: HTMLElement, owned?: Set<HTMLElement>): void {
  const frames = scrolledIn(holder);
  if (owned)
    for (const element of owned)
      if (!frames.includes(element)) {
        owned.delete(element);
        applied.delete(element);
        if (element.isConnected) {
          element.scrollLeft = 0;
          element.scrollTop = 0;
        }
      }
  for (const element of frames) {
    const across = element.getAttribute("data-scroll-axis") === "x";
    const ask = element.getAttribute("data-scroll") ?? undefined;
    const at = readAt(ask);
    if (at === undefined || ask === undefined) continue;
    owned?.add(element);
    const room = across
      ? element.scrollWidth - element.clientWidth
      : element.scrollHeight - element.clientHeight;
    const now = across ? element.scrollLeft : element.scrollTop;
    const last = applied.get(element);
    if (last?.ask === ask && (last.room === room || Math.abs(now - last.set) > 1)) continue;
    const offset = scrollOffset(at, room);
    applied.set(element, { ask, room, set: offset });
    if (across) element.scrollLeft = offset;
    else element.scrollTop = offset;
  }
}

/** Keep the frames inside `holder` scrolled as they ask, as they are drawn and resized. A
 * picture's are left alone: capture places them once, when fonts and pictures are in. */
export function useScrolls(holder: RefObject<HTMLElement | null>, capture: boolean): void {
  const owned = useRef(new Set<HTMLElement>());
  useLayoutEffect(() => {
    const root = holder.current;
    if (!root || capture) return;
    applyScrolls(root, owned.current);
    const frames = scrolledIn(root);
    if (!frames.length || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => applyScrolls(root, owned.current));
    for (const frame of frames) {
      observer.observe(frame);
      for (const child of frame.children) observer.observe(child);
    }
    return () => observer.disconnect();
  });
}

/** Scroll the root so the focused field sits above the keyboard, as a phone does. */
export function focusInView(root: HTMLElement, focus: string): void {
  const field = root.querySelector<HTMLElement>(`[data-layer="${CSS.escape(focus)}"]`);
  if (!field) return;
  const scale = root.getBoundingClientRect().height / (root.offsetHeight || 1) || 1;
  const box = root.getBoundingClientRect();
  const own = field.getBoundingClientRect();
  const below = (own.bottom - box.bottom) / scale + 16;
  const above = (box.top - own.top) / scale + 16;
  if (below > 0) root.scrollTop += below;
  else if (above > 0) root.scrollTop -= above;
}

/** Place a picture's scrolled frames, then its focused field, on what is fully drawn. */
export function placeForPicture(surface: HTMLElement): void {
  applyScrolls(surface);
  for (const root of surface.querySelectorAll<HTMLElement>("[data-focus]"))
    focusInView(root, root.dataset.focus ?? "");
}
