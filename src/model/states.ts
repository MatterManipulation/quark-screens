import type { FieldValue, Node, NodeDelta, Screen, ScreenState } from "./types.js";

const structural = new Set(["id", "type", "children"]);

function fieldKeys(node: Node): string[] {
  return Object.keys(node).filter((key) => !structural.has(key));
}

const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && a !== null && JSON.stringify(a) === JSON.stringify(b));

/** The smallest difference that turns `base` into `next`, keyed by layer ID. */
export function diffNode(base: Node, next: Node): NodeDelta {
  if (base === next) return {};
  if (base.id !== next.id || base.type !== next.type) return { replace: next };
  const set: [string, FieldValue | null][] = [];
  const b = base as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  for (const key of new Set([...fieldKeys(base), ...fieldKeys(next)]))
    if (!same(b[key], n[key])) set.push([key, (n[key] as FieldValue | undefined) ?? null]);
  const old = base.children ?? [];
  const children = next.children ?? [];
  const byId = new Map(old.map((child) => [child.id, child]));
  const nextIds = new Set(children.map(({ id }) => id));
  const remove = old.filter(({ id }) => !nextIds.has(id)).map(({ id }) => id);
  const add: Node[] = [];
  const edit: { id: string; delta: NodeDelta }[] = [];
  for (const child of children) {
    const prior = byId.get(child.id);
    if (!prior) add.push(child);
    else {
      const delta = diffNode(prior, child);
      if (Object.keys(delta).length) edit.push({ id: child.id, delta });
    }
  }
  const usual = [...old.filter(({ id }) => nextIds.has(id)), ...add];
  const order = children.some(({ id }, index) => usual[index]?.id !== id)
    ? children.map(({ id }) => id)
    : undefined;
  return {
    ...(set.length && { set: Object.fromEntries(set) }),
    ...(remove.length && { remove }),
    ...(add.length && { add }),
    ...(order && { order }),
    ...(edit.length && { edit }),
  };
}

function arranged(children: readonly Node[], order: readonly string[]): Node[] {
  const ranks = new Map(order.map((id, rank) => [id, rank]));
  const positioned = children
    .filter(({ id }) => ranks.has(id))
    .sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));
  let index = 0;
  // Layers added to Default later keep their slot when a state has its own order.
  return children.map((child) => (ranks.has(child.id) ? (positioned[index++] ?? child) : child));
}

export function applyDelta(base: Node, delta: NodeDelta): Node {
  if (delta.replace) return delta.replace;
  let node: Record<string, unknown> = base;
  if (delta.set) {
    node = { ...base };
    for (const [key, value] of Object.entries(delta.set)) {
      if (structural.has(key)) continue;
      if (value === null) delete node[key];
      else node[key] = value;
    }
  }
  // A layer with no children yet (an empty slot) takes the ones a state adds.
  const kids = base.children ?? (delta.add ? [] : undefined);
  if (kids && (delta.remove || delta.add || delta.edit || delta.order)) {
    const edits = new Map(delta.edit?.map(({ id, delta }) => [id, delta]));
    const removed = new Set(delta.remove);
    const added = new Set(delta.add?.map(({ id }) => id));
    let children: Node[] = [
      ...kids
        .filter(({ id }) => !removed.has(id) && !added.has(id))
        .map((child) => {
          const edit = edits.get(child.id);
          return edit ? applyDelta(child, edit) : child;
        }),
      ...(delta.add ?? []),
    ];
    if (delta.order) children = arranged(children, delta.order);
    node = { ...node, children };
  }
  return node as Node;
}

type Parts = Omit<NodeDelta, "edit" | "remove">;

/** Each layer's own changes by its ID, and every layer the delta hides, wherever they sat. */
function partsById(
  delta: NodeDelta,
  key: string,
  parts: Map<string, Parts>,
  removed: Set<string>,
): void {
  const { edit, remove, ...own } = delta;
  if (Object.keys(own).length) parts.set(key, own);
  for (const id of remove ?? []) removed.add(id);
  for (const item of edit ?? []) partsById(item.delta, item.id, parts, removed);
}

