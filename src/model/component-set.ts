// `set` with `component` in place of `screen`: fields on layers inside a component, without
// sending its whole tree again. Every instance draws the change; the note names what changed.

import { setInner } from "./component-ops.js";
import { ownerOf, screensUsing } from "./components.js";
import { screenById, setFields } from "./edit.js";
import { componentProvenance, effectiveComponents } from "./library-view.js";
import type { Op } from "./op-types.js";
import { findNode, stateTree, updateNode } from "./states.js";
import type { Component, DesignFile, Node, Prop } from "./types.js";

type Fail = (at: string, message: string) => never;

/** Every layer ID in a component's tree, for the answer when one is wrong. */
function layerIds(node: Node, into: string[] = []): string[] {
  into.push(node.id);
  for (const child of node.children ?? []) layerIds(child, into);
  return into;
}

/** The new file for a `set` on a component's layers; undefined when the op is anything else. */
export function applyComponentSet(
  file: DesignFile,
  op: Op,
  notes: string[],
  fail: Fail,
): DesignFile | undefined {
  if (op.op !== "set") return undefined;
  const id = op.component;
  if (id === undefined) {
    if (op.screen === undefined)
      fail("set", "screen: name the screen, or component for layers inside a component.");
    return undefined;
  }
  if (op.screen !== undefined)
    fail("set", "give screen or component, not both: a screen's instance takes overrides.");
  if (op.state !== undefined || op.at !== undefined)
    fail(
      "set",
      `${op.state !== undefined ? "state" : "at"}: a component's layers have no states or widths here; use its variants (op component, props).`,
    );
  if (componentProvenance(file, id)?.kind === "library")
    fail(
      "set",
      `component: ${id} comes from a linked library; change it there, or copy it into this file first.`,
    );
  const component =
    file.components?.[id] ??
    fail("set", `component: ${id} isn't in the file. Read outline for component IDs.`);
  if (!op.layers.length) fail("set", "layers: name at least one layer.");
  let root = component.root;
  let props = component.props;
  for (const layer of op.layers) {
    const where = `components/${id}/${layer}`;
    if (ownerOf(layer)) {
      root = setInner(root, layer, op.fields, effectiveComponents(file), where);
      continue;
    }
    if (!findNode(root, layer)) {
      const known = layerIds(root);
      fail(
        `components/${id}`,
        `layers: ${layer} isn't a layer of ${component.name} (${known.slice(0, 12).join(", ")}${known.length > 12 ? ", …" : ""}).`,
      );
    }
    root = updateNode(root, layer, (node) => setFields(node, op.fields, where));
    // The words as the layer keeps them (normalized), so the default and the layer agree.
    const kept = findNode(root, layer);
    props = withBoundDefaults(props, layer, {
      ...op.fields,
      ...(typeof op.fields.text === "string" && { text: kept?.text }),
    });
  }
  const changed = { ...component, root, ...(props && { props }) };
  const next = { ...file, components: { ...file.components, [id]: changed } };
  notes.push(setNote(next, id, op.layers, Object.keys(op.fields)));
  const kept = keptOwn(next, id, component.props, props);
  if (kept) notes.push(kept);
  return next;
}

/**
 * A layer bound to a text or toggle property draws the property's value, so setting its text
 * (or hidden) sets the property's default: every instance without a value of its own follows.
 */
function withBoundDefaults(
  props: Component["props"],
  layer: string,
  fields: Readonly<Record<string, unknown>>,
): Component["props"] {
  if (!props) return props;
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(props).map(([name, prop]): [string, Prop] => {
      if (!("layer" in prop) || prop.layer !== layer) return [name, prop];
      if (prop.kind === "text" && typeof fields.text === "string" && fields.text !== prop.default) {
        changed = true;
        return [name, { ...prop, default: fields.text }];
      }
      if (prop.kind === "icon" && typeof fields.icon === "string" && fields.icon !== prop.default) {
        changed = true;
        return [name, { ...prop, default: fields.icon }];
      }
      const shown =
        fields.hidden === null
          ? true
          : fields.hidden === undefined
            ? undefined
            : fields.hidden !== true;
      if (prop.kind === "toggle" && shown !== undefined && shown !== prop.default) {
        changed = true;
        return [name, { ...prop, default: shown }];
      }
      return [name, prop];
    }),
  );
  return changed ? next : props;
}

/** Each instance of `id` (keyed by where it is), as Default and every state draw it. */
function instancesOf(file: DesignFile, id: string): [string, Node][] {
  const found: [string, Node][] = [];
  const visit = (node: Node, where: string) => {
    if (node.type === "instance" && node.of === id) found.push([`${where}:${node.id}`, node]);
    for (const child of node.children ?? []) visit(child, where);
  };
  for (const page of file.pages)
    for (const screen of page.screens) {
      visit(screen.root, screen.id);
      for (const state of screen.states ?? []) visit(stateTree(screen, state.id), screen.id);
    }
  for (const [key, component] of Object.entries(file.components ?? {}))
    visit(component.root, `components/${key}`);
  return found;
}

/** How many instances keep their own value of a property whose default just changed. */
function keptOwn(
  file: DesignFile,
  id: string,
  before: Component["props"],
  after: Component["props"],
): string | undefined {
  if (before === after || !after) return undefined;
  const names = Object.keys(after).filter((name) => before?.[name] !== after[name]);
  const instances = instancesOf(file, id);
  const lines = names.flatMap((name) => {
    const propKind = after[name]?.kind;
    const kind = propKind === "toggle" ? "boolean" : propKind === "number" ? "number" : "string";
    const own = instances.filter(([, node]) => typeof node.props?.[name] === kind);
    const count = new Set(own.map(([key]) => key)).size;
    if (!count) return [];
    const who = count === 1 ? "1 instance keeps its" : `${count} instances keep their`;
    return [`${who} own ${name}; set props ${name} to null on one to follow the component.`];
  });
  return lines.length ? lines.join(" ") : undefined;
}

function setNote(
  file: DesignFile,
  id: string,
  layers: readonly string[],
  fields: readonly string[],
): string {
  const name = file.components?.[id]?.name ?? id;
  const screens = [...screensUsing(file, new Set([id]))].map(
    (screen) => screenById(file, screen)?.name ?? screen,
  );
  const drawn = screens.length
    ? ` It draws on ${screens.slice(0, 3).join(", ")}${screens.length > 3 ? ` and ${screens.length - 3} more` : ""}.`
    : " No screen uses it yet.";
  return `Set ${fields.join(", ")} on ${layers.join(", ")} in component ${name}.${drawn}`;
}
