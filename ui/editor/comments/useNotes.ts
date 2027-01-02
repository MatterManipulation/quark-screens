// A file's notes as the window reads them, and the person's acts on them. A pin or a reply
// made on a phone goes when its computer is back, so neither is lost to a moment away.
import { problemOf } from "@matter/sdk";
import { useCall, useComputer, useLastingCall, useRead } from "@matter/sdk/window";
import type { ProblemNotice } from "@matter/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Note, NoteBox, NoteWhere } from "../../../src/model/comments.js";
import type { Step } from "../../../src/model/routes.js";
import { Notes, type NotesLive } from "../../../src/service.js";

/** What a pin says beyond the file: where it was made and on what. */
export type PinInput = {
  readonly words: string;
  readonly screen: string;
  readonly state?: string;
  readonly mode: string;
  readonly width?: number;
  readonly step?: readonly Step[];
  readonly version: number;
  readonly from: NoteWhere["from"];
  readonly layer?: string;
  readonly box: NoteBox;
};

export type NotesApi = {
  /** Whose notes these are: the file, on its computer. */
  readonly key: string;
  readonly notes: readonly Note[];
  readonly review: NotesLive["review"];
  readonly loaded: boolean;
  /** The note's number once pinned, or the words that say why it wasn't. */
  readonly pin: (input: PinInput) => Promise<{ n: number } | { problem: string }>;
  readonly reply: (note: number, words: string) => Promise<string | undefined>;
  readonly resolve: (note: number, resolved: boolean) => void;
  readonly remove: (note: number) => void;
  /** The last act's failure, for the place that shows notes. */
  readonly problem: Parameters<typeof ProblemNotice>[0]["problem"];
};

const parsed = new Map<string, readonly Note[]>();
function parseNotes(text: string): readonly Note[] {
  let notes = parsed.get(text);
  if (!notes) {
    notes = JSON.parse(text) as Note[];
    if (parsed.size > 8) parsed.clear();
    parsed.set(text, notes);
  }
  return notes;
}

const words = (problem: unknown) => problemOf(problem).message;

export function useNotes(file: string | undefined): NotesApi {
  const computer = useComputer()?.on ?? "";
  const key = file ? `${computer}\0${file}` : undefined;
  const read = useRead(Notes.file, file ? { file } : undefined);
  const [lastLive, setLastLive] = useState<{ readonly key: string; readonly value: NotesLive }>();
  const readyLive = read.kind === "ready" ? read.value : undefined;
  useEffect(() => {
    if (key && readyLive) setLastLive({ key, value: readyLive });
  }, [key, readyLive]);
  const live = readyLive ?? (lastLive && lastLive.key === key ? lastLive.value : undefined);
  const pinCall = useLastingCall(Notes.pin);
  const replyCall = useLastingCall(Notes.reply);
  const resolveCall = useCall(Notes.resolve);
  const removeCall = useCall(Notes.remove);
  const [actError, setActError] = useState<{
    readonly key: string;
    readonly problem: NotesApi["problem"];
  }>();

  const pin = useCallback(
    async (input: PinInput) => {
      if (!file) return { problem: "Open a file first." };
      const done = await pinCall({ file, ...input });
      if (done.outcome === "answered" && done.ok) return { n: done.value.n };
      return { problem: words(done.problem) };
    },
    [file, pinCall],
  );
  const reply = useCallback(
    async (note: number, text: string) => {
      if (!file) return "Open a file first.";
      const done = await replyCall({ file, note, words: text });
      return done.outcome === "answered" && done.ok ? undefined : words(done.problem);
    },
    [file, replyCall],
  );
  const { run: runResolve } = resolveCall;
  const { run: runRemove } = removeCall;

  return useMemo(
    () => ({
      key: key ?? "",
      notes: live ? parseNotes(live.notes) : [],
      review: live?.review ?? null,
      loaded: live !== undefined,
      pin,
      reply,
      resolve: (note: number, resolved: boolean) => {
        if (!file || !key) return;
        const forKey = key;
        setActError(undefined);
        void runResolve({ file, note, resolved }).then((done) => {
          if (!done.ok && done.problem) setActError({ key: forKey, problem: done.problem });
        });
      },
      remove: (note: number) => {
        if (!file || !key) return;
        const forKey = key;
        setActError(undefined);
        void runRemove({ file, note }).then((done) => {
          if (!done.ok && done.problem) setActError({ key: forKey, problem: done.problem });
        });
      },
      problem: actError && actError.key === key ? actError.problem : undefined,
    }),
    [live, pin, reply, file, key, runResolve, runRemove, actError],
  );
}
