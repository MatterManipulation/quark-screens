// Try it: playing a design file as a person would use the product.
// Pure: the player's window and the in-chat card both drive this state machine.
import { allScreens, screenById } from "./edit.js";
import { endsAt, linksAt, type Step, startOf, stepKey } from "./routes.js";
import { stateTree } from "./states.js";
import type { DesignFile, Link, Node, Screen, Transition } from "./types.js";
import { underOf } from "./under.js";

export type PlayTransition = {
  readonly kind: Transition;
  readonly dir: "forward" | "back";
  readonly from: Step;
};

export type PlayState = {
  /** Where playing began; Restart goes back here. */
  readonly start: Step;
  readonly step: Step;
  /** The steps before this one, the latest last. */
  readonly history: readonly Step[];
  /** Parallel stack of transitions taken to reach each step, for exact reverse on Back. */
  readonly via?: readonly Transition[];
  /** The motion that brought us to `step`, for dual-layer staging in Player. */
  readonly transition?: PlayTransition;
  /** What the person typed or toggled, by the name a control remembers it as. */
  readonly values: Readonly<Record<string, string>>;
  /** A link to `null` was followed: the journey is over. */
  readonly finished: boolean;
  /** Counts every arrival, so a timer restarts even on a step entered again. */
  readonly visit: number;
};

export type Timer = { readonly ms: number; readonly link: Link };
/** A way on that isn't pressing a layer: an outside event, or a link with no layer. */
export type Prompt = { readonly words: string; readonly link: Link };

export type PlayNow = {
  readonly key: string;
  readonly screenName: string;
  readonly stateName: string;
  /** Layers with a press link that leads somewhere. */
  readonly pressable: ReadonlySet<string>;
  /** A pressable layer's link label, the name a reader hears for an icon-only hotspot. */
  readonly labels: ReadonlyMap<string, string>;
  /** Timed links, soonest first. */
  readonly timers: readonly Timer[];
  /** Named outside events, then links with no layer, in the file's order. */
  readonly prompts: readonly Prompt[];
  readonly ends: boolean;
  /** No way on, and not an end: the person is stuck here. */
  readonly deadEnd: boolean;
  readonly canBack: boolean;
  readonly finished: boolean;
};

const isStep = (file: DesignFile, step: Step | undefined): step is Step => {
  if (!step) return false;
  const screen = screenById(file, step.screen);
  if (!screen) return false;
  return (
    !step.state || step.state === "default" || !!screen.states?.some((s) => s.id === step.state)
  );
};

const plain = (step: Step): Step =>
  step.state && step.state !== "default"
    ? { screen: step.screen, state: step.state }
    : { screen: step.screen };

/** Begin at `at` when it names a step in the file, else at the file's start, else its first screen. */
export function startPlay(file: DesignFile, at?: Step): PlayState | undefined {
  const first = allScreens(file)[0];
  const start = [at, startOf(file), first && { screen: first.id }].find((step) =>
    isStep(file, step),
  );
  if (!start) return undefined;
  const step = plain(start);
  return { start: step, step, history: [], values: {}, finished: false, visit: 0 };
}

/** Whether following `link` from `state` leads anywhere. */
function leads(file: DesignFile, state: PlayState, link: Link): boolean {
  if (link.to === null) return true;
  if (link.to === "back") return state.history.length > 0;
  return isStep(file, link.to);
}

const onOf = (link: Link) => link.on ?? "press";

/** A timer, event or Continue back to the very step it starts from (often Default's,
 * inherited by a state) changes nothing, so it isn't a way on. A pressed layer may loop. */
const loops = (link: Link, step: Step) =>
  (onOf(link) !== "press" || link.from.layer === undefined) &&
  typeof link.to === "object" &&
  link.to !== null &&
  stepKey(link.to) === stepKey(step);

/** The width a screen plays at: the one the person picked while the screen is drawn at it,
 * else its own. Press links count as the layers show at that width. */
