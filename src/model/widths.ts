// Widths, breakpoints, safe areas and the keyboard: one more axis drawn from small
// differences. A layer's `at` holds the fields that change from a named width up
// (mobile-first, above the screen's own width). One resolver turns a tree into the tree
// drawn at a width, so the board, Try it, look, the card and read agree.

import { expandTree, withFields } from "./components.js";
import { expandData, picksFor, type SampleChoice } from "./data.js";
import { effectiveComponents } from "./library-view.js";
import { stateTree } from "./states.js";
import type { DesignFile, Node, Screen } from "./types.js";

export const widthLimits = { breakpoints: 8, widths: 6 } as const;

/** Fields that stay one value at every width: identity and what Try it remembers. */
export const sameAtEveryWidth: ReadonlySet<string> = new Set([
  "id",
  "type",
  "children",
  "name",
  "of",
  "remember",
  "shows",
  "at",
]);

/** The widest a screen may be and still be a phone: it draws safe areas and a keyboard. */
export const phoneWidth = 600;
/** The status bar and the home indicator on a 390 × 844 phone. */
export const phoneInsets: readonly [number, number] = [47, 34];
/** Keys and the suggestion row, above the home indicator. */
const keysHeight = 260;

export type Breakpoint = { readonly name: string; readonly width: number };
export type Insets = { readonly top: number; readonly bottom: number };

/** The file's breakpoints, narrowest first. */
export function breakpointList(file: Pick<DesignFile, "breakpoints">): readonly Breakpoint[] {
  return Object.entries(file.breakpoints ?? {})
    .map(([name, width]) => ({ name, width }))
    .sort((a, b) => a.width - b.width);
}

/** Breakpoints whose changes a screen of width `base` shows when drawn `width` wide. */
export function activeBreakpoints(
  file: Pick<DesignFile, "breakpoints">,
  base: number,
  width: number,
): readonly string[] {
  return breakpointList(file)
    .filter((item) => item.width > base && item.width <= width)
    .map((item) => item.name);
}

/** The breakpoint an edit at `width` writes to, or undefined for the screen's own fields. */
export function editingAt(
  file: Pick<DesignFile, "breakpoints">,
  base: number,
  width: number | undefined,
): string | undefined {
  if (width === undefined || width === base) return undefined;
  return activeBreakpoints(file, base, width).at(-1);
}

/** One layer with its width changes laid over it, in breakpoint order. */
function layerAt(node: Node, names: readonly string[]): Node {
  const at = node.at as Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
  if (!at) return node;
  let next = node;
  for (const name of names) {
    const fields = at[name];
    if (fields) next = withFields(next, fields);
  }
  return next;
}

