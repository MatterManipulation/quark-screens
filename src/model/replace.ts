// The `replace` op: change some words, or swap one token reference for another, in every
// layer in scope (a screen, a page, or the whole file with its components). States keep
// only their differences; nothing changes unless something matches.

import { fail, type Op, replaceScreen, screenById } from "./edit.js";
import { effectiveComponents } from "./library-view.js";
import { joinRuns, retext } from "./runs.js";
import { applyDelta, diffNode, findNode, stateTree } from "./states.js";
import { tokenPath } from "./tokens.js";
import type { Component, DesignFile, Node, NodeDelta, RunValue } from "./types.js";
import { classify, findUses, type Query, type Scope, type Use, wordFields } from "./uses.js";

export type ReplaceOp = {
  readonly op: "replace";
  readonly find: string;
  readonly with: string;
  readonly page?: string;
  readonly screen?: string;
};

type Swap = (value: string) => string;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words match whatever their case; a token only as the whole reference. */
function swapFor(query: Query, next: string): Swap {
  if (query.kind === "token") {
    const old = `{${query.key}}`;
    return (value) => (value.includes(old) ? value.split(old).join(next) : value);
  }
  const pattern = new RegExp(literal(query.key), "gi");
  return (value) => value.replace(pattern, () => next);
}

/** The fields of one record after the swap, or the same record when nothing matched. */
function swapFields(
  fields: Record<string, unknown>,
  swap: Swap,
  words: boolean,
  textProps: ReadonlySet<string>,
): Record<string, unknown> {
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    let next = value;
    if (key === "id" || key === "type" || key === "children" || key === "of") next = value;
    else if ((key === "at" || key === "over") && record(value))
      next = mapValues(value, (inner) =>
        record(inner) ? swapFields(inner, swap, words, new Set()) : inner,
      );
    else if (key === "props" && record(value))
      next = words
        ? mapValues(value, (prop, name) =>
            typeof prop === "string" && textProps.has(name) ? swap(prop) : prop,
          )
        : value;
    else if (key === "runs" && Array.isArray(value))
      next = sameItems(
        value,
        value.map((run) => swapRun(run, swap, words)),
      );
    else if (typeof value === "string") next = words && !wordFields.has(key) ? value : swap(value);
    else if (Array.isArray(value) && !words)
      next = sameItems(
        value,
        value.map((item) => (typeof item === "string" ? swap(item) : item)),
      );
    if (next !== value) changed = true;
    out[key] = next;
  }
  if (!changed) return fields;
  // Words found across two runs: the runs follow the new words as typing would.
  const runs = out.runs;
  if (Array.isArray(runs) && typeof out.text === "string" && joinRuns(runs) !== out.text) {
    const kept = retext(fields.runs as RunValue[], String(fields.text), out.text);
    if (kept.runs) out.runs = kept.runs;
    else delete out.runs;
  }
  return out;
}

/** One run with its words (or its tokens) swapped; the same run when nothing matched. */
function swapRun(run: unknown, swap: Swap, words: boolean): unknown {
  if (typeof run === "string") return words ? swap(run) : run;
  if (!record(run)) return run;
  if (words) {
    const text = typeof run.text === "string" ? swap(run.text) : run.text;
    return text === run.text ? run : { ...run, text };
  }
  return mapValues(run, (item, key) =>
    key !== "text" && typeof item === "string" ? swap(item) : item,
  );
}

function sameItems<T>(before: readonly T[], after: T[]): readonly T[] {
  return after.every((item, index) => item === before[index]) ? before : after;
}

function mapValues(
  value: Record<string, unknown>,
  change: (item: unknown, key: string) => unknown,
): Record<string, unknown> {
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = change(item, key);
    if (out[key] !== item) changed = true;
  }
  return changed ? out : value;
}

function swapTree(file: DesignFile, node: Node, swap: Swap, words: boolean): Node {
  const component =
    node.type === "instance" ? effectiveComponents(file)?.[String(node.of)] : undefined;
  const textProps = new Set(
    Object.entries(component?.props ?? {})
      .filter(([, prop]) => prop.kind === "text")
      .map(([name]) => name),
  );
  const own = swapFields(node as Record<string, unknown>, swap, words, textProps) as Node;
  const kids = own.children;
  if (!kids) return own;
  const children = sameItems(
    kids,
    kids.map((child) => swapTree(file, child, swap, words)),
  );
  return children === kids ? own : { ...own, children };
}

