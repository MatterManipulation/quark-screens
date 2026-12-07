import { useWindowInSight } from "@matter/ui";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { extendPath, type Path, pathFrom } from "../../src/model/journey-record.js";
import {
  back,
  event,
  follow,
  type PlayNow,
  type PlayState,
  playNow,
  press,
  restart,
  startPlay,
  timerFired,
  typed,
} from "../../src/model/play.js";
import type { Step } from "../../src/model/routes.js";
import type { DesignFile, JourneyStep, Link } from "../../src/model/types.js";

export type Player = {
  readonly state: PlayState | undefined;
  readonly now: PlayNow | undefined;
  /** Which way the last move went, for the transition. */
  readonly direction: "forward" | "back";
  /** Whether a timer at this step is counting down now. */
  readonly counting: boolean;
  readonly press: (layer: string, label?: string) => void;
  readonly event: (name: string) => void;
  readonly follow: (link: Link) => void;
  /** Take the soonest timer at once (auto-play off). */
  readonly skipTimer: () => void;
  readonly back: () => void;
  readonly restart: () => void;
  readonly type: (layer: string, remember: string | undefined, value: string) => void;
  /** The moves made since playing (or recording) began, and where each landed. */
  readonly path: Path | undefined;
  /** Start the path over from the step on show. */
  readonly recordFrom: () => void;
  /** Show a step a journey's playback reached (its path starts there). */
  readonly load: (state: PlayState) => void;
};

type Held = {
  readonly state: PlayState | undefined;
  readonly direction: "forward" | "back";
  readonly path: Path | undefined;
};
type Change = (file: DesignFile, state: PlayState) => PlayState;
type Move = Exclude<JourneyStep, { readonly expect: unknown }>;
/** The move a change is, as a journey records it. */
type Named = (file: DesignFile, state: PlayState) => Move | undefined;

const moved = (
  held: Held,
  file: DesignFile,
  change: Change,
  named: Named | undefined,
  picked: number | undefined,
): Held => {
  const current = held.state;
  if (!current) return held;
  const next = change(file, current);
  if (next === current) return held;
  const action = named?.(file, current);
  const path = held.path ?? pathFrom(current.step);
  return {
    state: next,
    direction: next.history.length < current.history.length ? "back" : "forward",
    path: action ? extendPath(path, action, current, next, file, picked) : path,
  };
};

/** A followed link as a journey step. */
const linkMove = (link: Link): Move | undefined => {
  if (link.on === "event" && link.event) return { event: link.event };
  if (link.on === "after") return { wait: Math.max(0, link.after ?? 0) };
  return link.from.layer ? { press: link.from.layer } : undefined;
};
const timerMove: Named = (file, state) => {
  // Timers don't depend on what shows, so any width names the same one.
  const timer = playNow(file, state).timers[0];
  return timer && { wait: timer.ms };
};
const begun = (state: PlayState | undefined): Held => ({
  state,
  direction: "forward",
  path: state && pathFrom(state.step),
});

/**
 * The player's state over a live file: edits made while playing show at once. `picked` is
 * the width the person plays at: press links count as the layers show there.
 */
export function usePlayer(
  file: DesignFile,
  at: Step | undefined,
  autoPlay: boolean,
  picked?: number,
): Player {
  const [held, setHeld] = useState<Held>(() => begun(startPlay(file, at)));
  const { state, direction, path } = held;
  const inSight = useWindowInSight();

  // A file that had no screens when playing began starts once it has one.
  useEffect(() => {
    if (state) return;
    const first = startPlay(file, at);
    if (first) setHeld(begun(first));
  }, [state, file, at]);

  // Presses act on the file the person saw when they pressed.
  const move = useCallback(
    (change: Change, named?: Named) =>
      setHeld((current) => moved(current, file, change, named, picked)),
    [file, picked],
  );

  const now = useMemo(() => state && playNow(file, state, picked), [file, state, picked]);
  const soonest = now?.timers[0]?.ms;
  const visit = state?.visit;
  const counting = autoPlay && inSight && soonest !== undefined;

  // The timer reads the file as it is when it goes off; `timerFired` drops it when the
  // person has moved since it was armed.
  const fire = useEffectEvent((armed: number) =>
    move((f, s) => timerFired(f, s, armed, picked), timerMove),
  );
  // Paused while the window is out of sight: it starts over when seen again.
  useEffect(() => {
    if (!counting || soonest === undefined || visit === undefined) return;
    const timer = setTimeout(() => fire(visit), soonest);
    return () => clearTimeout(timer);
  }, [counting, soonest, visit]);

  return useMemo(
    () => ({
      state,
      now,
      direction,
      counting,
      press: (layer, label) =>
        move(
          (f, s) => press(f, s, layer, picked, label),
          () => ({ press: layer }),
        ),
      event: (name) =>
        move(
          (f, s) => event(f, s, name, picked),
          () => ({ event: name }),
        ),
      follow: (link) =>
        move(
          (f, s) => follow(f, s, link),
          () => linkMove(link),
        ),
      skipTimer: () => move((f, s) => timerFired(f, s, s.visit, picked), timerMove),
      back: () =>
        move(
          (_f, s) => back(s),
          () => ({ back: true }),
        ),
      // Restart begins the path again where playing began.
      restart: () =>
        setHeld((current) => {
          if (!current.state) return current;
          const next = restart(current.state);
          return { state: next, direction: "back", path: pathFrom(next.step) };
        }),
      type: (layer, remember, value) =>
        move(
          (_f, s) => typed(s, remember ?? layer, value),
          () => ({ type: value, into: remember ?? layer }),
        ),
      path,
      recordFrom: () =>
        setHeld((current) =>
          current.state ? { ...current, path: pathFrom(current.state.step) } : current,
        ),
      load: (next) => setHeld({ state: next, direction: "forward", path: pathFrom(next.step) }),
    }),
    [state, now, direction, counting, move, path, picked],
  );
}