function walk(node: Node, names: readonly string[]): Node {
  const own = layerAt(node, names);
  const kids = own.children;
  if (!kids) return own;
  let changed = false;
  const children = kids.map((child) => {
    const next = walk(child, names);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...own, children } : own;
}

const cache = new WeakMap<Node, Map<string, Node>>();

/** The tree as drawn `width` wide on a screen whose own width is `base`. */
export function atWidth(
  tree: Node,
  file: Pick<DesignFile, "breakpoints">,
  base: number,
  width: number,
): Node {
  const names = activeBreakpoints(file, base, width);
  if (!names.length) return tree;
  const key = names.join(",");
  let byKey = cache.get(tree);
  if (!byKey) {
    byKey = new Map();
    cache.set(tree, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;
  const drawn = walk(tree, names);
  byKey.set(key, drawn);
  return drawn;
}

/**
 * What a screen shows: the one expansion path every viewer uses. Instances are drawn as
 * layers, then the width's changes are laid over each layer, then data sets fill their
 * repeats (so a row copied from a template has the template's width changes, its
 * {data.…} words bound).
 */
export function shownAt(
  file: Pick<DesignFile, "components" | "breakpoints" | "data" | "libraries">,
  screen: Screen,
  view: {
    readonly state?: string;
    readonly width?: number;
    /** The editor's draft tree, when it isn't the screen's own. */
    readonly tree?: Node;
    readonly choice?: SampleChoice;
  } = {},
): Node {
  const { state, width, tree, choice } = view;
  const drawn = expandTree(tree ?? stateTree(screen, state), effectiveComponents(file));
  const wide = atWidth(drawn, file, screen.w, width ?? screen.w);
  return expandData(wide, file, picksFor(screen, state), choice);
}

/** What a screen draws in a state at a width (its own when not given). */
export function drawnAt(
  file: Pick<DesignFile, "components" | "breakpoints" | "data" | "libraries">,
  screen: Screen,
  state?: string,
  width?: number,
): Node {
  return shownAt(file, screen, { state, width });
}

/** The widths the board draws beside a screen: its list without its own, narrowest first. */
export function extraWidths(screen: Pick<Screen, "w" | "widths">): readonly number[] {
  return [...new Set(screen.widths ?? [])].filter((w) => w !== screen.w).sort((a, b) => a - b);
}

/** The room between a screen and the frames of its other widths on the board. */
export const widthGap = 80;

/** Where each of a screen's other widths sits on the board, right of it. */
export function widthFrames(
  screen: Pick<Screen, "w" | "widths" | "x">,
): readonly { readonly width: number; readonly x: number }[] {
  let x = screen.x + screen.w + widthGap;
  return extraWidths(screen).map((width) => {
    const frame = { width, x };
    x += width + widthGap;
    return frame;
  });
}

/** How wide a screen is on the board with its other widths beside it. */
export function boardWidth(screen: Pick<Screen, "w" | "widths" | "x">): number {
  const last = widthFrames(screen).at(-1);
  return last ? last.x + last.width - screen.x : screen.w;
}

/** "Tablet · 768" for a named width, else "768". */
export function widthLabel(file: Pick<DesignFile, "breakpoints">, width: number): string {
  const named = breakpointList(file).find((item) => item.width === width);
  if (!named) return String(width);
  return `${named.name[0]?.toUpperCase() ?? ""}${named.name.slice(1)} · ${width}`;
}

export function isPhone(width: number, h: Screen["h"]): boolean {
  return width < phoneWidth && h !== "hug";
}

/** The safe areas a screen draws at a width: its own, else a phone's, else none. */
export function insetsOf(screen: Pick<Screen, "h" | "insets" | "w">, width = screen.w): Insets {
  const [top, bottom] = screen.insets ?? (isPhone(width, screen.h) ? phoneInsets : [0, 0]);
  return { top, bottom };
}

/** The keyboard's height on a phone, its home-indicator strip included. */
export function keyboardHeight(insets: Insets): number {
  return keysHeight + insets.bottom;
}

/** Whether a state shows the keyboard, and which field it focuses (the first field if not named). */
export function keyboardIn(
  screen: Screen,
  state: string | undefined,
  tree: Node,
): { readonly focus?: string } | undefined {
  const found = state ? screen.states?.find((item) => item.id === state) : undefined;
  if (!found?.keyboard) return undefined;
  const focus = typeof found.keyboard === "string" ? found.keyboard : firstField(tree);
  return focus ? { focus } : {};
}

function firstField(node: Node): string | undefined {
  if (node.type === "field" && node.hidden !== true) return node.id;
  for (const child of node.children ?? []) {
    if (child.hidden === true) continue;
    const found = firstField(child);
    if (found) return found;
  }
}

/** A layer's width changes after a `set` at a breakpoint: null drops a field, an empty breakpoint goes. */
export function mergeAt(
  current: unknown,
  name: string,
  fields: Readonly<Record<string, unknown>>,
): Readonly<Record<string, Readonly<Record<string, unknown>>>> | null {
  const all = { ...(current as Record<string, Record<string, unknown>> | undefined) };
  const own: Record<string, unknown> = { ...all[name] };
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) delete own[key];
    else own[key] = value;
  }
  if (Object.keys(own).length) all[name] = own;
  else delete all[name];
  return Object.keys(all).length ? all : null;
}

/** Ops from the inspector at a breakpoint: field changes go there; names and component edits stay shared. */
export function opsAt<T extends { readonly op: string }>(ops: readonly T[], at: string): T[] {
  return ops.map((op) => {
    if (op.op !== "set") return op;
    if ("component" in op && (op as { readonly component?: unknown }).component !== undefined)
      return op;
    const fields = (op as unknown as { fields: Record<string, unknown> }).fields;
    return Object.keys(fields).some((key) => sameAtEveryWidth.has(key)) ? op : { ...op, at };
  });
}

/** Every `at` change for the breakpoint `name` taken out of any layer in `value` (a file part). */
export function dropBreakpoint<T>(value: T, name: string): T {
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item) => {
      const next = dropBreakpoint(item, name);
      if (next !== item) changed = true;
      return next;
    });
    return (changed ? items : value) as T;
  }
  if (typeof value !== "object" || value === null) return value;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "at" && typeof item === "object" && item !== null && Object.hasOwn(item, name)) {
      const { [name]: _gone, ...rest } = item as Record<string, unknown>;
      changed = true;
      if (Object.keys(rest).length) out[key] = rest;
      continue;
    }
    const next = dropBreakpoint(item, name);
    if (next !== item) changed = true;
    out[key] = next;
  }
  return (changed ? out : value) as T;
}