function swapComponent(file: DesignFile, component: Component, swap: Swap, words: boolean) {
  const root = swapTree(file, component.root, swap, words);
  const props = component.props
    ? mapValues(component.props as Record<string, unknown>, (raw) => {
        const prop = raw as NonNullable<Component["props"]>[string];
        if (prop.kind === "text" && words) {
          const text = swap(prop.default);
          return text === prop.default ? prop : { ...prop, default: text };
        }
        if (prop.kind !== "variant" || !prop.deltas) return prop;
        const deltas = mapValues(prop.deltas as Record<string, unknown>, (delta) => {
          const before = applyDelta(component.root, delta as NodeDelta);
          const after = swapTree(file, before, swap, words);
          return after === before && root === component.root ? delta : diffNode(root, after);
        });
        return deltas === prop.deltas ? prop : { ...prop, deltas };
      })
    : undefined;
  if (root === component.root && props === component.props) return component;
  return { ...component, root, ...(props && { props: props as Component["props"] }) };
}

/** Replace in scope; fails when nothing matches, so a batch never silently does nothing. */
export function applyReplace(
  file: DesignFile,
  op: ReplaceOp,
  touch: (screen: string, state?: string) => void,
  notes: string[],
): DesignFile {
  const found = classify(file, op.find);
  const query: Query = found.kind === "token" ? found : { kind: "text", key: op.find };
  const words = query.kind === "text";
  if (words && !op.find.trim()) fail("replace", "find: give the words to replace.");
  if (!words && tokenPath(op.with) === undefined)
    fail("replace", `with: give the token to use instead, like {color.accent}.`);
  if (op.page !== undefined && !file.pages.some((page) => page.id === op.page))
    fail("replace", `page: ${op.page} isn't in the file.`);
  const scope: Scope = {
    ...(op.page !== undefined && { page: op.page }),
    ...(op.screen !== undefined && { screen: op.screen }),
  };
  const uses = findUses(file, query, scope);
  if (!uses.length)
    fail("replace", `find: nothing here uses ${op.find}. Search with outline find first.`);
  const swap = swapFor(query, op.with);
  let next = file;
  const screens = new Set(uses.flatMap((use) => (use.screen ? [use.screen] : [])));
  for (const id of screens)
    next = replaceScreen(next, id, (screen) => {
      const root = swapTree(file, screen.root, swap, words);
      touch(id);
      const states = screen.states?.map((state) => {
        const before = stateTree(screen, state.id);
        const after = swapTree(file, before, swap, words);
        if (after === before && root === screen.root) return state;
        if (after !== before) touch(id, state.id);
        return { ...state, delta: diffNode(root, after) };
      });
      return { ...screen, root, ...(states && { states }) };
    });
  if (scope.page === undefined && scope.screen === undefined && file.components) {
    const components = mapValues(file.components as Record<string, unknown>, (component) =>
      swapComponent(file, component as Component, swap, words),
    );
    if (components !== file.components)
      next = { ...next, components: components as DesignFile["components"] };
  }
  notes.push(
    `Replaced ${uses.length === 1 ? "one use" : `${uses.length} uses`} of ${op.find} with ${op.with}.`,
  );
  return next;
}

/** The one `set` that replaces a single use on a screen; undefined for a use inside a component. */
export function replaceOne(file: DesignFile, use: Use, find: string, next: string): Op | undefined {
  if (!use.screen) return undefined;
  const screen = screenById(file, use.screen);
  if (!screen) return undefined;
  const found = classify(file, find);
  const query: Query = found.kind === "token" ? found : { kind: "text", key: find };
  const swap = swapFor(query, next);
  const node = findNode(stateTree(screen, use.state), use.layer);
  if (!node) return undefined;
  const [head = "", name = "", field = ""] = use.field.split(".");
  const value = (from: unknown): unknown =>
    typeof from === "string"
      ? swap(from)
      : Array.isArray(from)
        ? from.map((item) => (typeof item === "string" ? swap(item) : item))
        : from;
  const scope = { screen: use.screen, ...(use.state && { state: use.state }) };
  const own = node as Record<string, unknown>;
  const inner = (key: string) =>
    (own[key] as Record<string, Record<string, unknown>> | undefined)?.[name];
  if (head === "props")
    return {
      op: "set",
      ...scope,
      layers: [use.layer],
      fields: { props: { [name]: value((own.props as Record<string, unknown>)?.[name]) } },
    };
  if (head === "at")
    return {
      op: "set",
      ...scope,
      at: name,
      layers: [use.layer],
      fields: { [field]: value(inner("at")?.[field]) },
    };
  if (head === "over")
    return {
      op: "set",
      ...scope,
      layers: [`${use.layer}/${name}`],
      fields: { [field]: value(inner("over")?.[field]) },
    };
  return { op: "set", ...scope, layers: [use.layer], fields: { [head]: value(own[head]) } };
}
