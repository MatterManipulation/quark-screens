// Components: one pure expansion turns every instance into a plain tree, so the board,
// Try it, look, the card and `read` all draw the same thing. Inner layers get IDs
// `${instance}/${inner}`: unique in the screen, pickable, and stable across edits.
import { effectiveComponents } from "./library-view.js";
import { unwrapped } from "./passed.js";
import { joinRuns } from "./runs.js";
import { applyDelta, stateTree, updateNode } from "./states.js";
import type {
  Components,
  DesignFile,
  Node,
  Override,
  Prop,
  PropValue,
  RunValue,
  Screen,
} from "./types.js";

export const componentLimits = {
  /** Instances inside components inside components… */
  nesting: 8,
  /** Layers one screen may draw once every instance is expanded. */
  drawn: 8000,
} as const;

/** Fields an instance keeps for itself; every other field is a box field that wins over the root. */
const instanceOnly = new Set(["id", "type", "of", "props", "over", "children"]);

type Walk = {
  readonly components: Components;
  readonly drawn: DrawnWith;
  readonly stack: string[];
  left: number;
  readonly problems: string[];
  /** Instances refused so far; the deepest nesting reached; the components used, in order. */
  refused: number;
  deepest: number;
  readonly used: string[];
};

/** A tree drawn, with the components that made it what it is. */
type Drawn = { readonly tree: Node; readonly uses: ReadonlySet<string> };
/** An instance drawn whole, with what else decides whether it would draw the same elsewhere. */
type DrawnInstance = Drawn & { readonly layers: number; readonly depth: number };

export const innerId = (instance: string, inner: string) => `${instance}/${inner}`;

/** The value an instance gives a property: its own, else the property's default. */
export function propValue(instance: Node, name: string, prop: Prop): PropValue | undefined {
  if (prop.kind === "slot") return undefined;
  const own = instance.props?.[name];
  if (prop.kind === "toggle") return typeof own === "boolean" ? own : prop.default;
  if (prop.kind === "number")
    return typeof own === "number" && Number.isFinite(own) && own >= prop.min && own <= prop.max
      ? own
      : prop.default;
  if (prop.kind === "variant")
    return typeof own === "string" && prop.options.includes(own) ? own : prop.default;
  return typeof own === "string" ? own : prop.default;
}

const isRunValue = (value: unknown): value is RunValue =>
  typeof value === "string" ||
  (typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { text?: unknown }).text === "string");

