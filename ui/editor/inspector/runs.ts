// Styled words in the inspector, without React: what a text layer's type fields read when
// its runs differ ("Mixed"), the set that gives the whole layer one value, and each run's
// words for its row in the list.
import type { FieldName } from "../../../src/model/fields.js";
import { type RunStyleKey, runsOf, withoutKey } from "../../../src/model/runs.js";
import type { Node, Run, RunValue } from "../../../src/model/types.js";
import { tokenPath } from "../../../src/model/validate.js";
import type { Target } from "./target.js";
import { MIXED, sameValue, tokenLabel, weightName } from "./values.js";

/** The run style that stands in for a layer field. */
export const runKeyOf: Partial<Record<FieldName, RunStyleKey>> = {
  weight: "weight",
  family: "family",
  size: "size",
  color: "fill",
  italic: "italic",
};

const single = (nodes: readonly Node[]) => (nodes.length === 1 ? nodes[0] : undefined);

/** One text layer's field as its words show it: MIXED when its runs differ in it. */
export function shownValue(nodes: readonly Node[], name: FieldName, own: unknown): unknown {
  const node = single(nodes);
  const key = runKeyOf[name];
  const runs = node && key ? runsOf(node) : undefined;
  if (!runs || !key) return own;
  const values = runs.map((run) => run[key] ?? own);
  return values.every((value) => sameValue(value, values[0])) ? values[0] : MIXED;
}

/** A set that gives the whole layer these values: each one's style taken from every run. */
export function wholeLayer(
  nodes: readonly Node[],
  fields: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const node = single(nodes);
  if (!node || !runsOf(node)) return fields;
  let runs: readonly RunValue[] | undefined = node.runs as readonly RunValue[];
  for (const name of Object.keys(fields)) {
    const key = runKeyOf[name as FieldName];
    if (key && runs) runs = withoutKey(runs, key);
  }
  return runs === node.runs ? fields : { ...fields, runs: runs ?? null };
}

/** The target as the type section reads and sets it, with the runs taken into account. */
export function runAware(t: Target): Target {
  if (t.nodes.length !== 1 || !t.nodes[0] || !runsOf(t.nodes[0])) return t;
  return {
    ...t,
    get: (name) => shownValue(t.nodes, name, t.get(name)),
    set: (fields, label, join) => t.set(wholeLayer(t.nodes, fields), label, join),
  };
}

/** One run's style in a few words: "Semibold · Mono · Chip". */
export function describeRun(run: Run): string {
  const name = (value: unknown) => {
    const path = tokenPath(value);
    return path ? tokenLabel(path) : String(value);
  };
  const parts = [
    run.weight !== undefined &&
      (typeof run.weight === "number" ? weightName(run.weight) : name(run.weight)),
    run.family !== undefined && name(run.family),
    run.size !== undefined && `${name(run.size)}${typeof run.size === "number" ? " px" : ""}`,
    run.italic === true && "Italic",
    run.fill !== undefined && name(run.fill),
    run.chip !== undefined && "Chip",
  ].filter((part): part is string => typeof part === "string");
  return parts.length ? parts.join(" · ") : "As the layer";
}

/** Runs with one changed: `patch` sets keys, null takes them away. */
export function changeRun(
  runs: readonly RunValue[],
  index: number,
  patch: Readonly<Partial<Record<RunStyleKey, unknown>>>,
): readonly RunValue[] {
  return runs.map((value, at) => {
    if (at !== index) return value;
    const run: Record<string, unknown> = typeof value === "string" ? { text: value } : { ...value };
    for (const [key, item] of Object.entries(patch)) {
      if (item === null || item === undefined) delete run[key];
      else run[key] = item;
    }
    return Object.keys(run).length === 1 ? (run.text as string) : (run as Run);
  });
}
