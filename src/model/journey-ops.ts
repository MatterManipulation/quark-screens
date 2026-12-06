// Edit ops for journeys, and the shape a stored journey must have. A journey op is checked as
// written: each press and typed field names a layer of the step it is on (the last expectation,
// else where it begins), and each expectation names a step reachable from there. A later edit
// may break a journey; that is what `replay` and `try` report, not a refused edit.
import { shownTree } from "./data.js";
import { screenById } from "./edit.js";
import { fieldIn, stepName } from "./journeys.js";
import { type Step, stepKey, walkRoutes } from "./routes.js";
import { findNode } from "./states.js";
import { type DesignFile, type Journey, type JourneyStep, limits } from "./types.js";
import type { Problem } from "./validate.js";

export type JourneyOp =
  | ({ readonly op: "journey" } & Journey)
  | { readonly op: "remove_journey"; readonly id: string };

type Fail = (at: string, message: string) => never;

export const journeyOps: readonly string[] = ["journey", "remove_journey"];
const isJourneyOp = (op: { readonly op: string }): op is JourneyOp => journeyOps.includes(op.op);

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number = limits.name): value is string =>
  typeof value === "string" && value.length > 0 && [...value].length <= max;
const idLike = /^[A-Za-z0-9_-]+$/;

const stepShapes =
  "press: layer · type: words + into: field · event: name · wait: ms · back: true · expect: { screen, state?, layer?, text?, finished? }";

function expectProblem(value: unknown): string | undefined {
  if (!record(value) || !text(value.screen, limits.id)) return "expect: give { screen, state? }.";
  if (value.state !== undefined && !text(value.state, limits.id))
    return "expect.state: give a state ID.";
  if (value.layer !== undefined && !text(value.layer, limits.id))
    return "expect.layer: give a layer ID.";
  if (
    value.text !== undefined &&
    (typeof value.text !== "string" || [...value.text].length > limits.text)
  )
    return "expect.text: give the words.";
  if (value.text !== undefined && value.layer === undefined)
    return "expect.text: name its layer too.";
  if (value.finished !== undefined && value.finished !== true) return "expect.finished: give true.";
  const extra = Object.keys(value).find(
    (key) => !["screen", "state", "layer", "text", "finished"].includes(key),
  );
  return extra ? `expect.${extra} isn't part of an expectation.` : undefined;
}

/** What is wrong with one step's shape. */
export function stepProblem(value: unknown): string | undefined {
  if (!record(value)) return `give one of ${stepShapes}.`;
  const keys = Object.keys(value).sort().join(" ");
  if (keys === "press") return text(value.press, limits.id) ? undefined : "press: give a layer ID.";
  if (keys === "into type")
    return typeof value.type === "string" &&
      [...value.type].length <= limits.text &&
      text(value.into, limits.id)
      ? undefined
      : "type: give the words, and into: the field's remembered name or ID.";
  if (keys === "event") return text(value.event) ? undefined : "event: give its name.";
  if (keys === "wait")
    return typeof value.wait === "number" && value.wait >= 0 && value.wait <= 600_000
      ? undefined
      : "wait: give ms, up to 600000.";
  if (keys === "back") return value.back === true ? undefined : "back: give true.";
  if (keys === "expect") return expectProblem(value.expect);
  return `give one of ${stepShapes}.`;
}

/** What is wrong with a journey's shape (not whether it passes). */
export function journeyProblem(value: unknown): string | undefined {
  if (!record(value)) return "give { id, name, from, steps }.";
  if (!text(value.id, limits.id) || !idLike.test(value.id)) return "id: letters, digits, - and _.";
  if (!text(value.name)) return `name: 1 to ${limits.name} characters.`;
  // The packet prints the name into a test file's comment: one line only.
  if (/[\r\n\u2028\u2029]/.test(value.name)) return "name: one line.";
  if (!record(value.from) || !text(value.from.screen, limits.id))
    return "from: give { screen, state? } where it begins.";
  if (value.from.state !== undefined && !text(value.from.state, limits.id))
    return "from.state: give a state ID.";
  if (!Array.isArray(value.steps) || value.steps.length === 0)
    return "steps: give at least one step.";
  if (value.steps.length > limits.journeySteps)
    return `steps: up to ${limits.journeySteps} in one journey.`;
  for (const [index, step] of value.steps.entries()) {
    const problem = stepProblem(step);
    if (problem) return `steps[${index}]: ${problem}`;
  }
  const extra = Object.keys(value).find((key) => !["id", "name", "from", "steps"].includes(key));
  return extra ? `${extra} isn't part of a journey.` : undefined;
}