export function playWidth(screen: Pick<Screen, "w" | "widths">, picked?: number): number {
  return picked !== undefined && (picked === screen.w || (screen.widths ?? []).includes(picked))
    ? picked
    : screen.w;
}

function usable(file: DesignFile, state: PlayState, picked?: number): Link[] {
  if (state.finished) return [];
  const screen = screenById(file, state.step.screen);
  const width = screen && playWidth(screen, picked);
  return linksAt(file, state.step, { width }).filter(
    (link) => leads(file, state, link) && !loops(link, state.step),
  );
}

export function findOverlayInfo(
  node: Node,
): { readonly kind: string; readonly scrim: boolean } | undefined {
  if (node.hidden === true) return undefined;
  if (typeof node.overlay === "string")
    return { kind: node.overlay, scrim: node.scrim !== undefined };
  for (const child of node.children ?? []) {
    const found = findOverlayInfo(child);
    if (found) return found;
  }
  return undefined;
}

function findOverlayKind(node: Node): string | undefined {
  return findOverlayInfo(node)?.kind;
}

/** Smart transition default when a link omits `transition`. */
export function resolveTransition(
  file: DesignFile,
  from: Step,
  to: Step,
  explicit?: Transition,
): Transition {
  if (explicit) return explicit;
  const target = screenById(file, to.screen);
  if (target) {
    const under = underOf(target, to.state);
    const toOverlay = findOverlayKind(stateTree(target, to.state));
    if (under && under.screen === from.screen) {
      return toOverlay === "center" ? "modal" : "sheet";
    }
    if (from.screen === to.screen) {
      const fromOverlay = findOverlayKind(stateTree(target, from.state));
      if (toOverlay && !fromOverlay) {
        if (toOverlay === "bottom") return "sheet";
        if (toOverlay === "center") return "modal";
      }
      return "fade";
    }
  }
  return from.screen === to.screen ? "fade" : "push";
}

export function follow(file: DesignFile, state: PlayState, link: Link): PlayState {
  if (state.finished || !leads(file, state, link)) return state;
  if (link.to === null) return { ...state, finished: true };
  if (link.to === "back") return back(state);
  const next = plain(link.to);
  const kind = resolveTransition(file, state.step, next, link.transition);
  return {
    ...state,
    step: next,
    history: [...state.history, state.step],
    via: [...(state.via ?? []), kind],
    transition: { kind, dir: "forward", from: state.step },
    visit: state.visit + 1,
  };
}

/** `picked`, here and below: the width the person plays at (see playWidth). */
export function press(
  file: DesignFile,
  state: PlayState,
  layer: string,
  picked?: number,
  label?: string,
): PlayState {
  const candidates = usable(file, state, picked).filter(
    (item) => onOf(item) === "press" && item.from.layer === layer,
  );
  const link =
    label !== undefined
      ? (candidates.find((item) => item.label === label) ??
        candidates.find((item) => item.label === undefined))
      : candidates[0];
  return link ? follow(file, state, link) : state;
}

export function event(
  file: DesignFile,
  state: PlayState,
  name: string,
  picked?: number,
): PlayState {
  const link = usable(file, state, picked).find(
    (item) => item.on === "event" && item.event === name,
  );
  return link ? follow(file, state, link) : state;
}

/** The soonest timer, armed on arrival `armed`, went off. A timer from an earlier
 * arrival is stale (the person moved on, or came back to the same step) and does nothing. */
export function timerFired(
  file: DesignFile,
  state: PlayState,
  armed: number,
  picked?: number,
): PlayState {
  if (armed !== state.visit) return state;
  const timer = playNow(file, state, picked).timers[0];
  return timer ? follow(file, state, timer.link) : state;
}