/** Field values laid over a layer; null takes a field away. */
export function withFields(node: Node, fields: Override | Readonly<Record<string, unknown>>): Node {
  const next: Record<string, unknown> = { ...node };
  for (const [key, value] of Object.entries(fields)) {
    if (key === "id" || key === "type" || key === "children") continue;
    if (value === null || value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as Node;
}

/** Component-instance override: keeps styled runs and plain text in step without touching breakpoints. */
function withOverride(node: Node, fields: Override): Node {
  const next: Record<string, unknown> = { ...withFields(node, fields) };
  if (
    "runs" in fields &&
    !("text" in fields) &&
    Array.isArray(next.runs) &&
    next.runs.length &&
    next.runs.every(isRunValue)
  )
    next.text = joinRuns(next.runs);
  else if ("text" in fields && !("runs" in fields) && typeof next.text === "string")
    delete next.runs;
  return next as Node;
}

/** Shallow-merge one motion param key/value into a canvas layer's `params`. */
function withCanvasParam(layer: Node, key: string, value: PropValue): Node {
  const existing =
    typeof layer.params === "object" && layer.params !== null && !Array.isArray(layer.params)
      ? (layer.params as Readonly<Record<string, PropValue>>)
      : undefined;
  return { ...layer, params: { ...existing, [key]: value } };
}

/** The component's root with the instance's variants, texts, icons, toggles and numbers applied (IDs unprefixed). */
export function propsApplied(root: Node, instance: Node, props: Components[string]["props"]) {
  let tree = root;
  const entries = Object.entries(props ?? {});
  // Pass 1: apply ALL variant deltas first so no later delta can wipe an earlier canvas param binding.
  for (const [name, prop] of entries) {
    if (prop.kind !== "variant") continue;
    const chosen = String(propValue(instance, name, prop));
    const delta = prop.deltas?.[chosen];
    if (delta) tree = applyDelta(tree, delta);
  }
  // Pass 2: apply direct layer bindings (variant.layer -> canvas.params, text, icon, toggle, number).
  for (const [name, prop] of entries) {
    if (prop.kind === "variant") {
      if (prop.layer !== undefined) {
        const chosen = String(propValue(instance, name, prop));
        tree = updateNode(tree, prop.layer, (layer) =>
          layer.type === "canvas" ? withCanvasParam(layer, name, chosen) : layer,
        );
      }
    } else if (prop.kind === "text") {
      const text = String(propValue(instance, name, prop));
      tree = updateNode(tree, prop.layer, (layer) => ({ ...layer, text }));
    } else if (prop.kind === "icon") {
      const icon = String(propValue(instance, name, prop));
      tree = updateNode(tree, prop.layer, (layer) => ({ ...layer, icon }));
    } else if (prop.kind === "toggle") {
      const shown = propValue(instance, name, prop) === true;
      tree = updateNode(tree, prop.layer, (layer) =>
        layer.type === "canvas"
          ? withCanvasParam(layer, name, shown)
          : shown
            ? withFields(layer, { hidden: null })
            : { ...layer, hidden: true },
      );
    } else if (prop.kind === "number") {
      const num = Number(propValue(instance, name, prop));
      tree = updateNode(tree, prop.layer, (layer) =>
        layer.type === "canvas" ? withCanvasParam(layer, name, num) : layer,
      );
    }
  }
  return tree;
}

function prefixed(node: Node, prefix: string, isRoot: boolean): Node {
  const id = isRoot ? prefix : innerId(prefix, node.id);
  const children = node.children?.map((child) => prefixed(child, prefix, false));
  return { ...node, id, ...(children && { children }) };
}

function ownFields(instance: Node): Record<string, unknown> {
  return Object.fromEntries(Object.entries(instance).filter(([key]) => !instanceOnly.has(key)));
}

/** What an instance draws when it can't be expanded: an empty box with its own fields. */
function placeholder(instance: Node): Node {
  return { ...ownFields(instance), id: instance.id, type: "frame" } as Node;
}

function walk(node: Node, ctx: Walk): Node {
  if (node.type === "instance") return expandInstance(node, ctx);
  ctx.left -= 1;
  const kids = node.children;
  if (!kids) return node;
  let changed = false;
  const children = kids.map((child) => {
    const next = walk(child, ctx);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, children } : node;
}

type DrawnWith = {
  /** Held weakly: a set nobody has any more gives up its place, and what it drew, at the next ask. */
  readonly components: WeakRef<Components>;
  readonly trees: WeakMap<Node, Drawn>;
  readonly instances: WeakMap<Node, DrawnInstance>;
};

/**
 * Sets of components whose drawings are kept. What a set drew is many times its size, and Undo
 * alone holds a hundred old designs with theirs, so all but the last few asked for let go. Twelve
 * leave room for ten designs edited in turn, each finding its own again.
 */
const setsKept = 12;
/** The last asked for first. */
let kept: readonly DrawnWith[] = [];

const nothingYet = (components: Components): DrawnWith => ({
  components: new WeakRef(components),
  trees: new WeakMap(),
  instances: new WeakMap(),
});

const none: Components = {};
/**
 * What checks drew with the set checked last, for the draw that follows an edit. A check draws a
 * whole design, much of it only for itself, so it takes no place: a design nobody draws keeps this
 * no longer than until another is checked.
 */
let checked = nothingYet(none);

function drawnWith(components: Components): DrawnWith {
  const own = kept.find((one) => one.components.deref() === components) ?? nothingYet(components);
  const others = kept.filter((one) => one !== own && one.components.deref());
  kept = [own, ...others].slice(0, setsKept);
  return own;
}

/** What `node` drew with these components, or with a set that has the same ones where it uses any. */
function drawnBefore<T extends Drawn>(
  node: Node,
  { components, drawn }: Pick<Walk, "components" | "drawn">,
  of: (set: DrawnWith) => WeakMap<Node, T>,
): T | undefined {
  const own = of(drawn);
  const known = own.get(node);
  if (known) return known;
  for (const set of [checked, ...kept]) {
    const before = of(set).get(node);
    const others = before && set.components.deref();
    if (!others || [...before.uses].some((id) => others[id] !== components[id])) continue;
    own.set(node, before);
    return before;
  }
}

/** An instance expands once for the components it uses: states, checks and edits share the rest. */
function expandInstance(instance: Node, ctx: Walk): Node {
  const { length: nested } = ctx.stack;
  const known = drawnBefore(instance, ctx, (set) => set.instances);
  if (
    known &&
    ctx.left > known.layers &&
    nested + known.depth <= componentLimits.nesting &&
    !ctx.stack.some((id) => known.uses.has(id))
  ) {
    ctx.left -= known.layers;
    ctx.deepest = Math.max(ctx.deepest, nested + known.depth);
    ctx.used.push(...known.uses);
    return known.tree;
  }
  const { left, refused, deepest } = ctx;
  const from = ctx.used.length;
  ctx.deepest = nested;
  const tree = expandAnew(instance, ctx);
  if (ctx.refused === refused)
    ctx.drawn.instances.set(instance, {
      tree,
      layers: left - ctx.left,
      depth: ctx.deepest - nested,
      uses: new Set(ctx.used.slice(from)),
    });
  ctx.deepest = Math.max(ctx.deepest, deepest);
  return tree;
}

function expandAnew(instance: Node, ctx: Walk): Node {
  const of = String(instance.of ?? "");
  const component = ctx.components[of];
  // Also when it is refused: with another component there, it would draw something else.
  ctx.used.push(of);
  const refuse = (problem: string) => {
    ctx.refused += 1;
    if (!ctx.problems.includes(problem)) ctx.problems.push(problem);
    return placeholder(instance);
  };
  if (!component) return refuse(`of: component ${of} isn't in the file.`);
  if (ctx.stack.includes(of)) return refuse(`of: ${[...ctx.stack, of].join(" → ")} uses itself.`);
  if (ctx.stack.length >= componentLimits.nesting)
    return refuse(`of: components nest deeper than ${componentLimits.nesting} levels.`);
  if (ctx.left <= 0)
    return refuse(`Instances draw more than ${componentLimits.drawn} layers here.`);
  ctx.stack.push(of);
  ctx.deepest = Math.max(ctx.deepest, ctx.stack.length);
  let tree = walk(propsApplied(component.root, instance, component.props), ctx);
  ctx.stack.pop();
  for (const [key, fields] of Object.entries(instance.over ?? {}))
    tree = updateNode(tree, key, (layer) => withOverride(layer, fields));
  tree = prefixed(tree, instance.id, true);
  const slot = Object.values(component.props ?? {}).find((prop) => prop.kind === "slot");
  if (slot && instance.children !== undefined) {
    // Slot content is the screen's own layers: it keeps its IDs.
    const content = instance.children.map((child) => walk(child, ctx));
    // A slot on the component's root fills the instance itself.
    const target =
      slot.layer === component.root.id ? instance.id : innerId(instance.id, slot.layer);
    tree = updateNode(tree, target, (layer) => ({
      ...layer,
      children: content,
    }));
  }
  return { ...tree, ...ownFields(instance), id: instance.id } as Node;
}

function expandWhole(tree: Node, set: Pick<Walk, "components" | "drawn">) {
  const ctx: Walk = {
    ...set,
    stack: [],
    left: componentLimits.drawn,
    problems: [],
    refused: 0,
    deepest: 0,
    used: [],
  };
  const drawn = walk(tree, ctx);
  return { tree: drawn, uses: new Set(ctx.used), problems: ctx.problems };
}

/** Every instance in `tree` drawn as plain layers, with what kept any from expanding. */
export function expandChecked(
  tree: Node,
  components: Components = none,
): { readonly tree: Node; readonly problems: readonly string[] } {
  // A check's set is wrapped to note what is looked up. Drawing goes by the file's own, whose
  // drawings it shares; then each component used, drawn now or before, is looked up as the check.
  const own = unwrapped(components);
  if (checked.components.deref() !== own) checked = nothingYet(own);
  const drawn = expandWhole(tree, { components: own, drawn: checked });
  if (own !== components) for (const id of drawn.uses) Reflect.get(components, id);
  return drawn;
}

/** Every instance in `tree` drawn as plain layers (memoised while its set is one of the last few). */
export function expandTree(tree: Node, components: Components = none): Node {
  const set = { components, drawn: drawnWith(components) };
  const known = drawnBefore(tree, set, (own) => own.trees);
  if (known) return known.tree;
  const { tree: drawn, uses } = expandWhole(tree, set);
  set.drawn.trees.set(tree, { tree: drawn, uses });
  return drawn;
}

/** The tree a screen draws in a state: the one place every viewer gets it. */
export function drawnTree(
  file: Pick<DesignFile, "components" | "libraries">,
  screen: Screen,
  state?: string,
) {
  return expandTree(stateTree(screen, state), effectiveComponents(file));
}

/** The instance that owns an inner layer ID (`dock/label` → `dock`), or undefined for a plain ID. */
export function ownerOf(
  id: string,
): { readonly instance: string; readonly inner: string } | undefined {
  const cut = id.indexOf("/");
  return cut > 0 ? { instance: id.slice(0, cut), inner: id.slice(cut + 1) } : undefined;
}

/** Every component an instance anywhere in `value` (a tree, a delta) points at, or a change sets it to. */
export function usedComponents(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) usedComponents(item, into);
  else if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    // A layer has an ID: values called `type` and `of` (a canvas's `params`) are no instance.
    const instance = record.type === "instance" && typeof record.id === "string";
    if (instance && typeof record.of === "string") into.add(record.of);
    const set = record.set as { readonly of?: unknown } | null | undefined;
    if (typeof set === "object" && set !== null && typeof set.of === "string") into.add(set.of);
    for (const [key, item] of Object.entries(record))
      if (!(instance && (key === "over" || key === "props"))) usedComponents(item, into);
  }
  return into;
}

/** Components whose definition differs between two files (added, removed or changed). */
export function changedComponents(
  before: Pick<DesignFile, "components"> | undefined,
  after: Pick<DesignFile, "components">,
): Set<string> {
  const ids = new Set([
    ...Object.keys(before?.components ?? {}),
    ...Object.keys(after.components ?? {}),
  ]);
  return new Set(
    [...ids].filter(
      (id) =>
        before?.components?.[id] !== after.components?.[id] &&
        JSON.stringify(before?.components?.[id]) !== JSON.stringify(after.components?.[id]),
    ),
  );
}

/** Screens that draw any of `ids`, through other components too, in Default or any state. */
export function screensUsing(file: DesignFile, ids: ReadonlySet<string>): Set<string> {
  if (!ids.size) return new Set();
  const reach = new Set(ids);
  // A variant's differences by themselves: a property or option may be called "over" or "props".
  const components = Object.entries(file.components ?? {}).map(([id, { root, props }]) => {
    const deltas = Object.values(props ?? {}).flatMap((prop) =>
      prop.kind === "variant" ? Object.values(prop.deltas ?? {}) : [],
    );
    return [id, usedComponents([root, deltas])] as const;
  });
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, uses] of components)
      if (!reach.has(id) && [...uses].some((used) => reach.has(used))) {
        reach.add(id);
        grew = true;
      }
  }
  const screens = new Set<string>();
  for (const page of file.pages)
    for (const screen of page.screens)
      if ([...usedComponents([screen.root, screen.states])].some((used) => reach.has(used)))
        screens.add(screen.id);
  return screens;
}
