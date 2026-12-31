// Which screen the board shows: the one under the middle of the view, else the nearest.
import { screenById } from "../../src/model/edit.js";
import type { DesignFile, Screen } from "../../src/model/types.js";
import { boardWidth } from "../../src/model/widths.js";

export type View = { readonly x: number; readonly y: number; readonly zoom: number };

/** The screen at the view's middle (`w` × `h` px of board), or the one nearest it. */
export function screenInView(
  screens: readonly Screen[],
  camera: View,
  w: number,
  h: number,
): string | undefined {
  const cx = (w / 2 - camera.x) / camera.zoom;
  const cy = (h / 2 - camera.y) / camera.zoom;
  let best: { id: string; far: number } | undefined;
  for (const screen of screens) {
    const right = screen.x + boardWidth(screen);
    const bottom = screen.y + (screen.h === "hug" ? 900 : screen.h);
    const dx = Math.max(screen.x - cx, 0, cx - right);
    const dy = Math.max(screen.y - cy, 0, cy - bottom);
    const far = Math.hypot(dx, dy);
    if (!best || far < best.far) best = { id: screen.id, far };
  }
  return best?.id;
}

/** The states picked on the board, without those their screen no longer has: undoing Add state
 * shows Default again, and redoing it the state. A screen not in the file yet keeps its pick. */
export function statesThere(
  doc: DesignFile | undefined,
  picked: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  if (!doc) return picked;
  const kept = Object.entries(picked).filter(([id, state]) => {
    const screen = screenById(doc, id);
    return !screen || screen.states?.some((item) => item.id === state);
  });
  return kept.length === Object.keys(picked).length ? picked : Object.fromEntries(kept);
}

/** A screen's size on the board, as a key that changes with its device, width or height. */
const sizeOf = (screen: Screen) => `${boardWidth(screen)}×${screen.h}`;

/** The screen whose size changed between two looks at a page (a new device or page size),
 * so the board can fit it again; a screen added or removed is not a resize. */
export function resizedScreen(
  before: readonly Screen[],
  after: readonly Screen[],
): string | undefined {
  const was = new Map(before.map((screen) => [screen.id, sizeOf(screen)]));
  return after.find((screen) => {
    const size = was.get(screen.id);
    return size !== undefined && size !== sizeOf(screen);
  })?.id;
}

/** What the board keeps fitted as its room changes size: the page, or the screen the person
 * picked (at the zoom it was fitted at, at most). A person's own pan or zoom ends it. */
export type FitHold =
  | { readonly kind: "page" }
  | { readonly kind: "screen"; readonly id: string; readonly most: number };

export type Area = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** Room above each screen for its caption. */
export const captionGap = 30;

/** Every screen of a page with their captions; a phone's size when there are none. */
export function pageArea(screens: readonly Screen[]): Area {
  if (!screens.length) return { x: 0, y: 0, w: 390, h: 844 };
  const x0 = Math.min(...screens.map((s) => s.x));
  const y0 = Math.min(...screens.map((s) => s.y)) - captionGap;
  const x1 = Math.max(...screens.map((s) => s.x + boardWidth(s)));
  const y1 = Math.max(...screens.map((s) => s.y + (s.h === "hug" ? 900 : s.h)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** One screen with its caption. */
export function screenArea(screen: Screen): Area {
  const h = screen.h === "hug" ? 900 : screen.h;
  return { x: screen.x, y: screen.y - captionGap, w: screen.w, h: h + captionGap };
}

/** Whether any of a page's screens, extra widths too, shows in the view (`w` × `h` px of board). */
export const anyInView = (screens: readonly Screen[], { x, y, zoom }: View, w: number, h: number) =>
  screens.some((screen) => {
    const area = pageArea([screen]);
    const [left, top] = [x + area.x * zoom, y + area.y * zoom];
    return left < w && top < h && left + area.w * zoom > 0 && top + area.h * zoom > 0;
  });

/** Where the board fits again as its room resizes, and how far it may zoom in; none when
 * nothing is held or the held screen has left the page. */
export function refitArea(
  hold: FitHold | undefined,
  screens: readonly Screen[],
): { readonly area: Area; readonly most: number } | undefined {
  if (!hold) return undefined;
  if (hold.kind === "page") return { area: pageArea(screens), most: 1 };
  const screen = screens.find((item) => item.id === hold.id);
  return screen ? { area: screenArea(screen), most: hold.most } : undefined;
}
