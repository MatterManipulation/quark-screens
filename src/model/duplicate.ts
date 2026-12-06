// Copies of layers: fresh IDs unique in their screen (Default and every state), names
// that count up ("Frame", "Frame 2"), and the `duplicate` op, which places each copy
// right after its layer (or after one named layer) as plain `layer` steps.
import type { Op } from "./op-types.js";
import { findNode, findParent, stateTree } from "./states.js";
import type { Node, Screen } from "./types.js";

export type DuplicateOp = {
  readonly op: "duplicate";
  readonly screen: string;
  readonly state?: string;
  readonly layers: readonly string[];
  /** A layer the copies follow, in its parent; by default each copy follows its own layer. */
  readonly after?: string;
};

function collect(node: Node, into: Set<string>): void {
  into.add(node.id);
  for (const child of node.children ?? []) collect(child, into);
}

/** Every layer ID a screen holds, in Default and in each state. */
export function screenLayerIds(screen: Screen): Set<string> {
  const ids = new Set<string>();
  collect(screen.root, ids);
  for (const state of screen.states ?? []) collect(stateTree(screen, state.id), ids);
  return ids;
}

/** An ID less its count: "card-3" → "card", "dock/label" → "label". */
function stemOf(id: string): string {
  const own = id.split("/").at(-1) ?? id;
  return own.replace(/-\d+$/, "") || "layer";
}

/** The first of `stem`, `stem-2`, `stem-3`… not in `taken`. */
export function freeId(stem: string, taken: ReadonlySet<string>): string {
  const base = stem.slice(0, 56);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** The first of `base`, `base 2`, `base 3`… no layer in `tree` is named. */
export function freeName(tree: Node, base: string): string {
  const names = namesIn(tree);
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Every layer name a tree holds. */
export function namesIn(tree: Node): Set<string> {
  const names = new Set<string>();
  const visit = (node: Node) => {
    if (typeof node.name === "string") names.add(node.name);
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return names;
}

/**
 * The layers again with new IDs clear of `taken` and of one another, each from its old
 * ID's stem ("save" → "save-2"). A named layer's copy takes the next free count of its
 * name ("Card" → "Card 2") when `names` are given. Instances keep their component and overrides.
 */
export function freshCopies(
  nodes: readonly Node[],
  taken: ReadonlySet<string>,
  names?: ReadonlySet<string>,
): readonly Node[] {
  const used = new Set(taken);
  const named = new Set(names);
  const visit = (node: Node): Node => {
    const id = freeId(stemOf(node.id), used);
    used.add(id);
    const children = node.children?.map(visit);
    let name = node.name;
    if (names && typeof name === "string" && named.has(name)) {
      const stem = name.replace(/ \d+$/, "");
      let n = 2;
      while (named.has(`${stem} ${n}`)) n++;
      name = `${stem} ${n}`;
      named.add(name);
    }
    return { ...node, id, ...(name !== undefined && { name }), ...(children && { children }) };
  };
  return nodes.map(visit);
}

/** Picked layers less any inside another picked one, in the order the tree draws them. */
export function outermost(tree: Node, ids: readonly string[]): readonly string[] {
  const wanted = new Set(ids);
  const found: string[] = [];
  const visit = (node: Node, inside: boolean) => {
    const here = wanted.has(node.id) && !inside;
    if (here) found.push(node.id);
    for (const child of node.children ?? []) visit(child, inside || here);
  };
  visit(tree, false);
  return found;
}

type Fail = (at: string, message: string) => never;

/**
 * The `layer` steps a duplicate makes, with each copy's ID beside its layer's. Copies of
 * layers in one parent keep their order; the screen's root can't be copied into itself.
 */
export function duplicateSteps(
  screen: Screen,
  op: DuplicateOp,
  fail: Fail,
): { readonly ops: readonly Op[]; readonly pairs: readonly (readonly [string, string])[] } {
  const where = `screens/${screen.id}`;
  if (
    op.state !== undefined &&
    op.state !== "default" &&
    !screen.states?.some((s) => s.id === op.state)
  )
    fail(where, `state: ${op.state} isn't a state of ${screen.name}. Add it with op "state".`);
  const tree = stateTree(screen, op.state);
  if (!op.layers.length) fail("duplicate", "layers: name at least one layer.");
  for (const id of op.layers) {
    if (id === tree.id)
      fail(where, "layers: the screen's root can't be copied; copy its children.");
    if (!findNode(tree, id))
      fail(where, `layers: ${id} isn't a layer here. Read the screen for layer IDs.`);
  }
  const ids = outermost(tree, op.layers);
  const sources = ids.map((id) => findNode(tree, id) as Node);
  const copies = freshCopies(sources, screenLayerIds(screen), namesIn(tree));
  const scope = {
    screen: screen.id,
    ...(op.state && op.state !== "default" && { state: op.state }),
  };
  const pairs = ids.map((id, index) => [id, copies[index]?.id ?? id] as const);
  if (op.after !== undefined) {
    const anchor = findParent(tree, op.after);
    if (!anchor) fail(where, `after: ${op.after} isn't a layer below the root here.`);
    const at = (anchor?.children ?? []).findIndex((child) => child.id === op.after) + 1;
    return {
      ops: copies.map((node, index) => ({
        op: "layer" as const,
        ...scope,
        parent: anchor?.id ?? tree.id,
        at: at + index,
        node,
      })),
      pairs,
    };
  }
  // Each copy right after its own layer. Later places first, so earlier indices hold.
  const placed = copies.map((node, index) => {
    const id = ids[index] ?? "";
    const parent = findParent(tree, id) ?? tree;
    const at = (parent.children ?? []).findIndex((child) => child.id === id) + 1;
    return { node, parent: parent.id, at };
  });
  // Inserting in one parent never moves another's children, so one order serves all.
  const steps = [...placed].sort((a, b) => b.at - a.at);
  return {
    ops: steps.map((step) => ({
      op: "layer" as const,
      ...scope,
      parent: step.parent,
      at: step.at,
      node: step.node,
    })),
    pairs,
  };
}
