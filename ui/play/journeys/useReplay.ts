// Playing a journey back in Try it, one step a beat: the step about to happen is pointed at,
// then taken in the model, and the player shows where it landed. A step that can't be taken
// stops it there, saying what was expected and what was seen.
import { useCallback, useEffect, useRef, useState } from "react";
import { beginJourney, takeStep } from "../../../src/model/journeys.js";
import type { PlayState } from "../../../src/model/play.js";
import type { DesignFile, Journey } from "../../../src/model/types.js";
import { personNamer } from "./words.js";

/** How long each step is shown before it is taken. */
export const STEP_MS = 750;
/** A wait plays in its own time, up to this, so the player's countdown tells the truth. */
const WAIT_MAX_MS = 3000;

export type Replay =
  | { readonly journey: string; readonly at: number; readonly status: "playing" }
  | { readonly journey: string; readonly at: number; readonly status: "passed" }
  | {
      readonly journey: string;
      /** The failing step, from 0; -1 when the journey can't begin. */
      readonly at: number;
      readonly status: "failed";
      readonly expected: string;
      readonly saw: string;
    };

export function useReplay(
  file: DesignFile,
  shown: PlayState | undefined,
  load: (state: PlayState) => void,
) {
  const [replay, setReplay] = useState<Replay>();
  // The state playback last showed: anything else on show means the person took over.
  const loaded = useRef<PlayState>(undefined);
  const journey = replay ? file.journeys?.find((item) => item.id === replay.journey) : undefined;

  const play = useCallback(
    (target: Journey) => {
      const first = beginJourney(file, target);
      if (!first) {
        setReplay({
          journey: target.id,
          at: -1,
          status: "failed",
          expected: "its first screen",
          saw: "that screen or state is gone",
        });
        return;
      }
      loaded.current = first;
      load(first);
      setReplay({ journey: target.id, at: 0, status: "playing" });
    },
    [file, load],
  );

  const stop = useCallback(() => setReplay(undefined), []);

  // The person pressed, typed or went back while it played: they lead now.
  useEffect(() => {
    if (replay?.status === "playing" && shown !== loaded.current) setReplay(undefined);
  }, [replay, shown]);

  // The journey was deleted, or a step it reached was removed, while it played.
  useEffect(() => {
    if (replay && !journey) setReplay(undefined);
  }, [replay, journey]);

  useEffect(() => {
    if (replay?.status !== "playing" || !journey || !loaded.current) return;
    const step = journey.steps[replay.at];
    if (!step) {
      setReplay({ ...replay, status: "passed" });
      return;
    }
    // A step that only looks is checked at once; a move waits a beat, pointed at first.
    const wait = "expect" in step ? 0 : "wait" in step ? Math.min(step.wait, WAIT_MAX_MS) : STEP_MS;
    const timer = setTimeout(() => {
      const from = loaded.current;
      if (!from) return;
      const done = takeStep(file, from, step, personNamer(file));
      if (!("state" in done)) {
        setReplay({ journey: journey.id, at: replay.at, status: "failed", ...done });
        return;
      }
      if (done.state !== from) {
        loaded.current = done.state;
        load(done.state);
      }
      setReplay({ journey: journey.id, at: replay.at + 1, status: "playing" });
    }, wait);
    return () => clearTimeout(timer);
  }, [replay, journey, file, load]);

  const step = replay && journey?.steps[replay.at];
  /** The layer the step on show presses (or failed to). */
  const pointing = step && "press" in step ? step.press : undefined;
  return { replay, journey, play, stop, pointing };
}
