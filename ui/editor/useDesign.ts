// The open file as the person edits it: a draft that changes at once, saved in
// order behind the scenes, with one chronological Undo that includes the agent's changes.
import { useCall, useLastingCall, useRead } from "@matter/sdk/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOps, type Op } from "../../src/model/edit.js";
import type { DesignFile } from "../../src/model/types.js";
import { Library, Notes, type OpenFile } from "../../src/service.js";
import { keepLabel } from "./ActNote.js";
import { choose, pushStep, rebase, type Snapshot, sameDesign, stepsOver } from "./rebase.js";

export type SaveState =
  | { readonly kind: "saved" }
  | { readonly kind: "saving" }
  | { readonly kind: "failed"; readonly message: string }
  /** Another save changed what the person is changing: saving waits for `resolve`. */
  | { readonly kind: "clash"; readonly names: readonly string[] };

type Draft = { readonly file: string; readonly doc: DesignFile; readonly rev: number };

export type Design = {
  readonly open: OpenFile | null | undefined;
  readonly doc: DesignFile | undefined;
  readonly rev: number;
  readonly save: SaveState;
  /** `join` names a run of typing whose edits are one Undo step. */
  readonly apply: (ops: readonly Op[], label: string, join?: string) => string | undefined;
  readonly replace: (doc: DesignFile, label: string) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly canUndo: string | undefined;
  readonly canRedo: string | undefined;
  readonly reload: () => void;
  /** After a clash: keep the person's version of what both changed, or take the other. */
  readonly resolve: (way: "mine" | "theirs") => void;
};

const saveDelay = 250;
const parsed = new Map<string, DesignFile>();
/** The window reads each revision's JSON once. */
export function parseDoc(text: string): DesignFile {
  let doc = parsed.get(text);
  if (!doc) {
    doc = JSON.parse(text) as DesignFile;
    if (parsed.size > 8) parsed.clear();
    parsed.set(text, doc);
  }
  return doc;
}

/** What Undo calls a change saved elsewhere: a Keep, restore or agent edit by name, else from elsewhere. */
export function incomingStep(open: OpenFile): { readonly label: string; readonly kept?: string } {
  const last = open.last?.rev === open.rev ? open.last : undefined;
  if (last?.kind === "keep")
    return { label: keepLabel(last.by), ...(last.proposal && { kept: last.proposal }) };
  if (last?.kind === "restore" && last.version !== undefined)
    return { label: `Restore Version ${last.version}` };
  if (last?.kind === "agent") return { label: `${last.by}'s edit` };
  return { label: "Change from elsewhere" };
}

