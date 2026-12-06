// What a field holds while the person types. The edit stays bound to the layer and state
// the person saw when they started: if the selection changes while the field is focused,
// leaving it (or the field going away) commits to the layer it was opened for. A field
// with a `pause` also keeps what was typed once the typing rests, so nothing waits on a blur.
import { useCallback, useEffect, useId, useRef, useState } from "react";

export type Draft = {
  readonly text: string;
  readonly setText: (text: string) => void;
  readonly onFocus: () => void;
  /** Commits what was typed (if it changed) to the target bound at focus. */
  readonly commit: () => void;
  /** Puts back what the field opened with (or its last commit by Enter), and keeps that. */
  readonly revert: () => void;
  readonly onBlur: () => void;
};

export type DraftOptions = {
  /** Keep what was typed this long after the last keystroke (ms). */
  readonly pause?: number;
};

/** How long words rest before a words field keeps them. */
export const typingPause = 400;

/**
 * `target` names what the field edits (screen, state, layers); a clean field follows it.
 * `commit` gets the words and the editing session they belong to (one per focus), so the
 * commits a pause makes can share one Undo step.
 */
export function useDraft(
  shown: string,
  target: string,
  commit: (text: string, session: string) => void,
  options: DraftOptions = {},
): Draft {
  const [text, setTextState] = useState(shown);
  const id = useId();
  const editing = useRef(false);
  /** The last value kept (opened with, paused, or committed). */
  const start = useRef(shown);
  /** What Escape goes back to: the value opened with, or the last commit by Enter. */
  const origin = useRef(shown);
  const bound = useRef(commit);
  const latest = useRef(text);
  const live = useRef(commit);
  live.current = commit;
  const seen = useRef(shown);
  seen.current = shown;
  const session = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pause = options.pause;

  const stopTimer = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  // Follow the value unless something typed is waiting; a clean field also rebinds,
  // so it edits whatever it now shows.
  useEffect(() => {
    if (editing.current && latest.current !== start.current) return;
    // A change from elsewhere is the new value to go back to; the echo of a pause's own
    // commit is not.
    if (!editing.current || shown !== start.current) origin.current = shown;
    setTextState(shown);
    latest.current = shown;
    start.current = shown;
    bound.current = live.current;
  }, [shown, target]);

  const keep = useCallback(
    (typed: string) => {
      start.current = typed;
      (editing.current ? bound.current : live.current)(typed, `${id}:${session.current}`);
    },
    [id],
  );

  /** Keeps what was typed, if it differs from what was last kept. */
  const flush = useCallback(() => {
    stopTimer();
    const typed = latest.current;
    if (typed === start.current) return;
    keep(typed);
  }, [keep, stopTimer]);

  const setText = useCallback(
    (next: string) => {
      latest.current = next;
      setTextState(next);
      if (pause === undefined) return;
      stopTimer();
      timer.current = setTimeout(flush, pause);
    },
    [pause, flush, stopTimer],
  );

  const onFocus = useCallback(() => {
    if (editing.current) return;
    editing.current = true;
    session.current += 1;
    bound.current = live.current;
    start.current = latest.current;
    origin.current = latest.current;
  }, []);

  const commitNow = useCallback(() => {
    flush();
    origin.current = start.current;
  }, [flush]);

  const revert = useCallback(() => {
    stopTimer();
    latest.current = origin.current;
    setTextState(origin.current);
    // A pause kept some of it already: put that back too.
    if (start.current !== origin.current) keep(origin.current);
  }, [keep, stopTimer]);

  // Leaving shows the value again (the commit's own, once it lands).
  const onBlur = useCallback(() => {
    flush();
    editing.current = false;
    latest.current = seen.current;
    start.current = seen.current;
    origin.current = seen.current;
    setTextState(seen.current);
  }, [flush]);

  // Gone while focused or while a pause waits (the selection moved and this field went
  // with it): keep the edit.
  useEffect(
    () => () => {
      if (editing.current || timer.current !== undefined) flush();
    },
    [flush],
  );

  return { text, setText, onFocus, commit: commitNow, revert, onBlur };
}
