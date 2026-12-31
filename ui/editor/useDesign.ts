// The open file as the person edits it: a draft that changes at once, saved in
// order behind the scenes, with one chronological Undo that includes the agent's changes.
import { type LastingCall, useCall, useLastingCall, useRead } from "@matter/sdk/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOps, type Op } from "../../src/model/edit.js";
import { type Parts, patchOf, readParts } from "../../src/model/parts.js";
import type { DesignFile } from "../../src/model/types.js";
import { Library, Notes, type OpenFile } from "../../src/service.js";
import { keepLabel } from "./ActNote.js";
import { checkAhead } from "./check-ahead.js";
import { choose, pushStep, rebase, type Snapshot, sameDesign, stepsOver } from "./rebase.js";
import { useParts } from "./use-parts.js";

export type SaveState =
  | { readonly kind: "saved" }
  | { readonly kind: "saving" }
  | { readonly kind: "failed"; readonly message: string }
  /** Another save changed what the person is changing: saving waits for `resolve`. */
  | { readonly kind: "clash"; readonly names: readonly string[] };

type Draft = {
  readonly key: string;
  readonly file: string;
  readonly doc: DesignFile;
  readonly rev: number;
};

type SaveCall = LastingCall<
  { readonly file: string; readonly base: number; readonly patch: Parts },
  { readonly rev: number },
  unknown
>;

type QueueHooks = {
  readonly onSaved: (doc: DesignFile, rev: number, stillDirty: boolean) => void;
  readonly onChanged: () => void;
  readonly onState: (state: SaveState) => void;
  readonly onSettledEmpty: (key: string) => void;
};
const unheard: QueueHooks = {
  onSaved() {},
  onChanged() {},
  onState() {},
  onSettledEmpty() {},
};

/** One `(computer, file)` save queue, bound to its originating `useLastingCall`.
 * Retained across file/computer switches while an edit is pending, clashed, or failed,
 * so a rejected or clashed detached save is rebased or surfaced when the person returns. */
