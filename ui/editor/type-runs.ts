// Typing in place in a text layer with styled words: the fields a finished typing sets,
// what it merged when an edit crossed runs, and Ctrl+B on the chosen words. No React here.
import { retext, runsOf, runsWithin, styleRange } from "../../src/model/runs.js";
import type { Node, RunValue } from "../../src/model/types.js";

export type Typed = {
  readonly fields: Readonly<Record<string, unknown>>;
  /** The Undo step's words. */
  readonly label: string;
  /** What the edit merged, said once it is kept. */
  readonly note?: string;
};

/** Semibold, as Matter's own bold words in a paragraph are. */
const bold = 600;
const regular = 400;

const weightOf = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

/**
 * What typing in place sets: the new words (runs follow them as `set` keeps them), and with
 * `heavy`, those words made semibold, or back to regular when they all are already.
 */
export function typedFields(
  node: Node | undefined,
  text: string | undefined,
  heavy?: { readonly from: number; readonly to: number },
): Typed | undefined {
  const before = typeof node?.text === "string" ? node.text : "";
  const words = text ?? before;
  const stored = node && runsOf(node) ? (node.runs as readonly RunValue[]) : undefined;
  const kept = stored && words !== before ? retext(stored, before, words) : { runs: stored };
  const note = "merged" in kept ? kept.merged : undefined;
  if (!heavy || heavy.from === heavy.to) {
    if (text === undefined) return undefined;
    return { fields: { text: words }, label: "Change words", ...(note && { note }) };
  }
  const layer = weightOf(node?.weight) ?? regular;
  const within = runsWithin(kept.runs, words, heavy.from, heavy.to);
  const already = within.every((run) => (weightOf(run.weight) ?? layer) >= bold);
  // A run's own weight goes when the layer's is the one wanted.
  const want = already ? (layer >= bold ? regular : null) : layer >= bold ? null : bold;
  const runs = styleRange(kept.runs, words, heavy.from, heavy.to, { weight: want });
  return {
    fields: { text: words, runs: runs ?? null },
    label: already ? "Make the words regular" : "Make the words semibold",
    ...(note && { note }),
  };
}
