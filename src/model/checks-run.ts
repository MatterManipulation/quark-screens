// Running the person's checks: each over every state of its scope, every mode, and every
// sample of the data sets the screen repeats over. A promise that needs the laid-out screen
// (a hugging size) is unknown here, not passed.

import { layerContrast, shownBelow } from "./contrast.js";
import { screenSets, shownTree } from "./data.js";
import { screenById } from "./edit.js";
import { modesOf } from "./findings.js";
import { withLibraries } from "./library-view.js";
import { linksAt, type Step, stepKey, walkRoutes } from "./routes.js";
import { findNode, pathTo } from "./states.js";
import { makeResolver } from "./tokens.js";
import type { Check, DesignFile, Node, Screen } from "./types.js";

export type CheckResult = {
  readonly id: string;
  readonly says: string;
  readonly result: "passed" | "failed" | "unknown";
  /** Why it failed or couldn't be told, with the cases: "hidden in typed, typed · plants none". */
  readonly why?: readonly string[];
  readonly cases: number;
};

/** Most cases one check runs; the rest are named as not run. */
const maxCases = 2000;

type Case = { readonly state?: string; readonly sample?: string };
type Verdict = { readonly fail?: string; readonly unknown?: string };

const caseName = (item: Case, mode?: string) =>
  [item.state ?? "default", item.sample, mode].filter(Boolean).join(" · ");

/** The visible layer at `id`: none when it or a layer around it is hidden. */
function shown(tree: Node, id: string): Node | undefined {
  const path = pathTo(tree, id);
  return path && !path.some((node) => node.hidden === true) ? path.at(-1) : undefined;
}

const wordsOf = (node: Node) =>
  String(node.text ?? (node.type === "field" ? (node.value ?? node.placeholder ?? "") : ""));

function layerVerdicts(
  file: DesignFile,
  screen: Screen,
  check: Check,
  item: Case,
  tree: Node,
): Verdict[] {
  const { layer, visible, text, pressable, minW, minH } = check.expect;
  if (!layer) return [];
  const node = shown(tree, layer);
  const exists = findNode(tree, layer) !== undefined;
  const out: Verdict[] = [];
  const missing = exists ? "hidden" : "not on the screen";
  if (visible === true && !node) out.push({ fail: missing });
  if (visible === false && node) out.push({ fail: "shows" });
  if (text !== undefined) {
    if (!node) out.push({ fail: missing });
    else if (wordsOf(node) !== text) out.push({ fail: `reads "${wordsOf(node).slice(0, 60)}"` });
  }
  if (pressable !== undefined) {
    const step: Step = { screen: screen.id, ...(item.state && { state: item.state }) };
    const around = new Set((pathTo(tree, layer) ?? []).map((part) => part.id));
    const leads =
      node !== undefined &&
      linksAt(file, step, { tree }).some(
        (link) =>
          (link.on ?? "press") === "press" &&
          link.from.layer !== undefined &&
          around.has(link.from.layer),
      );
    if (pressable && !leads) out.push({ fail: node ? "no press link" : missing });
    if (!pressable && leads) out.push({ fail: "pressable" });
  }
  const resolve = makeResolver(file.tokens, screen.mode ?? file.tokens.modes[0] ?? "light");
  for (const [want, size, least] of [
    [minW, node?.w, node?.minW],
    [minH, node?.h, node?.minH],
  ] as const) {
    if (want === undefined) continue;
    if (!node) {
      out.push({ fail: missing });
      continue;
    }
    const set = [resolve.value(size), resolve.value(least)].filter(
      (px): px is number => typeof px === "number",
    );
    if (!set.length) out.push({ unknown: "its size hugs or fills: look measures it" });
    else if (Math.max(...set) < want) out.push({ fail: `${Math.max(...set)} px (needs ${want})` });
  }
  return out;
}

