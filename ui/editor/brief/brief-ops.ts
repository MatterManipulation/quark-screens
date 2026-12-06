// The Brief section's edits as `brief` ops: one op per change, so each is one undo step.
// A line emptied by hand goes; a new line typed at the end joins the list.
import type { BriefOp } from "../../../src/model/brief.js";
import { cleanLine } from "../../../src/model/brief.js";
import type { Brief, Decision } from "../../../src/model/types.js";

export type BriefChange = { readonly ops: readonly BriefOp[]; readonly label: string };

const empty: Brief = { goals: [], decisions: [] };

/** A goal changed in place (index), added (index = length) or emptied away. */
export function goalChange(
  brief: Brief | undefined,
  index: number,
  text: string,
): BriefChange | undefined {
  const goals = (brief ?? empty).goals;
  const line = cleanLine(text);
  if (index >= goals.length && !line) return undefined;
  if (goals[index] === line) return undefined;
  const next = line
    ? index >= goals.length
      ? [...goals, line]
      : goals.map((goal, at) => (at === index ? line : goal))
    : goals.filter((_, at) => at !== index);
  const label = !line ? "Remove goal" : index >= goals.length ? "Add goal" : "Edit goal";
  return { ops: [{ op: "brief", goals: next }], label };
}

export function toneChange(brief: Brief | undefined, text: string): BriefChange | undefined {
  const line = cleanLine(text);
  if ((brief?.tone ?? "") === line) return undefined;
  return { ops: [{ op: "brief", tone: line || null }], label: "Edit tone" };
}

/** A decision changed (it becomes the person's), added at the end, or emptied away. */
export function decisionChange(
  brief: Brief | undefined,
  index: number,
  text: string,
  now: number,
): BriefChange | undefined {
  const decisions = (brief ?? empty).decisions;
  const line = cleanLine(text);
  if (index >= decisions.length) {
    if (!line) return undefined;
    return { ops: [{ op: "brief", decision: line }], label: "Add decision" };
  }
  if (decisions[index]?.text === line) return undefined;
  const next: readonly Decision[] = line
    ? decisions.map((item, at) => (at === index ? { text: line, by: "person", at: now } : item))
    : decisions.filter((_, at) => at !== index);
  return {
    ops: [{ op: "brief", decisions: next }],
    label: line ? "Edit decision" : "Remove decision",
  };
}