export function useDesign(file: string | undefined): Design {
  const read = useRead(Library.file, file ? { file } : undefined);
  const open = read.kind === "ready" ? read.value : read.kind === "loading" ? read.last : undefined;
  const call = useLastingCall(Library.save);
  // Undo of a Keep reopens the notes it resolved; Redo resolves them again.
  const keptCall = useCall(Notes.kept);
  const keptNotes = useRef(keptCall.run);
  keptNotes.current = keptCall.run;
  const settleNotes = useCallback(
    (step: Snapshot, kept: boolean) => {
      if (step.kept && file) void keptNotes.current({ file, proposal: step.kept, kept });
    },
    [file],
  );
  const [draft, setDraftState] = useState<Draft | undefined>();
  // The draft as it is now, for edits a field bound earlier (an op applies to the latest doc).
  const current = useRef<Draft | undefined>(undefined);
  const setDraft = useCallback((next: Draft | undefined) => {
    current.current = next;
    setDraftState(next);
  }, []);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [past, setPast] = useState<readonly Snapshot[]>([]);
  const [future, setFuture] = useState<readonly Snapshot[]>([]);
  // What the draft builds on: the last accepted design this window saw or saved.
  const adopted = useRef<Draft | undefined>(undefined);
  // The newer file that clashed with the draft, held until the person chooses.
  const clash = useRef<{ readonly doc: DesignFile; readonly rev: number } | undefined>(undefined);
  const latest = useRef<DesignFile | undefined>(undefined);
  const dirty = useRef(false);
  const sending = useRef(false);
  // Bumped when a save settles, so changes that arrived meanwhile are judged by revision then.
  const [settled, setSettled] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(async () => {
    const base = adopted.current;
    const doc = latest.current;
    if (clash.current || sending.current || !dirty.current || !file || !doc || base?.file !== file)
      return;
    dirty.current = false;
    sending.current = true;
    setSave({ kind: "saving" });
    const answer = await call({ file, base: base.rev, doc: doc as never });
    sending.current = false;
    if (answer.outcome === "answered" && answer.ok) {
      adopted.current = { file, doc, rev: answer.value.rev };
      const shown = current.current;
      if (shown && shown.file === file) setDraft({ ...shown, rev: answer.value.rev });
      setSettled((n) => n + 1);
      if (dirty.current) void flush();
      else setSave({ kind: "saved" });
      return;
    }
    const problem = answer.problem as { code?: string; message?: string };
    if (problem.code === "SCREENS_FILE_CHANGED") {
      // Someone else saved first: the follow effect lays this draft over their change and
      // saves again, now or when their change arrives.
      dirty.current = true;
      setSettled((n) => n + 1);
      return;
    }
    setSave({ kind: "failed", message: problem.message ?? "Screens couldn't save that." });
  }, [call, file, setDraft]);

  const persist = useCallback(
    (doc: DesignFile) => {
      latest.current = doc;
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      if (clash.current) return;
      setSave({ kind: "saving" });
      timer.current = setTimeout(() => void flush(), saveDelay);
    },
    [flush],
  );

  // Follow the saved file: adopt changes from elsewhere (the agent, a Keep, another window).
  // Unsaved edits of the person's are laid over the newer file, never sent over it; where
  // both changed the same thing, saving waits for the person to choose.
  useEffect(() => {
    if (!open || !file || open.id !== file) return;
    const incoming = parseDoc(open.doc);
    const base = adopted.current;
    if (base?.file !== file) {
      adopted.current = { file, doc: incoming, rev: open.rev };
      latest.current = incoming;
      dirty.current = false;
      // A question about the file before goes with it.
      if (clash.current) setSave({ kind: "saved" });
      clash.current = undefined;
      setDraft({ file, doc: incoming, rev: open.rev });
      setPast([]);
      setFuture([]);
      return;
    }
    // A save in flight is judged when it settles: its own echo carries its answer's revision.
    if (sending.current || open.rev <= (clash.current?.rev ?? base.rev)) return;
    const mine = latest.current;
    if (dirty.current && mine) {
      // The draft stays built on `base` until it lands on the newer file.
      const rebased = rebase(base.doc, mine, incoming);
      if (rebased.kind === "clash") {
        clash.current = { doc: incoming, rev: open.rev };
        if (timer.current) clearTimeout(timer.current);
        setSave({ kind: "clash", names: rebased.names });
        return;
      }
      clash.current = undefined;
      adopted.current = { file, doc: incoming, rev: open.rev };
      const step = incomingStep(open);
      setPast((items) => [
        { doc: base.doc, ...step },
        ...stepsOver(base.doc, incoming, items).slice(-99),
      ]);
      setFuture((items) => stepsOver(base.doc, incoming, items));
      setDraft({ file, doc: rebased.doc, rev: open.rev });
      persist(rebased.doc);
      return;
    }
    adopted.current = { file, doc: incoming, rev: open.rev };
    latest.current = incoming;
    const shown = current.current;
    if (shown && shown.file === file && JSON.stringify(shown.doc) !== JSON.stringify(incoming)) {
      setPast((items) => [...items.slice(-99), { doc: shown.doc, ...incomingStep(open) }]);
      setFuture([]);
    }
    setDraft({ file, doc: incoming, rev: open.rev });
  }, [open, file, persist, settled, setDraft]);

  const resolve = useCallback(
    (way: "mine" | "theirs") => {
      const theirs = clash.current;
      const base = adopted.current;
      const mine = latest.current;
      if (!theirs || !base || !mine || !file || base.file !== file) return;
      clash.current = undefined;
      adopted.current = { file, doc: theirs.doc, rev: theirs.rev };
      setPast((items) => stepsOver(base.doc, theirs.doc, items));
      setFuture((items) => stepsOver(base.doc, theirs.doc, items));
      const doc = choose(base.doc, mine, theirs.doc, way);
      if (sameDesign(doc, theirs.doc)) {
        latest.current = theirs.doc;
        dirty.current = false;
        setDraft({ file, doc: theirs.doc, rev: theirs.rev });
        setSave({ kind: "saved" });
        return;
      }
      setDraft({ file, doc, rev: theirs.rev });
      persist(doc);
    },
    [file, persist, setDraft],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const commitDoc = useCallback(
    (doc: DesignFile, label: string, join?: string) => {
      const shown = current.current;
      if (!shown) return;
      setPast((items) =>
        pushStep(items, { doc: shown.doc, label, ...(join !== undefined && { join }) }, doc),
      );
      setFuture([]);
      setDraft({ ...shown, doc });
      persist(doc);
    },
    [persist, setDraft],
  );

  // Applies to the draft as it is when the edit lands, not as it was when a field opened.
  const apply = useCallback(
    (ops: readonly Op[], label: string, join?: string) => {
      const shown = current.current;
      if (!shown || shown.file !== file) return "Nothing is open.";
      const result = applyOps(shown.doc, ops);
      if (!result.ok) return result.problems[0]?.message ?? "That change doesn't fit.";
      commitDoc(result.file, label, join);
      return undefined;
    },
    [file, commitDoc],
  );

  const undo = useCallback(() => {
    const last = past.at(-1);
    const shown = current.current;
    if (!last || !shown) return;
    setPast(past.slice(0, -1));
    setFuture((items) => [
      ...items,
      { doc: shown.doc, label: last.label, ...(last.kept && { kept: last.kept }) },
    ]);
    setDraft({ ...shown, doc: last.doc });
    persist(last.doc);
    settleNotes(last, false);
  }, [past, persist, setDraft, settleNotes]);

  const redo = useCallback(() => {
    const next = future.at(-1);
    const shown = current.current;
    if (!next || !shown) return;
    setFuture(future.slice(0, -1));
    setPast((items) => [
      ...items,
      { doc: shown.doc, label: next.label, ...(next.kept && { kept: next.kept }) },
    ]);
    setDraft({ ...shown, doc: next.doc });
    persist(next.doc);
    settleNotes(next, true);
  }, [future, persist, setDraft, settleNotes]);

  const reload = useCallback(() => {
    if (!open || !file) return;
    const doc = parseDoc(open.doc);
    adopted.current = { file, doc, rev: open.rev };
    latest.current = doc;
    dirty.current = false;
    clash.current = undefined;
    setDraft({ file, doc, rev: open.rev });
    setSave({ kind: "saved" });
  }, [open, file, setDraft]);

  const doc = draft && draft.file === file ? draft.doc : undefined;
  return useMemo(
    () => ({
      open,
      doc,
      rev: draft?.rev ?? 1,
      save,
      apply,
      replace: commitDoc,
      undo,
      redo,
      canUndo: past.at(-1)?.label,
      canRedo: future.at(-1)?.label,
      reload,
      resolve,
    }),
    [open, doc, draft?.rev, save, apply, commitDoc, undo, redo, past, future, reload, resolve],
  );
}
