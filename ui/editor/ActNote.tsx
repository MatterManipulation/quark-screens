// What Undo or Redo just did, said briefly at the board's top right: the label is otherwise only in
// Undo's tooltip. A polite live region, there before anything is said; the words go after
// a few seconds.
import { useCallback, useEffect, useRef, useState } from "react";

/** How long a note stays. */
export const noteMs = 3000;
/** It starts to fade this long before it goes (the fade itself is Matter's quick motion). */
const leaveMs = 300;

export type Note = { readonly words: string; readonly at: number; readonly leaving?: true };

/** A label inside a line: its first letter lowered, names after it kept. */
export function lowerFirst(label: string): string {
  return `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

/** The Undo label of a Keep: "Keep Fixer agent's change". */
export function keepLabel(by: string): string {
  return `Keep ${by}'s change`;
}
const keepLabelShape = /^Keep (.+)'s change$/;

/** "Undid rename screen", from the label Undo's tooltip names. Undoing a Keep says where the
 * agent's change went, short enough for the note's one line. */
export function actWords(act: "undo" | "redo", label: string | undefined): string | undefined {
  if (!label) return undefined;
  if (act === "undo" && keepLabelShape.test(label))
    return "Undid the Keep; the change is in Versions";
  return `${act === "undo" ? "Undid" : "Redid"} ${lowerFirst(label)}`;
}

/** "Sol took back its change.", or "Sol took back option B · Bold." */
export function tookBackWords(took: { readonly by: string; readonly option?: string }): string {
  return took.option
    ? `${took.by} took back option ${took.option}.`
    : `${took.by} took back its change.`;
}

export function useActNote(): { readonly note?: Note; readonly say: (words: string) => void } {
  const [note, setNote] = useState<Note>();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const count = useRef(0);
  const stop = useCallback(() => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  }, []);
  const say = useCallback(
    (words: string) => {
      stop();
      count.current += 1;
      const at = count.current;
      setNote({ words, at });
      timers.current = [
        setTimeout(() => setNote({ words, at, leaving: true }), noteMs - leaveMs),
        setTimeout(() => setNote(undefined), noteMs),
      ];
    },
    [stop],
  );
  useEffect(() => stop, [stop]);
  return { note, say };
}

export function ActNote({ note }: { readonly note?: Note }) {
  return (
    <span className="screens-act-note" role="status">
      {note && (
        // Keyed by the act, so each note fades in afresh.
        <span
          key={note.at}
          className="screens-act-note-words"
          data-leaving={note.leaving ? "" : undefined}
        >
          {note.words}
        </span>
      )}
    </span>
  );
}
