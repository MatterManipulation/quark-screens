// Edit ops for sample data and person-made checks, and the `data` picks a screen or state
// op carries. Each fails with a step problem the agent can fix.
import { checkProblem } from "./check-shape.js";
import { drawnTree } from "./components.js";
import { screenSets } from "./data.js";
import { dataSetProblem } from "./data-check.js";
import { findNode } from "./states.js";
import type { Check, DataSet, DesignFile, Picks, Screen } from "./types.js";

export type FixtureOp =
  | { readonly op: "data"; readonly id: string; readonly samples: DataSet }
  | { readonly op: "remove_data"; readonly id: string }
  | ({ readonly op: "check" } & Check)
  | { readonly op: "remove_check"; readonly id: string };

type Fail = (at: string, message: string) => never;
type Touch = (screen: string, state?: string) => void;
type PickChange = Readonly<Record<string, string | null>>;

export const fixtureOps: readonly string[] = ["data", "remove_data", "check", "remove_check"];
const isFixtureOp = (op: { readonly op: string }): op is FixtureOp => fixtureOps.includes(op.op);
const screensOf = (file: DesignFile): readonly Screen[] => file.pages.flatMap((p) => p.screens);

function mapScreens(file: DesignFile, change: (screen: Screen) => Screen): DesignFile {
  return {
    ...file,
    pages: file.pages.map((page) => ({ ...page, screens: page.screens.map(change) })),
  };
}

/** Picks with a change laid over: a null removes that set's pick. */
function changedPicks(own: Picks | undefined, change: PickChange): Picks | undefined {
  const merged = Object.entries({ ...own, ...change }).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return merged.length ? Object.fromEntries(merged) : undefined;
}

/** Picks without those a test drops (a removed set, a removed sample). */
function prunedPicks(picks: Picks | undefined, keep: (set: string, sample: string) => boolean) {
  if (!picks) return undefined;
  const kept = Object.entries(picks).filter(([set, sample]) => keep(set, sample));
  return kept.length === Object.keys(picks).length
    ? picks
    : kept.length
      ? Object.fromEntries(kept)
      : undefined;
}

function prune(file: DesignFile, keep: (set: string, sample: string) => boolean): DesignFile {
  return mapScreens(file, (screen) => {
    const data = prunedPicks(screen.data, keep);
    const states = screen.states?.map((state) => {
      const own = prunedPicks(state.data, keep);
      if (own === state.data) return state;
      const { data: _d, ...rest } = state;
      return own ? { ...rest, data: own } : rest;
    });
    const { data: _d, states: _s, ...rest } = screen;
    return { ...rest, ...(data && { data }), ...(states && { states }) };
  });
}

/** Screens that repeat over a set, so they count as changed when it does. */
function touchUsers(file: DesignFile, set: string, touch: Touch) {
  for (const screen of screensOf(file))
    if (screenSets(file, screen).includes(set)) touch(screen.id);
}

/** Apply a data or check op; undefined when the op is another kind. */
export function applyFixtureOp(
  file: DesignFile,
  op: { readonly op: string },
  notes: string[],
  touch: Touch,
  fail: Fail,
): DesignFile | undefined {
  if (!isFixtureOp(op)) return undefined;
  switch (op.op) {
    case "data": {
      const problem = dataSetProblem(op.samples);
      if (problem) fail(`data/${op.id}`, `samples: ${problem}`);
      const data = { ...file.data, [op.id]: op.samples };
      const kept = prune({ ...file, data }, (set, sample) =>
        set === op.id ? Object.hasOwn(op.samples, sample) : true,
      );
      if (JSON.stringify(kept.pages) !== JSON.stringify(file.pages))
        notes.push(`Screens that showed a sample of ${op.id} it no longer has show its first.`);
      touchUsers(kept, op.id, touch);
      return kept;
    }
    case "remove_data": {
      if (!file.data?.[op.id]) fail("remove_data", `id: there's no data set ${op.id}.`);
      touchUsers(file, op.id, touch);
      const { [op.id]: _gone, ...rest } = file.data ?? {};
      const { data: _d, ...others } = prune(file, (set) => set !== op.id);
      return Object.keys(rest).length ? { ...others, data: rest } : others;
    }
    case "check": {
      const { op: _op, ...check } = op;
      const problem = checkProblem(check);
      if (problem) fail(`checks/${op.id}`, problem);
      const screen =
        screensOf(file).find((item) => item.id === check.scope.screen) ??
        fail(`checks/${op.id}`, `scope.screen: ${check.scope.screen} isn't in the file.`);
      const state = check.scope.state;
      if (state !== undefined && state !== "default" && !screen.states?.some((s) => s.id === state))
        fail(`checks/${op.id}`, `scope.state: ${state} isn't a state of ${screen.name}.`);
      const layer = check.expect.layer;
      const steps = state ? [state] : [undefined, ...(screen.states ?? []).map((s) => s.id)];
      if (layer && !steps.some((step) => findNode(drawnTree(file, screen, step), layer)))
        fail(`checks/${op.id}`, `expect.layer: ${layer} isn't a layer of ${screen.name}.`);
      const list = file.checks ?? [];
      const checks = list.some((item) => item.id === check.id)
        ? list.map((item) => (item.id === check.id ? check : item))
        : [...list, check];
      return { ...file, checks };
    }
    case "remove_check": {
      const checks = (file.checks ?? []).filter((item) => item.id !== op.id);
      if (checks.length === (file.checks ?? []).length)
        fail("remove_check", `id: there's no check ${op.id}.`);
      const { checks: _c, ...rest } = file;
      return checks.length ? { ...rest, checks } : rest;
    }
  }
}

/** A screen or state op's `data` picks, laid over what it had. */
export function applyPicks(file: DesignFile, op: Record<string, unknown>, fail: Fail): DesignFile {
  const change = op.data as PickChange | undefined;
  if (change === undefined || (op.op !== "screen" && op.op !== "state")) return file;
  for (const [set, sample] of Object.entries(change)) {
    const samples = file.data?.[set];
    if (!samples) fail(`data/${set}`, `data: there's no data set ${set}. Add it with op "data".`);
    if (sample !== null && !Object.hasOwn(samples ?? {}, sample))
      fail(
        `data/${set}`,
        `data: ${set} has no sample ${sample} (${Object.keys(samples ?? {}).join(", ")}).`,
      );
  }
  const screenId = String(op.op === "screen" ? op.id : op.screen);
  return mapScreens(file, (screen) => {
    if (screen.id !== screenId) return screen;
    if (op.op === "screen") {
      const { data: _d, ...rest } = screen;
      const data = changedPicks(screen.data, change);
      return data ? { ...rest, data } : rest;
    }
    const states = screen.states?.map((state) => {
      if (state.id !== op.id) return state;
      const { data: _d, ...rest } = state;
      const data = changedPicks(state.data, change);
      return data ? { ...rest, data } : rest;
    });
    return states ? { ...screen, states } : screen;
  });
}
