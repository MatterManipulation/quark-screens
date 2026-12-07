// Journeys: a recorded path through the design (what a person does, what they should see),
// replayed in the model as a test. Pure: Try it records and plays them back, `replay` runs
// them for agents, `try` names those that no longer pass, and the packet prints them as tests.
import { shownTree } from "./data.js";
import { screenById } from "./edit.js";
import {
  back,
  event,
  follow,
  isFinished,
  type PlayState,
  playNow,
  press,
  startPlay,
  typed,
} from "./play.js";
import type { Step } from "./routes.js";
import { findNode, pathTo } from "./states.js";
import type { DesignFile, Expectation, Journey, JourneyStep, Node } from "./types.js";

export type ReplayResult =
  | { readonly passed: true; readonly steps: number }
  | {
      readonly passed: false;
      /** The failing step, from 1; 0 when the journey can't begin. */
      readonly at: number;
      readonly expected: string;
      readonly saw: string;
      /** Where the player stood when the step failed. */
      readonly where: Step;
    };

/** A layer as the player shows it: none when it or a layer around it is hidden. */
function shownLayer(tree: Node, id: string): Node | undefined {
  const path = pathTo(tree, id);
  return path && !path.some((node) => node.hidden === true) ? path.at(-1) : undefined;
}

const interactiveControl = (type: Node["type"]) =>
  type === "field" || type === "switch" || type === "slider" || type === "segmented";

/** The field or interactive control a journey updates: by what it remembers as, or its own ID. */
export function fieldIn(tree: Node, into: string): Node | undefined {
  const walk = (node: Node): Node | undefined => {
    if (interactiveControl(node.type) && (node.remember === into || node.id === into)) return node;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found) return found;
    }
    return undefined;
  };
  return walk(tree);
}

/** The words a layer shows while playing: typed/toggled value for a control, or text. */
function wordsOf(node: Node, values: Readonly<Record<string, string>>): string {
  if (interactiveControl(node.type)) {
    const key = typeof node.remember === "string" ? node.remember : node.id;
    if (values[key] !== undefined) return values[key];
    if (typeof node.value === "string") return node.value;
    if (node.type === "switch") return "off";
    if (node.type === "slider") return "50";
    if (
      node.type === "segmented" &&
      Array.isArray(node.labels) &&
      typeof node.labels[0] === "string"
    )
      return node.labels[0];
    return "";
  }
  const shown = typeof node.shows === "string" ? values[node.shows] : undefined;
  return shown ?? (typeof node.text === "string" ? node.text : "");
}

/** "Pairing · Failed", or the screen's name alone in Default. */
export function stepName(file: DesignFile, step: Step): string {
  const screen = screenById(file, step.screen);
  if (!screen) return step.screen;
  const state = screen.states?.find((item) => item.id === step.state);
  return state ? `${screen.name} · ${state.name}` : screen.name;
}

const sameStep = (a: Step, b: { readonly screen: string; readonly state?: string }) =>
  a.screen === b.screen && (a.state ?? "default") === (b.state ?? "default");

export function isStepOf(file: DesignFile, step: Step): boolean {
  const screen = screenById(file, step.screen);
  return (
    !!screen &&
    (!step.state || step.state === "default" || !!screen.states?.some((s) => s.id === step.state))
  );
}

const tree = (file: DesignFile, step: Step): Node | undefined => {
  const screen = screenById(file, step.screen);
  return screen && shownTree(file, screen, step.state);
};

export function seconds(ms: number): string {
  const s = ms / 1000;
  return `${s < 10 ? Number(s.toFixed(1)) : Math.round(s)} s`;
}

/** One step in a few words, as the player and `replay` say it. */
export function stepWords(file: DesignFile, step: JourneyStep): string {
  if ("press" in step) return `Press ${step.press}`;
  if ("type" in step) return `Type "${step.type}" into ${step.into}`;
  if ("event" in step) return `${step.event}`;
  if ("wait" in step) return `Wait ${seconds(step.wait)}`;
  if ("back" in step) return "Go back";
  return expectWords(file, step.expect);
}

function expectWords(file: DesignFile, want: Expectation, name: Namer = byId): string {
  const at = stepName(file, want);
  const layer = want.layer && name(want, want.layer);
  if (want.text !== undefined) return `${at} shows ${layer} reading "${want.text}"`;
  if (layer) return `${at} shows ${layer}`;
  return want.finished ? `${at}, finished` : at;
}

type Done = { readonly state: PlayState } | { readonly expected: string; readonly saw: string };
/** How a failure names a layer on a step: its ID for agents, its words for the person. */
export type Namer = (step: Step, id: string) => string;
const byId: Namer = (_step, id) => id;

