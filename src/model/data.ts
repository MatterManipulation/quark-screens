// Sample data: a frame with `repeat` draws its first layer once per row of a data set, and
// that layer's words bind the row's fields with {data.name}. This runs after components are
// drawn, in the one path every viewer uses (shownTree), so the board, Try it, look, the card
// and read all show the same rows.
import { drawnTree } from "./components.js";
import { runOf } from "./runs.js";
import type { DesignFile, Node, Picks, Row, RunValue, Screen } from "./types.js";

/** Fields whose words may bind a row's fields. */
export const bindable = ["text", "placeholder", "value", "label"] as const;
const bindableSet: ReadonlySet<string> = new Set(bindable);
export const bindPattern = /\{data\.([A-Za-z0-9_-]+)\}/g;
const copyMark = /#\d+$/;

/** A sample to show for every data set that has one by that name, or picks per set. */
export type SampleChoice = string | Picks | undefined;

/** The stored layer a drawn copy comes from: `row#3` → `row`, `card#2/title` stays inside. */
export const templateOf = (id: string): string => id.replace(copyMark, "");

/** The ID copy `index` (from 0) gives a layer: the first keeps it, the rest add #2, #3… */
const copyId = (id: string, index: number) => (index === 0 ? id : `${id}#${index + 1}`);

/** The screen's own picks with the state's laid over them. */
export function picksFor(screen: Screen, state?: string): Picks {
  const own = state && state !== "default" ? screen.states?.find((s) => s.id === state) : undefined;
  return own?.data ? { ...screen.data, ...own.data } : (screen.data ?? {});
}

/** The sample a data set shows: the choice when the set has it, else the pick, else its first. */
export function sampleOf(
  file: Pick<DesignFile, "data">,
  set: string,
  picks: Picks,
  choice?: SampleChoice,
): string | undefined {
  const samples = file.data?.[set];
  if (!samples) return undefined;
  const wanted = typeof choice === "string" ? choice : choice?.[set];
  if (wanted !== undefined && Object.hasOwn(samples, wanted)) return wanted;
  const own = picks[set];
  if (own !== undefined && Object.hasOwn(samples, own)) return own;
  return Object.keys(samples)[0];
}

const text = (value: Row[string] | undefined) => (value === undefined ? "" : String(value));

function bind(node: Node, row: Row): Node {
  let next: Record<string, unknown> | undefined;
  for (const key of bindable) {
    const value = node[key];
    if (typeof value !== "string" || !value.includes("{data.")) continue;
    next ??= { ...node };
    next[key] = value.replace(bindPattern, (_, name: string) => text(row[name]));
  }
  // Styled words bind run by run; a binding across two runs leaves them plain (runsOf).
  const runs = node.runs;
  if (Array.isArray(runs) && JSON.stringify(runs).includes("{data.")) {
    next ??= { ...node };
    next.runs = (runs as readonly RunValue[]).map((run) => {
      const own = runOf(run);
      return { ...own, text: own.text.replace(bindPattern, (_, name: string) => text(row[name])) };
    });
  }
  return (next as Node | undefined) ?? node;
}

function copy(node: Node, row: Row, index: number): Node {
  const bound = bind(node, row);
  const children = bound.children?.map((child) => copy(child, row, index));
  return { ...bound, id: copyId(node.id, index), ...(children && { children }) };
}

function expand(node: Node, rowsOf: (set: string) => readonly Row[] | undefined): Node {
  const set = node.repeat;
  const kids = node.children;
  if (typeof set === "string") {
    const { repeat: _repeat, ...rest } = node;
    const rows = rowsOf(set);
    const [template, ...others] = kids ?? [];
    if (!rows || !template) return rest as Node;
    return { ...rest, children: [...rows.map((row, i) => copy(template, row, i)), ...others] };
  }
  if (!kids) return node;
  let changed = false;
  const children = kids.map((child) => {
    const next = expand(child, rowsOf);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, children } : node;
}

const repeats = new WeakMap<Node, boolean>();
/** Whether any frame in the tree repeats (memoised per tree). */
export function hasRepeat(tree: Node): boolean {
  const hit = repeats.get(tree);
  if (hit !== undefined) return hit;
  const found = typeof tree.repeat === "string" || (tree.children ?? []).some(hasRepeat);
  repeats.set(tree, found);
  return found;
}

/** Data sets the tree repeats over, in the order they appear. */
export function setsIn(tree: Node, into: string[] = []): string[] {
  if (typeof tree.repeat === "string" && !into.includes(tree.repeat)) into.push(tree.repeat);
  for (const child of tree.children ?? []) setsIn(child, into);
  return into;
}

const shown = new WeakMap<Node, WeakMap<object, Map<string, Node>>>();
const noData = {};

/** Every repeating frame in a drawn tree filled with its sample's rows (memoised per tree and data). */
export function expandData(
  tree: Node,
  file: Pick<DesignFile, "data">,
  picks: Picks,
  choice?: SampleChoice,
): Node {
  if (!hasRepeat(tree)) return tree;
  const chosen = setsIn(tree).map((set) => [set, sampleOf(file, set, picks, choice)] as const);
  const key = JSON.stringify(chosen);
  let byData = shown.get(tree);
  if (!byData) {
    byData = new WeakMap();
    shown.set(tree, byData);
  }
  const data = file.data ?? noData;
  let byKey = byData.get(data);
  if (!byKey) {
    byKey = new Map();
    byData.set(data, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;
  const samples = new Map(chosen);
  const drawn = expand(tree, (set) => {
    const sample = samples.get(set);
    return sample === undefined ? undefined : file.data?.[set]?.[sample];
  });
  byKey.set(key, drawn);
  return drawn;
}

/** What a screen shows in a state: components drawn, then data sets filled. */
export function shownTree(
  file: Pick<DesignFile, "components" | "data">,
  screen: Screen,
  state?: string,
  choice?: SampleChoice,
): Node {
  return expandData(drawnTree(file, screen, state), file, picksFor(screen, state), choice);
}

/** Data sets a screen repeats over in Default or any state. */
export function screenSets(file: Pick<DesignFile, "components">, screen: Screen): string[] {
  const sets: string[] = [];
  for (const state of [undefined, ...(screen.states ?? []).map((s) => s.id)])
    setsIn(drawnTree(file, screen, state), sets);
  return sets;
}

/** The {data.name} fields a value binds. */
export function boundFields(value: unknown): string[] {
  if (typeof value !== "string" || !value.includes("{data.")) return [];
  return [...value.matchAll(bindPattern)].map((match) => match[1] ?? "");
}

export const isBindable = (field: string) => bindableSet.has(field);

/** The file with every screen and state showing `sample` of each set that has one by that name. */
export function withSample(file: DesignFile, sample: string): DesignFile {
  const has = (set: string) =>
    file.data?.[set] !== undefined && Object.hasOwn(file.data[set], sample);
  const sets = Object.keys(file.data ?? {}).filter(has);
  if (!sets.length) return file;
  const forced = Object.fromEntries(sets.map((set) => [set, sample]));
  return {
    ...file,
    pages: file.pages.map((page) => ({
      ...page,
      screens: page.screens.map((screen) => ({
        ...screen,
        data: { ...screen.data, ...forced },
        ...(screen.states && {
          states: screen.states.map((state) =>
            state.data ? { ...state, data: { ...state.data, ...forced } } : state,
          ),
        }),
      })),
    })),
  };
}
