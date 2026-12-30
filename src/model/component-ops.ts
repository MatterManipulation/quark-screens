// Edit ops for components, and `set` on a layer inside an instance (an override).
// Each op is a pure step of applyOps: it returns a new file or fails the whole batch.

import { withIds } from "./auto-ids.js";
import { propsProblem } from "./component-check.js";
import {
  drawnTree,
  expandTree,
  innerId,
  ownerOf,
  screensUsing,
  usedComponents,
} from "./components.js";
import { allScreens, fail, replaceScreen, screenById, setFields } from "./edit.js";
import { rootWithId } from "./edit-parts.js";
import { componentProvenance, effectiveComponents } from "./library-view.js";
import { diffNode, findNode, stateTree, updateNode } from "./states.js";
import type { Components, DesignFile, Link, Node, Override, Prop, Screen } from "./types.js";
import { idPattern, normalizeNode } from "./validate.js";
import { homeVariants } from "./variant-deltas.js";

export type ComponentOp =
  | {
      readonly op: "component";
      readonly id: string;
      readonly name?: string;
      readonly root?: unknown;
      readonly props?: Readonly<Record<string, Prop>> | null;
    }
  | { readonly op: "remove_component"; readonly id: string }
  | {
      readonly op: "make_component";
      readonly screen: string;
      readonly layer: string;
      readonly id: string;
      readonly name?: string;
    }
  | { readonly op: "detach"; readonly screen: string; readonly layer: string };

type Touch = (screen: string, state?: string) => void;

/** Fields that place a layer in its parent: they stay with the instance, not the component. */
const placement = [
  "margin",
  "top",
  "right",
  "bottom",
  "left",
  "sticky",
  "self",
  "grow",
  "shrink",
  "hidden",
];

const empty = (value: object | undefined) => !value || Object.keys(value).length === 0;

/** Where a component is used: a screen layer, or another component. */
function firstUse(file: DesignFile, id: string): string | undefined {
  const find = (node: Node): Node | undefined =>
    node.type === "instance" && node.of === id
      ? node
      : (node.children ?? []).map(find).find((found) => found !== undefined);
  for (const screen of allScreens(file))
    for (const state of [undefined, ...(screen.states ?? []).map((item) => item.id)]) {
      const found = find(stateTree(screen, state));
      if (found) return `${screen.name} (${found.id})`;
    }
  for (const [other, component] of Object.entries(file.components ?? {}))
    if (other !== id && usedComponents([component.root, component.props]).has(id))
      return `component ${component.name}`;
}

function putComponent(
  file: DesignFile,
  op: Extract<ComponentOp, { op: "component" }>,
  notes?: string[],
) {
  if (!idPattern.test(op.id)) fail("component", "id: use letters, digits, - or _.");
  const existing = file.components?.[op.id];
  if (!existing && op.root === undefined)
    fail("component", "root: give the component's root frame.");
  const root =
    op.root === undefined
      ? (existing?.root as Node)
      : (withIds(rootWithId(op.root), new Set()) as Node);
  const given = op.props === undefined ? existing?.props : (op.props ?? undefined);
  const name = op.name ?? existing?.name ?? op.id;
  // Deltas already kept were checked when their props came; only props sent now are homed.
  const homed = op.props === undefined ? { props: given } : homeVariants(given, root, name);
  if (homed.problem) fail(`components/${op.id}`, homed.problem);
  const props = homed.props;
  const problem = propsProblem(props, root);
  if (problem) fail(`components/${op.id}`, problem);
  const kept = Object.keys(op.props === undefined && op.root !== undefined ? (props ?? {}) : {});
  if (kept.length)
    notes?.push(
      `${name} keeps its props ${kept.join(", ")}: send props without one to remove it, or props: null for none.`,
    );
  return {
    ...file,
    components: {
      ...file.components,
      [op.id]: {
        name,
        root,
        ...(props && { props }),
        ...(existing?.kit && { kit: existing.kit }),
      },
    },
  };
}

