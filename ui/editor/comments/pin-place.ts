// Where a note's pin goes: on the part a person presses (the nearest layer with a press
// link), and at that part's top-right corner, so the pin never covers its words.
import type { NoteBox } from "../../../src/model/comments.js";
import type { Link } from "../../../src/model/types.js";

/** Room a pin takes beside its corner, in the screen's pixels at real size. */
const PIN_ROOM = 28;

/** Layers of a screen (in a state) that a press leads on from. */
export function pressableLayers(
  links: readonly Link[] | undefined,
  screen: string,
  state: string | undefined,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const link of links ?? []) {
    const { from } = link;
    if (from.screen !== screen || !from.layer || (link.on ?? "press") !== "press") continue;
    if (from.state && from.state !== state) continue;
    ids.add(from.layer);
  }
  return ids;
}

/** The pressable layer a tap on `start` means: itself or its nearest ancestor that is
 * pressable (drawn pressable while playing, or linked on the board), else `start`. */
export function pressedLayer(
  start: Element,
  within: Element,
  linked: ReadonlySet<string>,
): Element {
  for (let at: Element | null = start; at && within.contains(at); at = at.parentElement) {
    const id = at.getAttribute("data-layer");
    if (at.hasAttribute("data-pressable") || (id && linked.has(id))) return at;
  }
  return start;
}

export type PinSpot = {
  readonly x: number;
  readonly y: number;
  /** Which way the pin leans from its corner: out to the right, or back in at the edge. */
  readonly lean: "out" | "in";
};

/** A pin's spot for a note's box: its top-right corner; at the screen's right edge the
 * pin leans back over the screen so it stays on it. */
export function pinSpot(box: NoteBox, screenWidth: number): PinSpot {
  const x = box.x + box.w;
  return { x, y: box.y, lean: x + PIN_ROOM > screenWidth ? "in" : "out" };
}