class SaveQueue {
  readonly key: string;
  readonly file: string;
  private readonly call: SaveCall;
  private hooks: QueueHooks;
  baseDoc: DesignFile;
  baseRev: number;
  latest: DesignFile;
  dirty = false;
  sending = false;
  clash:
    | { readonly doc: DesignFile; readonly rev: number; readonly names: readonly string[] }
    | undefined;
  lastError: string | undefined;
  detached = false;
  /** Designs sent from this base and not known to be stored: one may have been. */
  private sent: readonly DesignFile[] | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: {
    key: string;
    file: string;
    call: SaveCall;
    doc: DesignFile;
    rev: number;
    hooks: QueueHooks;
  }) {
    this.key = options.key;
    this.file = options.file;
    this.call = options.call;
    this.baseDoc = options.doc;
    this.baseRev = options.rev;
    this.latest = options.doc;
    this.hooks = options.hooks;
  }

  get hasUnsettledWork(): boolean {
    return this.dirty || this.sending || this.clash !== undefined || this.lastError !== undefined;
  }

  /** Goes on with the work of a queue kept on the page. That one may be an earlier version's,
   * whose saves this server refuses, so it sends nothing more: what it was still sending counts
   * as unsaved here, and its late answer reaches no one. */
  takeOver(kept: SaveQueue): SaveState {
    this.latest = kept.latest;
    this.dirty = kept.dirty || kept.sending;
    this.clash = kept.clash;
    this.lastError = kept.lastError;
    this.sent = [...(kept.sent ?? []), kept.latest];
    kept.hooks = unheard;
    kept.detach(false);
    if (this.clash) return { kind: "clash", names: this.clash.names };
    if (this.lastError) return { kind: "failed", message: this.lastError };
    if (!this.dirty) return { kind: "saved" };
    this.schedule(this.latest);
    return { kind: "saving" };
  }

  /** Whether `doc` is a save of this page's that was stored without its answer coming. */
  landed(doc: DesignFile): boolean {
    return this.sent?.some((sent) => sameDesign(sent, doc)) ?? false;
  }

  schedule(doc: DesignFile) {
    if (this.detached) return;
    this.latest = doc;
    this.dirty = true;
    this.lastError = undefined;
    if (this.timer) clearTimeout(this.timer);
    if (this.clash) return;
    this.hooks.onState({ kind: "saving" });
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, saveDelay);
  }

  pauseForClash(doc: DesignFile, rev: number, names: readonly string[]) {
    this.clash = { doc, rev, names };
    this.lastError = undefined;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  adopt(doc: DesignFile, rev: number, clearDirty: boolean) {
    this.baseDoc = doc;
    this.baseRev = rev;
    this.sent = undefined;
    this.clash = undefined;
    this.lastError = undefined;
    if (clearDirty) {
      this.latest = doc;
      this.dirty = false;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }
    }
  }

  async flush() {
    if (this.clash || this.sending || !this.dirty) return;
    this.dirty = false;
    this.sending = true;
    this.lastError = undefined;
    if (!this.detached) this.hooks.onState({ kind: "saving" });
    const doc = this.latest;
    const base = this.baseRev;
    this.sent = [...(this.sent ?? []), doc];
    const input = { file: this.file, base, patch: patchOf(this.baseDoc, doc) };
    let answer = await this.call(input);
    // It may have been lost with the connection: it goes once more, waiting until that is back.
    // Stored after all, or someone else's save since, and the server refuses it by its base.
    // A queue given up meanwhile (`detach`) has forgotten what it sent, and sends no more.
    if (answer.outcome === "unknown" && this.sent) answer = await this.call(input);
    this.sending = false;
    if (answer.outcome === "answered" && answer.ok) {
      this.baseDoc = doc;
      this.baseRev = answer.value.rev;
      this.sent = undefined;
      if (!this.detached) this.hooks.onSaved(doc, answer.value.rev, this.dirty);
      if (this.dirty && !this.clash) {
        void this.flush();
      } else if (this.detached && !this.hasUnsettledWork) {
        this.hooks.onSettledEmpty(this.key);
      }
      return;
    }
    const problem = answer.problem as { code?: string; message?: string };
    if (problem.code === "SCREENS_FILE_CHANGED") {
      // Someone else saved first: keep dirty so the follow effect rebases now (or on return).
      this.dirty = true;
      if (!this.detached) this.hooks.onChanged();
      return;
    }
    const message = problem.message ?? "Screens couldn't save that.";
    this.lastError = message;
    if (!this.detached) this.hooks.onState({ kind: "failed", message });
  }

  detach(flushPending: boolean): boolean {
    this.detached = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!flushPending) {
      this.dirty = false;
      this.sent = undefined;
      this.clash = undefined;
      this.lastError = undefined;
      return false;
    }
    if (this.dirty && !this.clash && !this.sending) {
      void this.flush();
    }
    return this.hasUnsettledWork;
  }
}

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
/** Unsettled save queues kept on `globalThis` for the lifetime of the Matter page, shared
 * across per-computer bundles so closing and reopening Screens on any computer recovers
 * any conflicted or failed draft instead of losing it. */
const RETAINED_KEY = Symbol.for("matter.screens.retainedQueues");
function retainedQueues(): Map<string, SaveQueue> {
  const host = globalThis as Record<PropertyKey, unknown>;
  let map = host[RETAINED_KEY] as Map<string, SaveQueue> | undefined;
  if (!map) {
    map = new Map<string, SaveQueue>();
    host[RETAINED_KEY] = map;
  }
  return map;
}
/** A design that came whole as JSON text, read once. */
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
export function incomingStep(open: Pick<OpenFile, "rev" | "last">): {
  readonly label: string;
  readonly kept?: string;
} {
  const last = open.last?.rev === open.rev ? open.last : undefined;
  if (last?.kind === "keep")
    return { label: keepLabel(last.by), ...(last.proposal && { kept: last.proposal }) };
  if (last?.kind === "restore" && last.version !== undefined)
    return { label: `Restore Version ${last.version}` };
  if (last?.kind === "agent") return { label: `${last.by}'s edit` };
  return { label: "Change from elsewhere" };
}