/** One step back; from Finished, back to the step that finished. */
export function back(state: PlayState): PlayState {
  if (state.finished) return { ...state, finished: false, visit: state.visit + 1 };
  const previous = state.history.at(-1);
  if (!previous) return state;
  const kind: Transition =
    state.via?.at(-1) ?? (previous.screen === state.step.screen ? "fade" : "push");
  return {
    ...state,
    step: previous,
    history: state.history.slice(0, -1),
    via: state.via ? state.via.slice(0, -1) : [],
    transition: { kind, dir: "back", from: state.step },
    finished: false,
    visit: state.visit + 1,
  };
}

export function restart(state: PlayState): PlayState {
  return {
    start: state.start,
    step: state.start,
    history: [],
    via: [],
    values: {},
    finished: false,
    visit: state.visit + 1,
  };
}

/** Jump to a step (a screen picked by hand); Back returns from it. */
export function goTo(file: DesignFile, state: PlayState, screen: string, at?: string): PlayState {
  const step = plain({ screen, ...(at && { state: at }) });
  if (!isStep(file, step)) return state;
  return {
    ...state,
    step,
    history: [...state.history, state.step],
    via: [...(state.via ?? []), "fade"],
    transition: { kind: "fade", dir: "forward", from: state.step },
    finished: false,
    visit: state.visit + 1,
  };
}

export function typed(state: PlayState, key: string, value: string): PlayState {
  if (state.values[key] === value) return state;
  return { ...state, values: { ...state.values, [key]: value } };
}

function promptWords(file: DesignFile, link: Link, count: number): string {
  if (link.label) return link.label;
  if (link.on === "event" && link.event) return link.event;
  if (count === 1 || link.to === null) return link.to === null ? "Finish" : "Continue";
  if (link.to === "back") return "Go back";
  const target = screenById(file, link.to.screen);
  const state = target?.states?.find((item) => item.id === (link.to as Step).state);
  return `Go to ${state?.name ?? target?.name ?? link.to.screen}`;
}

/** What the current step offers: what can be pressed, what waits, and whether it ends. */
export function playNow(file: DesignFile, state: PlayState, picked?: number): PlayNow {
  const screen = screenById(file, state.step.screen);
  const stateName = screen?.states?.find((item) => item.id === state.step.state)?.name ?? "Default";
  const links = usable(file, state, picked);
  const presses = links.filter((link) => onOf(link) === "press" && link.from.layer !== undefined);
  const pressable = new Set(presses.map((link) => link.from.layer as string));
  const labels = new Map<string, string>();
  for (const link of presses)
    if (link.label && !labels.has(link.from.layer as string))
      labels.set(link.from.layer as string, link.label);
  const timers = links
    .filter((link) => link.on === "after")
    .map((link) => ({ ms: Math.max(0, link.after ?? 0), link }))
    .sort((a, b) => a.ms - b.ms);
  const loose = links.filter(
    (link) => link.on === "event" || (onOf(link) === "press" && link.from.layer === undefined),
  );
  const ordered = [
    ...loose.filter((link) => link.on === "event"),
    ...loose.filter((link) => link.on !== "event"),
  ];
  const prompts = ordered.map((link) => ({
    words: promptWords(file, link, ordered.length),
    link,
  }));
  const ends = endsAt(file, state.step);
  const hasWayOn = pressable.size > 0 || timers.length > 0 || prompts.length > 0;
  return {
    key: `${stepKey(state.step)}#${state.visit}`,
    screenName: screen?.name ?? state.step.screen,
    stateName,
    pressable,
    labels,
    timers,
    prompts,
    ends,
    deadEnd: !state.finished && !ends && !hasWayOn,
    canBack: state.finished || state.history.length > 0,
    finished: state.finished || (ends && !hasWayOn),
  };
}

/**
 * Whether the flow is over: a link to finish was followed, or the step ends with no way on.
 * The one rule Try it shows, a recording writes down and a replay checks.
 */
export function isFinished(file: DesignFile, state: PlayState, picked?: number): boolean {
  return playNow(file, state, picked).finished;
}