function rebuilt(
  node: Node,
  own: Parts | undefined,
  parts: ReadonlyMap<string, Parts>,
  removed: ReadonlySet<string>,
): NodeDelta {
  if (own?.replace) return own;
  const kids = node.children ?? [];
  const remove = kids.filter(({ id }) => removed.has(id)).map(({ id }) => id);
  const edit = kids
    .filter(({ id }) => !removed.has(id))
    .map((child) => ({ id: child.id, delta: rebuilt(child, parts.get(child.id), parts, removed) }))
    .filter(({ delta }) => Object.keys(delta).length);
  return { ...own, ...(remove.length && { remove }), ...(edit.length && { edit }) };
}

/**
 * Re-home a state's changes on a new Default by stable layer ID: a layer Default moved
 * keeps its overrides, and only changes for layers no longer in Default are dropped.
 */
export function pruneDelta(base: Node, delta: NodeDelta): NodeDelta {
  if (delta.replace) return delta;
  const parts = new Map<string, Parts>();
  const removed = new Set<string>();
  // The screen's own changes stay on the root even if its ID changed.
  const { edit, remove, ...own } = delta;
  partsById({ ...(edit && { edit }), ...(remove && { remove }) }, base.id, parts, removed);
  return rebuilt(base, Object.keys(own).length ? own : undefined, parts, removed);
}

const drawn = new WeakMap<Node, WeakMap<NodeDelta, Node>>();

export function stateTree(screen: Screen, state?: string): Node {
  if (state === undefined || state === "default") return screen.root;
  const found: ScreenState | undefined = screen.states?.find((item) => item.id === state);
  if (!found) return screen.root;
  let cache = drawn.get(screen.root);
  if (!cache) {
    cache = new WeakMap();
    drawn.set(screen.root, cache);
  }
  const hit = cache.get(found.delta);
  if (hit) return hit;
  const tree = applyDelta(screen.root, found.delta);
  cache.set(found.delta, tree);
  return tree;
}

export function findNode(tree: Node, id: string): Node | undefined {
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
}

export function findParent(tree: Node, id: string): Node | undefined {
  for (const child of tree.children ?? []) {
    if (child.id === id) return tree;
    const parent = findParent(child, id);
    if (parent) return parent;
  }
}

export function pathTo(tree: Node, id: string): readonly Node[] | undefined {
  if (tree.id === id) return [tree];
  for (const child of tree.children ?? []) {
    const path = pathTo(child, id);
    if (path) return [tree, ...path];
  }
}

export function countNodes(tree: Node): number {
  return 1 + (tree.children ?? []).reduce((sum, child) => sum + countNodes(child), 0);
}

/** Replace one layer (by ID) with the result of `change`, keeping every other object. */
export function updateNode(tree: Node, id: string, change: (node: Node) => Node | undefined): Node {
  if (tree.id === id) return change(tree) ?? tree;
  const kids = tree.children;
  if (!kids) return tree;
  let changed = false;
  const children: Node[] = [];
  for (const child of kids) {
    if (child.id === id) {
      const next = change(child);
      if (next !== child) changed = true;
      if (next) children.push(next);
      continue;
    }
    const next = updateNode(child, id, change);
    if (next !== child) changed = true;
    children.push(next);
  }
  return changed ? { ...tree, children } : tree;
}

/** The reference picture for one state in one mode, with the key it is pinned by (what was
 * declared about it is kept by the same key): "state/mode", then "state", then the screen's own
 * for Default. */
export function refPin(
  screen: Screen,
  state: string | undefined,
  mode: string,
): { readonly asset: string; readonly key: string } | undefined {
  const key = state ?? "default";
  const both = `${key}/${mode}`;
  const asset = screen.refs?.[both];
  if (asset) return { asset, key: both };
  const own = screen.refs?.[key] ?? (key === "default" ? screen.ref : undefined);
  return own ? { asset: own, key } : undefined;
}

/** The reference picture for one state in one mode. */
export const refFor = (screen: Screen, state: string | undefined, mode: string) =>
  refPin(screen, state, mode)?.asset;