export function useDesign(file: string | undefined, computer?: string): Design {
  const key = file ? `${computer ?? ""}\0${file}` : undefined;
  const read = useRead(Library.file, file ? { file } : undefined);
  const [lastOpen, setLastOpen] = useState<{
    readonly key: string;
    readonly value: OpenFile | null;
  }>();
  const hasReady = read.kind === "ready";
  const readyValue = hasReady ? read.value : undefined;
  useEffect(() => {
    if (!key || !hasReady || readyValue === undefined) return;
    if (readyValue === null || readyValue.id === file) setLastOpen({ key, value: readyValue });
  }, [key, file, hasReady, readyValue]);
  const open: OpenFile | null | undefined =
    hasReady && readyValue !== undefined && (readyValue === null || readyValue.id === file)
      ? readyValue
      : lastOpen && lastOpen.key === key
        ? lastOpen.value
        : undefined;
  const incoming = useParts(readyValue?.doc);

  const call = useLastingCall(Library.save) as unknown as SaveCall;
  // Undo of a Keep reopens the notes it resolved; Redo resolves them again.
  const keptCall = useCall(Notes.kept);
  const keptNotes = useRef<{ readonly key: string | undefined; readonly run: typeof keptCall.run }>(
    {
      key,
      run: keptCall.run,
    },
  );
  keptNotes.current = { key, run: keptCall.run };
  const settleNotes = useCallback(
    (step: Snapshot, kept: boolean) => {
      if (step.kept && file && key && keptNotes.current.key === key) {
        void keptNotes.current.run({ file, proposal: step.kept, kept });
      }
    },
    [file, key],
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
  // Active save queue for the current `(computer, file)`. Unsettled queues from other files,
  // other computers, or prior window opens live in `retainedQueues` for the page's lifetime.
  const queue = useRef<SaveQueue | undefined>(undefined);
  // Bumped when a save settles, so changes that arrived meanwhile are judged by revision then.
  const [settled, setSettled] = useState(0);

  const hooksFor = useCallback(
    (forKey: string): QueueHooks => ({
      onSaved: (_savedDoc, savedRev, stillDirty) => {
        const shown = current.current;
        if (shown && shown.key === forKey) setDraft({ ...shown, rev: savedRev });
        setSettled((n) => n + 1);
        if (!stillDirty) setSave({ kind: "saved" });
      },
      onChanged: () => setSettled((n) => n + 1),
      onState: setSave,
      onSettledEmpty: (settledKey) => {
        const map = retainedQueues();
        if (map.get(settledKey)?.detached) map.delete(settledKey);
      },
    }),
    [setDraft],
  );

  const makeQueue = useCallback(
    (forKey: string, forFile: string, doc: DesignFile, rev: number) =>
      new SaveQueue({
        key: forKey,
        file: forFile,
        call,
        doc,
        rev,
        hooks: hooksFor(forKey),
      }),
    [call, hooksFor],
  );

  /** The unsettled queue kept for `forKey`, if any, gone on with in one of this version's. */
  const pickUp = useCallback(
    (forKey: string) => {
      const map = retainedQueues();
      const kept = map.get(forKey);
      if (!kept) return undefined;
      map.delete(forKey);
      const next = makeQueue(forKey, kept.file, kept.baseDoc, kept.baseRev);
      queue.current = next;
      setSave(next.takeOver(kept));
      setDraft({ key: forKey, file: next.file, doc: next.latest, rev: next.baseRev });
      return next;
    },
    [makeQueue, setDraft],
  );

  // On file/computer switch: detach and flush the previous queue, keeping it in `retainedQueues()`
  // until settled; pick up any retained unsettled queue for the new `(computer, file)`.
  useEffect(() => {
    const map = retainedQueues();
    const prev = queue.current;
    if (prev && prev.key !== key) {
      if (prev.detach(true)) map.set(prev.key, prev);
      else map.delete(prev.key);
      queue.current = undefined;
    }
    setPast([]);
    setFuture([]);
    if (!key || !pickUp(key)) setSave({ kind: "saved" });
  }, [key, pickUp]);

  // On window unmount: detach and flush the active queue, retaining it if still unsettled so
  // reopening Screens can recover a conflicted or failed draft.
  useEffect(
    () => () => {
      const active = queue.current;
      queue.current = undefined;
      if (active) {
        const map = retainedQueues();
        if (active.detach(true)) map.set(active.key, active);
        else map.delete(active.key);
      }
    },
    [],
  );

  // Follow the saved file: adopt changes from elsewhere (the agent, a Keep, another window),
  // rebase any retained unsettled draft on return, or clear the open draft on authoritative `null`.
  useEffect(() => {
    if (!hasReady || !file || !key) return;
    const map = retainedQueues();
    if (readyValue === null) {
      if (queue.current?.key === key) {
        queue.current.detach(false);
        queue.current = undefined;
      }
      map.delete(key);
      setDraft(undefined);
      setPast([]);
      setFuture([]);
      setSave({ kind: "saved" });
      return;
    }
    if (!readyValue || !incoming || readyValue.id !== file) return;
    let active = queue.current;
    if (!active || active.key !== key) {
      if (active) {
        if (active.detach(true)) map.set(active.key, active);
        else map.delete(active.key);
      }
      active = pickUp(key);
      if (!active) {
        queue.current = makeQueue(key, file, incoming, readyValue.rev);
        setSave({ kind: "saved" });
        setDraft({ key, file, doc: incoming, rev: readyValue.rev });
        setPast([]);
        setFuture([]);
        return;
      }
    }
    // A save in flight is judged when it settles: its own echo carries its answer's revision.
    const floor = active.clash ? active.clash.rev : active.baseRev;
    if (active.sending || readyValue.rev <= floor) return;
    if (active.landed(incoming)) {
      // The draft goes on from it: no change from elsewhere, so no clash and no Undo step.
      const doc = active.latest;
      const settledNow = sameDesign(doc, incoming);
      active.adopt(incoming, readyValue.rev, settledNow);
      setDraft({ key, file, doc, rev: readyValue.rev });
      if (settledNow) setSave({ kind: "saved" });
      else active.schedule(doc);
      return;
    }
    if (active.dirty || active.clash) {
      // The draft stays built on `base` until it lands on the newer file.
      const rebased = rebase(active.baseDoc, active.latest, incoming);
      if (rebased.kind === "clash") {
        active.pauseForClash(incoming, readyValue.rev, rebased.names);
        setSave({ kind: "clash", names: rebased.names });
        return;
      }
      const prevBase = active.baseDoc;
      active.adopt(incoming, readyValue.rev, false);
      const step = incomingStep(readyValue);
      setPast((items) => [
        { doc: prevBase, ...step },
        ...stepsOver(prevBase, incoming, items).slice(-99),
      ]);
      setFuture((items) => stepsOver(prevBase, incoming, items));
      setDraft({ key, file, doc: rebased.doc, rev: readyValue.rev });
      active.schedule(rebased.doc);
      return;
    }
    if (active.lastError) return;
    active.adopt(incoming, readyValue.rev, true);
    const shown = current.current;
    if (shown && shown.key === key && Object.keys(patchOf(shown.doc, incoming)).length) {
      setPast((items) => [...items.slice(-99), { doc: shown.doc, ...incomingStep(readyValue) }]);
      setFuture([]);
    }
    setDraft({ key, file, doc: incoming, rev: readyValue.rev });
  }, [hasReady, readyValue, incoming, file, key, makeQueue, pickUp, settled, setDraft]);

  const resolve = useCallback(
    (way: "mine" | "theirs") => {
      const active = queue.current;
      const theirs = active?.clash;
      if (!theirs || !active || !file || !key || active.key !== key) return;
      const baseDoc = active.baseDoc;
      const mine = active.latest;
      setPast((items) => stepsOver(baseDoc, theirs.doc, items));
      setFuture((items) => stepsOver(baseDoc, theirs.doc, items));
      const doc = choose(baseDoc, mine, theirs.doc, way);
      if (sameDesign(doc, theirs.doc)) {
        active.adopt(theirs.doc, theirs.rev, true);
        setDraft({ key, file, doc: theirs.doc, rev: theirs.rev });
        setSave({ kind: "saved" });
        return;
      }
      active.adopt(theirs.doc, theirs.rev, false);
      setDraft({ key, file, doc, rev: theirs.rev });
      active.schedule(doc);
    },
    [file, key, setDraft],
  );

  const commitDoc = useCallback(
    (doc: DesignFile, label: string, join?: string) => {
      const shown = current.current;
      const active = queue.current;
      if (!shown || !active || !key || shown.key !== key || active.key !== key) return;
      setPast((items) =>
        pushStep(items, { doc: shown.doc, label, ...(join !== undefined && { join }) }, doc),
      );
      setFuture([]);
      setDraft({ ...shown, doc });
      active.schedule(doc);
    },
    [key, setDraft],
  );

  // Applies to the draft as it is when the edit lands, not as it was when a field opened.
  const apply = useCallback(
    (ops: readonly Op[], label: string, join?: string) => {
      const shown = current.current;
      if (!shown || !key || shown.key !== key) return "Nothing is open.";
      const result = applyOps(shown.doc, ops);
      if (!result.ok) return result.problems[0]?.message ?? "That change doesn't fit.";
      commitDoc(result.file, label, join);
      return undefined;
    },
    [key, commitDoc],
  );

  const undo = useCallback(() => {
    const last = past.at(-1);
    const shown = current.current;
    const active = queue.current;
    if (!last || !shown || !active || !key || shown.key !== key || active.key !== key) return;
    setPast(past.slice(0, -1));
    setFuture((items) => [
      ...items,
      { doc: shown.doc, label: last.label, ...(last.kept && { kept: last.kept }) },
    ]);
    setDraft({ ...shown, doc: last.doc });
    active.schedule(last.doc);
    settleNotes(last, false);
  }, [past, key, setDraft, settleNotes]);

  const redo = useCallback(() => {
    const next = future.at(-1);
    const shown = current.current;
    const active = queue.current;
    if (!next || !shown || !active || !key || shown.key !== key || active.key !== key) return;
    setFuture(future.slice(0, -1));
    setPast((items) => [
      ...items,
      { doc: shown.doc, label: next.label, ...(next.kept && { kept: next.kept }) },
    ]);
    setDraft({ ...shown, doc: next.doc });
    active.schedule(next.doc);
    settleNotes(next, true);
  }, [future, key, setDraft, settleNotes]);

  const reload = useCallback(() => {
    if (!open || !file || !key) return;
    const doc = readParts(open.doc);
    queue.current?.detach(false);
    queue.current = makeQueue(key, file, doc, open.rev);
    retainedQueues().delete(key);
    setDraft({ key, file, doc, rev: open.rev });
    setSave({ kind: "saved" });
  }, [open, file, key, makeQueue, setDraft]);

  const matches = Boolean(draft && key && draft.key === key);
  const opened = matches ? key : undefined;
  useEffect(() => {
    if (opened && current.current)
      return checkAhead(current.current.doc, (doc) => current.current?.doc === doc);
  }, [opened]);
  const doc = matches ? draft?.doc : undefined;
  return useMemo(
    () => ({
      open,
      doc,
      rev: matches && draft ? draft.rev : 1,
      save: matches ? save : { kind: "saved" },
      apply,
      replace: commitDoc,
      undo,
      redo,
      canUndo: matches ? past.at(-1)?.label : undefined,
      canRedo: matches ? future.at(-1)?.label : undefined,
      reload,
      resolve,
    }),
    [open, doc, matches, draft, save, apply, commitDoc, undo, redo, past, future, reload, resolve],
  );
}
