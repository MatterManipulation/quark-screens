// A single waiting change as cards the person judges one at a time: one per screen it changes
// and per component no screen card of it needs, then one `rest` card for every part that
// neither needs a card nor is needed by one. Each card brings the parts it needs that no other
// card holds, and the parts that need it (a link to a new screen). What a set of answers does
// to the file and to the change is `answerPlan`.
import { screenById } from "./edit.js";
import { type Part, proposalParts, withNeeds } from "./partial.js";
import { findNode, stateTree } from "./states.js";
import type { DesignFile, Node, Screen } from "./types.js";

/** What to look for on one changed screen or component, in the agent's words. */
export type StoryLine = {
  readonly screen?: string;
  readonly component?: string;
  readonly state?: string;
  readonly mode?: string;
  readonly layer?: string;
  readonly title: string;
  readonly look: string;
};

export type Card = {
  readonly id: string;
  readonly kind: "screen" | "component" | "rest";
  readonly change: "added" | "changed" | "removed";
  readonly title: string;
  readonly look: string;
  readonly screen?: string;
  readonly state?: string;
  readonly mode?: string;
  readonly layer?: string;
  readonly component?: string;
  readonly brings: readonly string[];
  readonly parts: readonly string[];
};

export type Verdict = "keep" | "almost" | "drop";

/** The rest card's ID: every part no screen or component card needs. */
export const REST = "rest";

const json = (value: unknown) => JSON.stringify(value);

/** The part a story line is about. */
export const storyPart = (line: StoryLine) =>
  line.screen !== undefined ? `screen:${line.screen}` : `component:${line.component}`;

/** The story with `later` laid over `earlier`: a later line for the same part replaces it. */
export function mergeStory(
  earlier: readonly StoryLine[],
  later: readonly StoryLine[],
): readonly StoryLine[] {
  const replaced = new Set(later.map(storyPart));
  return [...earlier.filter((line) => !replaced.has(storyPart(line))), ...later];
}

/** What is wrong with one story line against the design it describes, in plain words. */
export function storyProblem(doc: DesignFile, line: StoryLine): string | undefined {
  if ((line.screen === undefined) === (line.component === undefined))
    return `story "${line.title}": name a screen or a component, one of them.`;
  const modes = doc.tokens.modes;
  if (line.mode !== undefined && !modes.includes(line.mode))
    return `story "${line.title}": the design has no mode ${line.mode} (${modes.join(", ")}).`;
  if (line.component !== undefined) {
    const component = doc.components?.[line.component];
    if (!component) return `story "${line.title}": the design has no component ${line.component}.`;
    if (line.state !== undefined)
      return `story "${line.title}": a component has no states; leave state out.`;
    if (line.layer !== undefined && !findNode(component.root, line.layer))
      return `story "${line.title}": ${component.name} has no layer ${line.layer}.`;
    return undefined;
  }
  const screen = screenById(doc, line.screen ?? "");
  if (!screen) return `story "${line.title}": the design has no screen ${line.screen}.`;
  const state = line.state === "default" ? undefined : line.state;
  if (state !== undefined && !screen.states?.some((item) => item.id === state))
    return `story "${line.title}": ${screen.name} has no state ${line.state}.`;
  if (line.layer !== undefined && !findNode(stateTree(screen, state), line.layer))
    return `story "${line.title}": ${screen.name} has no layer ${line.layer}${state ? ` in ${state}` : ""}.`;
  return undefined;
}

/** Every layer of a tree by ID, as JSON, with whether it shows. */
function layersOf(tree: Node): Map<string, { readonly drawn: string; readonly shows: boolean }> {
  const out = new Map<string, { drawn: string; shows: boolean }>();
  const walk = (node: Node, shown: boolean) => {
    const shows = shown && node.hidden !== true;
    out.set(node.id, { drawn: json({ ...node, children: undefined }), shows });
    for (const child of node.children ?? []) walk(child, shows);
  };
  walk(tree, true);
  return out;
}

/** Whether any layer showing in `a` is missing or drawn otherwise in `b`. */
const showsOtherwise = (a: ReturnType<typeof layersOf>, b: ReturnType<typeof layersOf>): boolean =>
  [...a].some(([id, layer]) => layer.shows && b.get(id)?.drawn !== layer.drawn);

/**
 * The first state in which the change shows: a layer shows now that is new or drawn otherwise,
 * or a layer that showed before is gone or hidden now. Undefined for Default.
 */
function stateShowingChange(before: Screen | undefined, after: Screen): string | undefined {
  if (!before) return undefined;
  for (const state of [undefined, ...(after.states ?? []).map((item) => item.id)]) {
    const was = layersOf(stateTree(before, state));
    const now = layersOf(stateTree(after, state));
    if (showsOtherwise(now, was) || showsOtherwise(was, now)) return state;
  }
  return undefined;
}

/**
 * Parts outside the cards that need a card's part (a link to a new screen, a check on one),
 * with the cards they need. They go with those cards, never with the rest.
 */
export function dependents(
  parts: readonly Part[],
  cardIds: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  for (const part of parts) {
    if (cardIds.has(part.id)) continue;
    const needed = [...withNeeds(parts, part.needs)].filter((id) => cardIds.has(id));
    if (needed.length) out.set(part.id, needed);
  }
  return out;
}

const changeWord = { added: "New", changed: "", removed: "Removed" } as const;

/**
 * The cards of a single change, in reading order: screens, components, rest. `parts` is
 * `proposalParts(base, proposed)`, passed in where it is already at hand.
 */