function pressStep(file: DesignFile, state: PlayState, id: string, name: Namer): Done {
  const currentTree = tree(file, state.step);
  const node = currentTree ? findNode(currentTree, id) : undefined;
  const label = node?.type === "segmented" ? wordsOf(node, state.values) : undefined;
  const next = press(file, state, id, undefined, label);
  if (next !== state) return { state: next };
  const here = stepName(file, state.step);
  const layer = name(state.step, id);
  const expected = `${layer} to lead on from ${here}`;
  if (isFinished(file, state)) return { expected, saw: "the flow was already finished" };
  const drawn = tree(file, state.step);
  if (!drawn || !findNode(drawn, id)) return { expected, saw: `${here} has no ${layer}` };
  if (!shownLayer(drawn, id)) return { expected, saw: `${layer} is hidden on ${here}` };
  return { expected, saw: `${layer} leads nowhere on ${here}` };
}

function typeStep(file: DesignFile, state: PlayState, words: string, into: string): Done {
  const drawn = tree(file, state.step);
  const field = drawn && fieldIn(drawn, into);
  if (!field)
    return {
      expected: `a field ${into}`,
      saw: `${stepName(file, state.step)} has no field ${into}`,
    };
  const key = typeof field.remember === "string" ? field.remember : field.id;
  return { state: typed(state, key, words) };
}

function waitStep(file: DesignFile, state: PlayState, ms: number): Done {
  const timer = playNow(file, state).timers[0];
  const here = stepName(file, state.step);
  const expected = `${here} to move on within ${seconds(ms)}`;
  if (!timer) return { expected, saw: `${here} has no timer` };
  if (timer.ms > ms) return { expected, saw: `its timer takes ${seconds(timer.ms)}` };
  return { state: follow(file, state, timer.link) };
}

function eventStep(file: DesignFile, state: PlayState, name: string): Done {
  const next = event(file, state, name);
  if (next !== state) return { state: next };
  const waiting = playNow(file, state)
    .prompts.filter((item) => item.link.on === "event")
    .map((item) => item.words);
  return {
    expected: `${stepName(file, state.step)} to wait for ${name}`,
    saw: waiting.length ? `it waits for ${waiting.join(", ")}` : "it waits for no event",
  };
}

function expectStep(file: DesignFile, state: PlayState, want: Expectation, name: Namer): Done {
  const expected = expectWords(file, want, name);
  const here = stepName(file, state.step);
  if (!sameStep(state.step, want)) return { expected, saw: here };
  if (want.finished && !isFinished(file, state)) return { expected, saw: `${here}, not finished` };
  if (!want.layer) return { state };
  const drawn = tree(file, state.step);
  const node = drawn && shownLayer(drawn, want.layer);
  const layer = name(state.step, want.layer);
  if (!node)
    return {
      expected,
      saw: drawn && findNode(drawn, want.layer) ? `${layer} hidden` : `no ${layer}`,
    };
  if (want.text !== undefined && wordsOf(node, state.values) !== want.text)
    return { expected, saw: `${layer} reads "${wordsOf(node, state.values).slice(0, 60)}"` };
  return { state };
}

/** Play one step; a step that can't be taken says what was expected and what was seen. */
export function takeStep(
  file: DesignFile,
  state: PlayState,
  step: JourneyStep,
  name: Namer = byId,
): Done {
  if ("press" in step) return pressStep(file, state, step.press, name);
  if ("type" in step) return typeStep(file, state, step.type, step.into);
  if ("event" in step) return eventStep(file, state, step.event);
  if ("wait" in step) return waitStep(file, state, step.wait);
  if ("back" in step) {
    const next = back(state);
    return next === state ? { expected: "a step to go back to", saw: "none" } : { state: next };
  }
  return expectStep(file, state, step.expect, name);
}

/** Where a journey begins, or undefined when its first screen or state is gone. */
export function beginJourney(file: DesignFile, journey: Journey): PlayState | undefined {
  return isStepOf(file, journey.from) ? startPlay(file, journey.from) : undefined;
}

/** Run a journey in the model: passed, or the first step that fails. */
export function replay(file: DesignFile, journey: Journey): ReplayResult {
  let state = beginJourney(file, journey);
  if (!state)
    return {
      passed: false,
      at: 0,
      expected: `to begin on ${journey.from.screen}${journey.from.state ? ` · ${journey.from.state}` : ""}`,
      saw: "that screen or state is gone",
      where: journey.from,
    };
  for (const [index, step] of journey.steps.entries()) {
    const done = takeStep(file, state, step);
    if (!("state" in done)) return { passed: false, at: index + 1, ...done, where: state.step };
    state = done.state;
  }
  return { passed: true, steps: journey.steps.length };
}

/** A journey by ID or exact name. */
export function journeyIn(file: DesignFile, ref: string): Journey | undefined {
  const all = file.journeys ?? [];
  return all.find((item) => item.id === ref) ?? all.find((item) => item.name === ref);
}

/** A free journey ID from its name: "Fail, retry, home" → "fail-retry-home". */
export function journeyId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "journey";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