/** A state's version of a layer as overrides on the instance that replaces it, or why it can't be. */
function asOverrides(base: Node, now: Node, at: string, state: string) {
  const own: Record<string, unknown> = {};
  const over: Record<string, Override> = {};
  const structural = () =>
    fail(
      at,
      `state ${state} adds, removes or reorders layers inside ${base.id}; make the component from Default's layers only.`,
    );
  const visit = (a: Node, b: Node, isRoot: boolean) => {
    if (a.id !== b.id || a.type !== b.type) structural();
    const changed: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (key === "id" || key === "type" || key === "children") continue;
      const before = (a as Record<string, unknown>)[key];
      const after = (b as Record<string, unknown>)[key];
      if (JSON.stringify(before) !== JSON.stringify(after)) changed[key] = after ?? null;
    }
    if (isRoot) {
      if (Object.values(changed).includes(null)) structural();
      Object.assign(own, changed);
    } else if (!empty(changed)) over[a.id] = changed as Override;
    const kids = a.children ?? [];
    const next = b.children ?? [];
    if (kids.length !== next.length) structural();
    for (const [index, child] of kids.entries()) visit(child, next[index] as Node, false);
  };
  visit(base, now, true);
  return { own, over };
}

function rewriteLinks(
  file: DesignFile,
  screen: string,
  rename: (layer: string) => string | undefined,
) {
  if (!file.links?.length) return file;
  const links = file.links.map((link): Link => {
    const to = link.from.screen === screen && link.from.layer ? rename(link.from.layer) : undefined;
    return to ? { ...link, from: { ...link.from, layer: to } } : link;
  });
  return { ...file, links };
}

/** Rebuild every state of a screen over a new Default, each from its own new tree. */
function restated(
  screen: Screen,
  root: Node,
  treeFor: (state: string, tree: Node) => Node,
): Screen {
  const states = screen.states?.map((state) => ({
    ...state,
    delta: diffNode(root, treeFor(state.name, stateTree(screen, state.id))),
  }));
  return { ...screen, root, ...(states && { states }) };
}

function makeComponent(
  file: DesignFile,
  op: Extract<ComponentOp, { op: "make_component" }>,
  touch: Touch,
) {
  const at = `screens/${op.screen}/${op.layer}`;
  const screen =
    screenById(file, op.screen) ??
    fail(`screens/${op.screen}`, `screen: ${op.screen} isn't in the file.`);
  if (!idPattern.test(op.id)) fail("make_component", "id: use letters, digits, - or _.");
  if (file.components?.[op.id])
    fail(
      "make_component",
      `id: component ${op.id} exists; pick another id, or change it with op component.`,
    );
  if (op.layer === screen.root.id)
    fail(at, "layer: the screen's root stays a screen; pick a frame inside it.");
  const layer =
    findNode(screen.root, op.layer) ??
    fail(at, `layer: ${op.layer} isn't a layer of ${screen.name}.`);
  if (layer.type !== "frame")
    fail(at, `layer: ${op.layer} is a ${layer.type}; a component is made from a frame.`);
  const kept = Object.fromEntries(
    placement
      .filter((key) => key in layer)
      .map((key) => [key, (layer as Record<string, unknown>)[key]]),
  );
  const rootFields = Object.fromEntries(
    Object.entries(layer).filter(([key]) => !placement.includes(key)),
  );
  const instance = { ...kept, id: layer.id, type: "instance", of: op.id } as Node;
  const root = updateNode(screen.root, layer.id, () => instance);
  const inner = new Set<string>();
  const gather = (node: Node) => {
    if (node !== layer) inner.add(node.id);
    for (const child of node.children ?? []) gather(child);
  };
  gather(layer);
  for (const state of screen.states ?? []) touch(op.screen, state.id);
  touch(op.screen);
  const next = replaceScreen(file, op.screen, (current) =>
    restated(current, root, (state, tree) => {
      const now = findNode(tree, layer.id);
      if (!now) return tree;
      const { own, over } = asOverrides(layer, now, at, state);
      return updateNode(
        tree,
        layer.id,
        () => ({ ...instance, ...own, ...(!empty(over) && { over }) }) as Node,
      );
    }),
  );
  return rewriteLinks(
    {
      ...next,
      components: {
        ...file.components,
        [op.id]: {
          name: op.name ?? String(layer.name ?? op.id),
          root: rootFields as Node,
        },
      },
    },
    op.screen,
    (id) => (inner.has(id) ? innerId(layer.id, id) : undefined),
  );
}

