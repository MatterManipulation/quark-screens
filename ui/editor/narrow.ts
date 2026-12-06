// How the editor folds at narrow widths: the sidebar's width that leaves the board at least
// half the window, the screens a phone steps through one at a time, and when the dock folds.
import { type RefObject, useLayoutEffect, useState } from "react";
import type { DesignFile, Screen } from "../../src/model/types.js";

/** The kit's least widths (SidebarLayout): a sidebar reads at 140, an end panel at 320. */
const SIDEBAR_LEAST = 140;
const SIDEBAR_MOST = 180;
const END_PANEL_LEAST = 320;

/** The sidebar's width so the board keeps at least half of `room`: 180 where there is room,
 * down to the kit's least (140) at half a screen, with the end panel at its least beside. */
export function sidebarWidthFor(room: number, endPanel: boolean): number {
  if (!Number.isFinite(room) || room <= 0) return SIDEBAR_MOST;
  const left = Math.floor(room / 2) - (endPanel ? END_PANEL_LEAST : 0);
  return Math.max(SIDEBAR_LEAST, Math.min(SIDEBAR_MOST, left));
}

/** The end panel's width given to the layout: its least, so the board has the rest. */
export const endPanelWidth = END_PANEL_LEAST;

/** Below this stage width the dock's adds fold under one Add menu (a 960 px window's board
 * is about 470 px; the full dock is about 520 px). */
export const NARROW_STAGE = 640;

/** Every screen of the file in reading order: page by page, then as each page lists them. */
export function screensInOrder(doc: DesignFile): readonly Screen[] {
  return doc.pages.flatMap((page) => page.screens);
}

/** The screen before (-1) or after (1) `id` in reading order; none at either end. */
export function stepScreen(
  doc: DesignFile,
  id: string | undefined,
  by: -1 | 1,
): Screen | undefined {
  const all = screensInOrder(doc);
  const at = all.findIndex((screen) => screen.id === id);
  if (at < 0) return by === 1 ? all[0] : undefined;
  return all[at + by];
}

/** An element's laid-out width, kept current as it resizes (Infinity until measured). */
export function useWidth(ref: RefObject<HTMLElement | null>, key?: unknown): number {
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.round(element.getBoundingClientRect().width));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [ref, key]);
  return width;
}
