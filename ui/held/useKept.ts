// After Keep in the card: "Kept" with Undo for a while. Undo is the person's save of the
// design as it was just before, on top of the revision Keep made, so a later change by
// anyone is never thrown away (the save then refuses, and Undo goes).
import { useCall } from "@matter/sdk/window";
import { useCallback, useEffect, useState } from "react";
import { type Parts, patchOf, readParts } from "../../src/model/parts.js";
import { Library, type OpenFile } from "../../src/service.js";
import { canUndoKeep } from "./choices.js";

/** How long Undo stays offered after Keep. */
const UNDO_MS = 30_000;

export type Kept = {
  /** The design as it was just before Keep. */
  readonly before: Parts;
  /** The revision Keep made. */
  readonly rev: number;
  /** Who proposed the change that was kept. */
  readonly by: string;
};

type Problem = { readonly message?: string };

export function useKept(open: OpenFile | undefined) {
  const [kept, setKept] = useState<Kept>();
  const [problem, setProblem] = useState<string>();
  const save = useCall(Library.save);

  useEffect(() => {
    if (!kept) return;
    const timer = setTimeout(() => {
      setKept(undefined);
      setProblem(undefined);
    }, UNDO_MS);
    return () => clearTimeout(timer);
  }, [kept]);

  const remember = useCallback((next: Kept) => {
    setProblem(undefined);
    setKept(next);
  }, []);

  const undo = useCallback(async () => {
    if (!kept || !open) return;
    const result = await save.run({
      file: open.id,
      base: kept.rev,
      patch: patchOf(readParts(open.doc), readParts(kept.before)),
      note: `Undid ${kept.by}'s change`,
    });
    if (result.ok) {
      setKept(undefined);
      setProblem(undefined);
      return;
    }
    const failed = (result as { problem?: Problem }).problem;
    setProblem(failed?.message ?? "Screens couldn't undo that.");
  }, [open, kept, save]);

  return {
    /** Offered only while the file is still at the revision Keep made. */
    kept: canUndoKeep(kept, open?.rev) ? kept : undefined,
    remember,
    undo,
    busy: save.busy,
    problem,
  };
}