function detach(file: DesignFile, op: Extract<ComponentOp, { op: "detach" }>, touch: Touch) {
  const at = `screens/${op.screen}/${op.layer}`;
  const screen =
    screenById(file, op.screen) ??
    fail(`screens/${op.screen}`, `screen: ${op.screen} isn't in the file.`);
  const instance = findNode(screen.root, op.layer);
  if (instance?.type !== "instance")
    fail(at, `layer: ${op.layer} isn't an instance in ${screen.name}'s Default.`);
  const taken = new Set<string>();
  const gather = (node: Node) => {
    if (!ownerOf(node.id)) taken.add(node.id);
    for (const child of node.children ?? []) gather(child);
  };
  gather(screen.root);
  for (const state of screen.states ?? []) gather(stateTree(screen, state.id));
  const fresh = new Map<string, string>();
  const rename = (node: Node): Node => {
    let id = fresh.get(node.id) ?? node.id;
    if (ownerOf(node.id) && !fresh.has(node.id)) {
      const stem = node.id.slice(node.id.lastIndexOf("/") + 1);
      id = stem;
      for (let n = 2; taken.has(id); n++) id = `${stem}-${n}`;
      taken.add(id);
      fresh.set(node.id, id);
    }
    const children = node.children?.map(rename);
    return { ...node, id, ...(children && { children }) };
  };
  const plain = (node: Node) => rename(expandTree(node, effectiveComponents(file)));
  const root = updateNode(screen.root, op.layer, (node) => plain(node));
  for (const state of screen.states ?? []) touch(op.screen, state.id);
  touch(op.screen);
  const next = replaceScreen(file, op.screen, (current) =>
    restated(current, root, (_state, tree) => {
      const node = findNode(tree, op.layer);
      return node?.type === "instance" ? updateNode(tree, op.layer, () => plain(node)) : tree;
    }),
  );
  return rewriteLinks(next, op.screen, (id) => fresh.get(id));
}

export function applyComponentOp(
  file: DesignFile,
  op: ComponentOp,
  touch: Touch,
  notes?: string[],
): DesignFile {
  switch (op.op) {
    case "component":
      return putComponent(file, op, notes);
    case "remove_component": {
      if (componentProvenance(file, op.id)?.kind === "library")
        fail(
          "remove_component",
          `id: ${op.id} comes from a linked library; unlink_library removes it.`,
        );
      const component =
        file.components?.[op.id] ??
        fail("remove_component", `id: component ${op.id} isn't in the file.`);
      const use = firstUse(file, op.id);
      if (use)
        fail(
          "remove_component",
          `id: ${component.name} is used on ${use}; detach or remove its instances first.`,
        );
      const { [op.id]: _gone, ...components } = file.components ?? {};
      return { ...file, components };
    }
    case "make_component":
      return makeComponent(file, op, touch);
    case "detach":
      return detach(file, op, touch);
  }
}

/**
 * After a component changes, links pressed from layers its instances no longer draw go,
 * in Default and every state, and the note names each so the agent can link it again.
 */
