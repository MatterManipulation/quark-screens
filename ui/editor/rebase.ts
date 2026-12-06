// How the person's unsaved draft and Undo steps follow a change saved elsewhere
// (another window, the agent, a Keep). Pure, so the editor's save logic can be tested.
import { mergeDocs } from "../../src/model/merge.js";
import type { DesignFile } from "../../src/model/types.js";

export type Snapshot = {
  readonly doc: DesignFile;
  readonly label: string;
  /** Steps of one run of typing share this, and stay one Undo step. */
  readonly join?: string;
  /** The proposal this step kept: undoing it reopens the notes the Keep resolved. */
  readonly kept?: string;
};

export type Rebase =
  | { readonly kind: "clean"; readonly doc: DesignFile }
  /** Both changed these screens, tokens or components differently: the person chooses. */
  | { readonly kind: "clash"; readonly names: readonly string[] };

/** The person's draft (built on `base`) laid over `theirs`, unless both changed the same thing. */
export function rebase(base: DesignFile, mine: DesignFile, theirs: DesignFile): Rebase {
  const merged = mergeDocs(base, mine, theirs);
  return merged.clashes.length > 0
    ? { kind: "clash", names: merged.clashes }
    : { kind: "clean", doc: merged.doc };
}

/** After a clash: mine wins where both changed, or theirs does; the rest of mine stays. */
export function choose(
  base: DesignFile,
  mine: DesignFile,
  theirs: DesignFile,
  way: "mine" | "theirs",
): DesignFile {
  return way === "mine" ? mergeDocs(base, mine, theirs).doc : mergeDocs(base, theirs, mine).doc;
}

/** Their change since `base`, laid over each Undo step, so Undo never takes it back out. */
export function stepsOver(
  base: DesignFile,
  theirs: DesignFile,
  steps: readonly Snapshot[],
): readonly Snapshot[] {
  return steps.map((step) => ({ ...step, doc: mergeDocs(base, theirs, step.doc).doc }));
}

/** Same design, whatever order or empty parts each was written with. */
export function sameDesign(a: DesignFile, b: DesignFile): boolean {
  const plain = (doc: DesignFile) => JSON.stringify(mergeDocs(doc, doc, doc).doc);
  return plain(a) === plain(b);
}

/** The Undo steps after an edit that made `next` from `step.doc`: a step that joins the last
 * one keeps it (and drops it once the run of typing ends where it began); else it is added. */
export function pushStep(
  past: readonly Snapshot[],
  step: Snapshot,
  next: DesignFile,
  most = 100,
): readonly Snapshot[] {
  const last = past.at(-1);
  if (step.join !== undefined && last?.join === step.join)
    return sameDesign(last.doc, next) ? past.slice(0, -1) : past;
  return [...past.slice(-(most - 1)), step];
}
