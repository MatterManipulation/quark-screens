// The shape of a person-made check: what it promises (says), where (scope) and what must
// hold there (expect). A check about a layer or screen that is gone is a failure `try`
// reports, never a reason to refuse an edit; only a malformed check is invalid.
import { type Check, limits } from "./types.js";
import { idPattern, type Problem } from "./validate.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Rule = { readonly ok: (value: unknown) => boolean; readonly give: string };
const flag: Rule = { ok: (v) => typeof v === "boolean", give: "true or false" };
const px: Rule = {
  ok: (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= limits.device,
  give: "px from 0 to 4000",
};

/** Every expectation a check may hold, with what it takes. */
export const expectations: Readonly<Record<string, Rule>> = {
  visible: flag,
  text: {
    ok: (v) => typeof v === "string" && [...v].length <= limits.text,
    give: "the exact words",
  },
  pressable: flag,
  minW: px,
  minH: px,
  contrast: {
    ok: (v) => typeof v === "number" && v >= 1 && v <= 21,
    give: "a ratio from 1 to 21, like 4.5",
  },
  reachable: flag,
};

/** What is wrong with one check, or undefined. */
export function checkProblem(value: unknown): string | undefined {
  if (!record(value)) return "give { id, says, scope: { screen, state? }, expect: { … } }.";
  const { id, says, scope, expect } = value;
  if (typeof id !== "string" || !idPattern.test(id))
    return "id: use 1 to 64 letters, digits, - or _.";
  if (typeof says !== "string" || !says.trim() || [...says].length > limits.says)
    return `says: give the promise in words, up to ${limits.says} characters.`;
  if (!record(scope) || typeof scope.screen !== "string")
    return "scope: give { screen, state? } with the screen's ID.";
  if (scope.state !== undefined && typeof scope.state !== "string")
    return "scope.state: give a state ID.";
  const extraScope = Object.keys(scope).find((key) => key !== "screen" && key !== "state");
  if (extraScope) return `scope.${extraScope}: a scope holds screen and state.`;
  if (!record(expect)) return "expect: give { layer, visible?, text?, … }.";
  let promises = 0;
  for (const [key, field] of Object.entries(expect)) {
    if (key === "layer") {
      if (typeof field !== "string" || !field) return "expect.layer: give the layer's ID.";
      continue;
    }
    const rule = expectations[key];
    if (!rule) return `expect.${key}: use layer, ${Object.keys(expectations).join(", ")}.`;
    if (!rule.ok(field)) return `expect.${key}: give ${rule.give}.`;
    promises++;
  }
  if (!promises) return `expect: give at least one of ${Object.keys(expectations).join(", ")}.`;
  const onlyReach = Object.keys(expect).every((key) => key === "reachable" || key === "layer");
  if (!onlyReach && typeof expect.layer !== "string")
    return "expect.layer: name the layer the promise is about.";
  const extra = Object.keys(value).find((key) => !["id", "says", "scope", "expect"].includes(key));
  if (extra) return `${extra} isn't part of a check.`;
}

/** Problems with the file's checks: their shape, their count and unique IDs. */
export function checksProblems(checks: unknown): Problem[] {
  if (checks === undefined) return [];
  if (!Array.isArray(checks) || checks.length > limits.checks)
    return [{ at: "checks", message: `checks: give up to ${limits.checks} checks.` }];
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const check of checks) {
    const problem = checkProblem(check);
    const id = record(check) && typeof check.id === "string" ? check.id : "?";
    if (problem) problems.push({ at: `checks/${id}`, message: problem });
    else if (seen.has(id))
      problems.push({ at: `checks/${id}`, message: `id: ${id} names two checks.` });
    seen.add(id);
  }
  return problems;
}

export type { Check };
