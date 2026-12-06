// The ways on from a step, as chips: a few in one row, the rest under "More ways", so a
// step with many outcomes never buries the design or moves it.
import type { Prompt } from "../../src/model/play.js";

/** How many ways show as chips: three where there is room, one on a phone. */
export const WAYS_WIDE = 3;
export const WAYS_NARROW = 1;
/** Below this room the player is a phone's. */
export const NARROW_PLAYER = 480;

export type Ways = {
  /** Outside events the step waits for, shown as chips. */
  readonly events: readonly Prompt[];
  /** Other ways on (a press with no layer to press), shown as chips. */
  readonly loose: readonly Prompt[];
  /** The rest, events first, under More ways. */
  readonly more: readonly Prompt[];
};

/** Split a step's prompts: at most `most` chips, events first, the rest under More. */
export function splitWays(prompts: readonly Prompt[], most: number): Ways {
  const events = prompts.filter((prompt) => prompt.link.on === "event");
  const loose = prompts.filter((prompt) => prompt.link.on !== "event");
  const ordered = [...events, ...loose];
  // "More ways" for a single extra is a menu for one: show it as a chip instead.
  const room = ordered.length === most + 1 ? ordered.length : Math.max(0, most);
  const shown = ordered.slice(0, room);
  return {
    events: shown.filter((prompt) => prompt.link.on === "event"),
    loose: shown.filter((prompt) => prompt.link.on !== "event"),
    more: ordered.slice(room),
  };
}
