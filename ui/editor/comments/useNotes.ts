// A file's notes as the window reads them, and the person's acts on them. A pin or a reply
// made on a phone goes when its computer is back, so neither is lost to a moment away.
import { problemOf } from "@matter/sdk";
import { useCall, useLastingCall, useRead } from "@matter/sdk/window";
import type { ProblemNotice } from "@matter/ui";
import { useCallback, useMemo } from "react";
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
  const read = useRead(Notes.file, file ? { file } : undefined);
  const live = read.kind === "ready" ? read.value : read.kind === "loading" ? read.last : undefined;
  const pinCall = useLastingCall(Notes.pin);
  const replyCall = useLastingCall(Notes.reply);
  const resolveCall = useCall(Notes.resolve);
  const removeCall = useCall(Notes.remove);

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
      notes: live ? parseNotes(live.notes) : [],
      review: live?.review ?? null,
      loaded: live !== undefined,
      pin,
      reply,
      resolve: (note: number, resolved: boolean) => {
        if (file) void runResolve({ file, note, resolved });
      },
      remove: (note: number) => {
        if (file) void runRemove({ file, note });
      },
      problem: resolveCall.problem ?? removeCall.problem,
    }),
    [live, pin, reply, file, runResolve, runRemove, resolveCall.problem, removeCall.problem],
  );
}