export function cardsOf(
  base: DesignFile,
  proposed: DesignFile,
  story: readonly StoryLine[],
  note: string,
  parts: readonly Part[] = proposalParts(base, proposed),
): readonly Card[] {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const lines = new Map(story.map((line) => [storyPart(line), line]));
  const screens = parts.filter((part) => part.kind === "screen");
  // A component a screen card needs comes with that screen rather than as a card.
  const neededByScreens = withNeeds(
    parts,
    screens.map((part) => part.id),
  );
  const components = parts.filter(
    (part) => part.kind === "component" && !neededByScreens.has(part.id),
  );
  const own = [...screens, ...components];
  const ownIds = new Set(own.map((part) => part.id));
  const needing = dependents(parts, ownIds);
  const cards: Card[] = own.map((part) => {
    const line = lines.get(part.id);
    const brought = [
      ...new Set([
        ...[...withNeeds(parts, [part.id])].filter((id) => !ownIds.has(id)),
        ...[...needing].filter(([, cards]) => cards.includes(part.id)).map(([id]) => id),
      ]),
    ];
    const words = {
      title: line?.title ?? [changeWord[part.change], part.name].filter(Boolean).join(": "),
      look: line?.look ?? note,
    };
    const shared = {
      id: part.id,
      change: part.change,
      ...words,
      ...(line?.mode !== undefined && { mode: line.mode }),
      ...(line?.layer !== undefined && { layer: line.layer }),
      brings: brought.map((id) => byId.get(id)?.name ?? id),
      parts: [],
    };
    if (part.kind === "component")
      return { ...shared, kind: "component", component: part.id.slice("component:".length) };
    const id = part.id.slice("screen:".length);
    const after = screenById(proposed, id);
    const state =
      line?.state ??
      (after && part.change === "changed"
        ? stateShowingChange(screenById(base, id), after)
        : undefined);
    return {
      ...shared,
      kind: "screen",
      screen: id,
      ...(state !== undefined && state !== "default" && { state }),
    };
  });
  const covered = withNeeds(parts, ownIds);
  const rest = parts.filter((part) => !covered.has(part.id) && !needing.has(part.id));
  if (rest.length) {
    const changes = new Set(rest.map((part) => part.change));
    const [only] = changes;
    cards.push({
      id: REST,
      kind: "rest",
      change: changes.size === 1 && only ? only : "changed",
      // Always in words; the parts' own names are the rows the card draws.
      title: rest.length === 1 ? "One more change" : `Everything else (${rest.length})`,
      look: note,
      brings: [],
      parts: rest.map((part) => part.id),
    });
  }
  return cards;
}

/** The parts a card stands for: its own part, or the rest's parts. */
export const cardParts = (card: Card): readonly string[] =>
  card.kind === "rest" ? card.parts : [card.id];

export type AnswerPlan = {
  /** Parts kept into the file, with what they need. */
  readonly keep: ReadonlySet<string>;
  /** Parts that stay waiting: what almost and unanswered cards need, less what was kept. */
  readonly wait: ReadonlySet<string>;
  /** A kept card that can't stand without another card the person didn't keep. */
  readonly blocked: readonly { readonly card: Card; readonly needs: Card }[];
  /** A dropped card that an almost or unanswered card, which stays waiting, can't stand without. */
  readonly stranded: readonly { readonly card: Card; readonly needs: Card }[];
};

/**
 * What answers do: kept cards' parts and what they need go into the file; dropped cards'
 * parts leave, with what they brought, unless a kept, almost or unanswered card needs them.
 * A part that needs cards is kept when all of them are kept, leaves when any is dropped, and
 * waits otherwise.
 */
export function answerPlan(
  parts: readonly Part[],
  cards: readonly Card[],
  verdicts: ReadonlyMap<string, Verdict>,
): AnswerPlan {
  const own = cards.filter((card) => card.kind !== "rest");
  const ownIds = new Set(own.map((card) => card.id));
  const kept = (verdict: Verdict | undefined) => verdict === "keep";
  const held = (verdict: Verdict | undefined) => verdict === undefined || verdict === "almost";
  const keepRoots = cards.filter((card) => kept(verdicts.get(card.id))).flatMap(cardParts);
  const holdRoots = cards.filter((card) => held(verdicts.get(card.id))).flatMap(cardParts);
  for (const [id, needed] of dependents(parts, ownIds)) {
    const said = needed.map((card) => verdicts.get(card));
    if (said.some((verdict) => verdict === "drop")) continue;
    (said.every(kept) ? keepRoots : holdRoots).push(id);
  }
  const keep = withNeeds(parts, keepRoots);
  // Each card of `from` with every other card it needs that `missing` holds of.
  const needsAny = (from: (verdict: Verdict | undefined) => boolean, missing: typeof from) =>
    own
      .filter((card) => from(verdicts.get(card.id)))
      .flatMap((card) => {
        const needed = withNeeds(parts, [card.id]);
        return own
          .filter(
            (other) =>
              other.id !== card.id && missing(verdicts.get(other.id)) && needed.has(other.id),
          )
          .map((other) => ({ card, needs: other }));
      });
  const blocked = needsAny(kept, (verdict) => !kept(verdict));
  const stranded = needsAny(held, (verdict) => verdict === "drop");
  const wait = [...withNeeds(parts, holdRoots)].filter((id) => !keep.has(id));
  return { keep, wait: new Set(wait), blocked, stranded };
}

/** The screen and component cards (`screen:home`, `component:dock`) with no story line yet. One
 * removed has nothing to look at, so it takes none (`storyProblem`). */
export function untold(cards: readonly Card[], story: readonly StoryLine[]): readonly string[] {
  const told = new Set(story.map(storyPart));
  return cards
    .filter((card) => card.kind !== "rest" && card.change !== "removed" && !told.has(card.id))
    .map((card) => card.id);
}