function casesOf(file: DesignFile, screen: Screen, check: Check): Case[] {
  const states = check.scope.state
    ? [check.scope.state === "default" ? undefined : check.scope.state]
    : [undefined, ...(screen.states ?? []).map((state) => state.id)];
  const sets = screenSets(file, screen);
  const samples = [...new Set(sets.flatMap((set) => Object.keys(file.data?.[set] ?? {})))];
  return states.flatMap((state) =>
    samples.length
      ? samples.map((sample) => ({ ...(state && { state }), sample }))
      : [{ ...(state && { state }) }],
  );
}

function runOne(file: DesignFile, check: Check, reached: ReadonlySet<string>): CheckResult {
  const base = { id: check.id, says: check.says };
  const screen = screenById(file, check.scope.screen);
  if (!screen)
    return { ...base, result: "failed", why: [`screen ${check.scope.screen} is gone`], cases: 0 };
  const scoped = check.scope.state;
  if (scoped && scoped !== "default" && !screen.states?.some((state) => state.id === scoped))
    return { ...base, result: "failed", why: [`state ${scoped} is gone`], cases: 0 };
  const all = casesOf(file, screen, check);
  const cases = all.slice(0, maxCases);
  const reasons = new Map<string, { unknown: boolean; cases: string[] }>();
  const note = (verdict: Verdict, where: string) => {
    const words = verdict.fail ?? verdict.unknown ?? "";
    const entry = reasons.get(words) ?? { unknown: verdict.fail === undefined, cases: [] };
    if (!entry.cases.includes(where)) entry.cases.push(where);
    reasons.set(words, entry);
  };
  for (const item of cases) {
    const tree = shownTree(file, screen, item.state, item.sample);
    for (const verdict of layerVerdicts(file, screen, check, item, tree))
      note(verdict, caseName(item));
    if (check.expect.reachable !== undefined) {
      const key = stepKey({ screen: screen.id, ...(item.state && { state: item.state }) });
      if (reached.has(key) !== check.expect.reachable)
        note(
          { fail: check.expect.reachable ? "not reached from the start" : "reached" },
          caseName(item),
        );
    }
    const ratio = check.expect.contrast;
    if (ratio !== undefined && check.expect.layer)
      for (const mode of modesOf(file, screen)) {
        const found = layerContrast(tree, check.expect.layer, file.tokens, mode);
        if (found === undefined)
          note({ unknown: "no words on a plain ground" }, caseName(item, mode));
        else if (found < ratio)
          note({ fail: `${shownBelow(found, ratio)}:1 (needs ${ratio}:1)` }, caseName(item, mode));
      }
  }
  if (all.length > cases.length)
    note({ unknown: `${all.length - cases.length} cases not run` }, "the rest");
  const failed = [...reasons].some(([, entry]) => !entry.unknown);
  const why = [...reasons].map(
    ([words, entry]) =>
      `${words} in ${entry.cases.slice(0, 6).join(", ")}${entry.cases.length > 6 ? ` and ${entry.cases.length - 6} more` : ""}`,
  );
  return {
    ...base,
    result: failed ? "failed" : reasons.size ? "unknown" : "passed",
    ...(why.length > 0 && { why }),
    cases: cases.length,
  };
}

/** Every check in the file, run. */
export function runChecks(input: DesignFile): CheckResult[] {
  const file = withLibraries(input);
  const checks = file.checks ?? [];
  if (!checks.length) return [];
  const needsRoutes = checks.some((check) => check.expect.reachable !== undefined);
  const report = needsRoutes ? walkRoutes(file) : undefined;
  const reached = new Set<string>();
  if (report) {
    const unreachable = new Set(report.unreachable);
    for (const screen of file.pages.flatMap((page) => page.screens))
      for (const state of [undefined, ...(screen.states ?? []).map((s) => s.id)]) {
        const key = stepKey({ screen: screen.id, ...(state && { state }) });
        if (!unreachable.has(key)) reached.add(key);
      }
  }
  return checks.map((check) => runOne(file, check, reached));
}