export function dropStrandedLinks(
  before: DesignFile,
  after: DesignFile,
  notes: string[],
): DesignFile {
  if (before.components === after.components || !after.links?.length) return after;
  const drawsLayer = (doc: DesignFile, link: Link) => {
    const screen = screenById(doc, link.from.screen);
    if (!screen || !link.from.layer) return true;
    if (link.from.state && !screen.states?.some((state) => state.id === link.from.state))
      return true;
    return findNode(drawnTree(doc, screen, link.from.state), link.from.layer) !== undefined;
  };
  // Only screens that draw a changed component can draw differently.
  const components = effectiveComponents(after) ?? {};
  const old = effectiveComponents(before) ?? {};
  const changed = Object.keys({ ...old, ...components }).filter((id) => old[id] !== components[id]);
  const redrawn = screensUsing({ ...after, components }, new Set(changed));
  const gone = new Set(
    after.links.filter(
      (link) =>
        ownerOf(link.from.layer ?? "") &&
        redrawn.has(link.from.screen) &&
        drawsLayer(before, link) &&
        !drawsLayer(after, link),
    ),
  );
  if (!gone.size) return after;
  const named = [...gone].map((link) => {
    const screen = screenById(after, link.from.screen);
    const state = screen?.states?.find((item) => item.id === link.from.state)?.name;
    return `${link.from.layer} on ${screen?.name ?? link.from.screen}${state ? ` (${state})` : ""}`;
  });
  notes.push(
    `Removed ${gone.size === 1 ? "the link" : "links"} from ${[...new Set(named)].join(", ")}: the component no longer draws ${gone.size === 1 ? "that layer" : "those layers"}. Link again from a layer it draws.`,
  );
  return { ...after, links: after.links.filter((link) => !gone.has(link)) };
}

/** A hint for an op that can't reach inside an instance. */
export function insideHint(id: string): string {
  const owner = ownerOf(id);
  return owner
    ? ` It's inside instance ${owner.instance}: set its fields (an override), or detach ${owner.instance} first.`
    : "";
}

/**
 * New words on a styled layer inside an instance: the runs setFields made to follow them are
 * kept beside the words, so the instance draws them styled; none left means the words are plain.
 */
function withRunsFollowing(
  before: Node,
  after: Node,
  given: Record<string, unknown>,
): Record<string, unknown> {
  if (Object.hasOwn(given, "runs") || !Object.hasOwn(given, "text")) return given;
  if (!Array.isArray(before.runs)) return given;
  const runs = after.runs;
  if (JSON.stringify(runs) === JSON.stringify(before.runs)) return given;
  return { ...given, runs: runs ?? null };
}

/**
 * `set` on `instance/inner`: a field bound to a property writes the instance's props,
 * any other field its overrides. null puts the component's own value back.
 */
export function setInner(
  tree: Node,
  id: string,
  fields: Readonly<Record<string, unknown>>,
  components: Components | undefined,
  at: string,
): Node {
  const owner = ownerOf(id);
  const instance = owner && findNode(tree, owner.instance);
  if (!owner || instance?.type !== "instance")
    return fail(at, `layers: ${id} isn't a layer here. Read the screen for layer IDs.`);
  const component =
    components?.[String(instance.of)] ??
    fail(at, `of: component ${String(instance.of)} isn't in the file.`);
  const target = findNode(expandTree(instance, components), id);
  if (!target || target.id === instance.id)
    fail(at, `layers: ${owner.inner} isn't a layer inside ${component.name}.`);
  const after = setFields(target as Node, fields, at);
  const normalized = withRunsFollowing(
    target as Node,
    after,
    normalizeNode({ id: "x", type: (target as Node).type, ...fields }) as Record<string, unknown>,
  );
  const props: Record<string, unknown> = { ...instance.props };
  const over: Record<string, Record<string, unknown>> = { ...instance.over };
  for (const [key, value] of Object.entries(normalized)) {
    if (key === "id" || key === "type") continue;
    const bound = Object.entries(component.props ?? {}).find(
      ([, prop]) =>
        "layer" in prop &&
        prop.layer === owner.inner &&
        ((prop.kind === "text" && key === "text") ||
          (prop.kind === "icon" && key === "icon") ||
          (prop.kind === "toggle" && key === "hidden")),
    );
    if (bound) {
      const [name, prop] = bound;
      if (value === null) delete props[name];
      else props[name] = prop.kind === "toggle" ? value !== true : value;
      continue;
    }
    const layer = { ...over[owner.inner] };
    if (value === null) delete layer[key];
    else layer[key] = value;
    if (empty(layer)) delete over[owner.inner];
    else over[owner.inner] = layer;
  }
  return updateNode(tree, instance.id, (node) => {
    const { props: _p, over: _o, ...rest } = node;
    return { ...rest, ...(!empty(props) && { props }), ...(!empty(over) && { over }) } as Node;
  });
}