/** A stored file's journeys, checked by shape, for the file check. */
export function journeysProblems(value: unknown): Problem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > limits.journeys)
    return [{ at: "journeys", message: `Give up to ${limits.journeys} journeys.` }];
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const item of value) {
    const problem = journeyProblem(item);
    const id = record(item) ? String(item.id) : "?";
    if (problem) problems.push({ at: `journeys/${id}`, message: problem });
    else if (seen.has(id))
      problems.push({ at: `journeys/${id}`, message: "id: each journey needs its own." });
    seen.add(id);
  }
  return problems;
}

/** Check each step names what is there: layers on the step it is on, reachable expectations. */
function checkSteps(file: DesignFile, journey: Journey, fail: Fail) {
  const at = `journeys/${journey.id}`;
  const begin = screenById(file, journey.from.screen);
  if (!begin) fail(at, `from.screen: ${journey.from.screen} isn't in the file.`);
  const state = journey.from.state;
  if (state && state !== "default" && !begin?.states?.some((s) => s.id === state))
    fail(at, `from.state: ${state} isn't a state of ${begin?.name}.`);
  const routes = walkRoutes(file, journey.from);
  const unreachable = new Set(routes.unreachable);
  let here: Step = journey.from;
  const treeHere = () => {
    const screen = screenById(file, here.screen);
    return screen && shownTree(file, screen, here.state);
  };
  const where = (index: number) => `${at} steps[${index}]`;
  for (const [index, step] of journey.steps.entries()) {
    const tree = treeHere();
    if ("press" in step && tree && !findNode(tree, step.press))
      fail(
        where(index),
        `press: ${step.press} isn't a layer of ${stepName(file, here)}. Add an expect step for where the step before lands.`,
      );
    if ("type" in step && tree && !fieldIn(tree, step.into))
      fail(where(index), `into: ${stepName(file, here)} has no field ${step.into}.`);
    if (!("expect" in step)) continue;
    const want = step.expect;
    const screen = screenById(file, want.screen);
    if (!screen) fail(where(index), `expect.screen: ${want.screen} isn't in the file.`);
    const wantState = want.state && want.state !== "default" ? want.state : undefined;
    if (wantState && !screen?.states?.some((s) => s.id === wantState))
      fail(where(index), `expect.state: ${wantState} isn't a state of ${screen?.name}.`);
    here = { screen: want.screen, ...(wantState && { state: wantState }) };
    if (unreachable.has(stepKey(here)))
      fail(where(index), `expect: ${stepName(file, here)} can't be reached from where it begins.`);
    const drawn = treeHere();
    if (want.layer && drawn && !findNode(drawn, want.layer))
      fail(where(index), `expect.layer: ${want.layer} isn't a layer of ${stepName(file, here)}.`);
  }
}

/** Apply a journey op; undefined when the op is another kind. */
export function applyJourneyOp(
  file: DesignFile,
  op: { readonly op: string },
  fail: Fail,
): DesignFile | undefined {
  if (!isJourneyOp(op)) return undefined;
  const list = file.journeys ?? [];
  if (op.op === "remove_journey") {
    const journeys = list.filter((item) => item.id !== op.id);
    if (journeys.length === list.length) fail("remove_journey", `id: there's no journey ${op.id}.`);
    const { journeys: _j, ...rest } = file;
    return journeys.length ? { ...rest, journeys } : rest;
  }
  const { op: _op, ...value } = op;
  const problem = journeyProblem(value);
  if (problem) fail(`journeys/${String(value.id)}`, problem);
  const journey: Journey = {
    id: value.id,
    name: value.name,
    from: value.from.state
      ? { screen: value.from.screen, state: value.from.state }
      : { screen: value.from.screen },
    steps: value.steps as readonly JourneyStep[],
  };
  checkSteps(file, journey, fail);
  const exists = list.some((item) => item.id === journey.id);
  if (!exists && list.length >= limits.journeys)
    fail(`journeys/${journey.id}`, `A file holds up to ${limits.journeys} journeys.`);
  const journeys = exists
    ? list.map((item) => (item.id === journey.id ? journey : item))
    : [...list, journey];
  return { ...file, journeys };
}
