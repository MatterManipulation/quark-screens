// What the inspector edits: the picked layers as the chosen state shows them, the fields
// they share, and a `set` that writes to exactly that screen, state and those layers.

import { setInner } from "../../../src/model/component-ops.js";
import { drawnTree, expandTree, ownerOf } from "../../../src/model/components.js";
import { type Op, setFields } from "../../../src/model/edit.js";
import type { FieldName, NodeType } from "../../../src/model/fields.js";
import {
  effectiveComponents,
  effectiveTokens,
  withLibraries,
} from "../../../src/model/library-view.js";
import {
  applyDelta,
  diffNode,
  findNode,
  stateTree,
  updateNode,
} from "../../../src/model/states.js";
import type { Component, DesignFile, Node, Prop, Screen } from "../../../src/model/types.js";
import { changedInState, commonFields, commonValue, tokensOfType } from "./values.js";

/** The primary variant being viewed/edited in the Component Studio Workbench. */
export type ActiveVariant = {
  readonly prop: string;
  readonly value: string;
};

export type ResolvedVariant = {
  readonly propName: string;
  readonly prop: Extract<Prop, { readonly kind: "variant" }>;
  readonly value: string;
  readonly tree: Node;
};

/** Resolve an active variant when it differs from default or carries an explicit delta. */
export function resolveVariant(
  component: Component,
  activeVariant: ActiveVariant | undefined,
): ResolvedVariant | undefined {
  if (!activeVariant) return undefined;
  const prop = component.props?.[activeVariant.prop];
  if (prop?.kind !== "variant" || !prop.options.includes(activeVariant.value)) return undefined;
  const delta = prop.deltas?.[activeVariant.value];
  if (activeVariant.value === prop.default && delta === undefined) return undefined;
  return {
    propName: activeVariant.prop,
    prop,
    value: activeVariant.value,
    tree: delta ? applyDelta(component.root, delta) : component.root,
  };
}

/** `join` names a run of typing whose edits are one Undo step. */
export type Apply = (ops: readonly Op[], label: string, join?: string) => string | undefined;

export type Target = {
  readonly doc: DesignFile;
  readonly mode: string;
  readonly screen: Screen;
  readonly state: string | undefined;
  readonly nodes: readonly Node[];
  readonly types: readonly NodeType[];
  /** Screen, state and layers: an edit begun on one keeps to it. */
  readonly key: string;
  readonly isRoot: boolean;
  /** When editing a local component directly from the Components Sheet. */
  readonly component?: { readonly id: string; readonly component: Component };
  readonly apply: Apply;
  /** One instance picked: the layer as stored, and what it draws. */
  readonly instance?: { readonly node: Node; readonly component: Component | undefined };
  /** One layer inside an instance picked: edits become that instance's overrides. */
  readonly inside?: {
    readonly instance: Node;
    readonly component: Component;
    readonly inner: string;
  };
  /** Fields the chosen state changes from Default (one layer only). */
  readonly changed: ReadonlySet<FieldName>;
  readonly dimTokens: readonly string[];
  readonly has: (name: FieldName) => boolean;
  readonly get: (name: FieldName) => unknown;
  readonly set: (fields: Readonly<Record<string, unknown>>, label: string, join?: string) => void;
  /** Each layer its own fields (from its own value), still one undo step. */
  readonly setEach: (
    fields: (node: Node) => Readonly<Record<string, unknown>>,
    label: string,
  ) => void;
};

export function makeTarget({
  doc,
  mode,
  screen,
  state,
  tree,
  ids,
  apply,
}: {
  doc: DesignFile;
  mode: string;
  screen: Screen;
  state: string | undefined;
  tree: Node;
  ids: readonly string[];
  apply: Apply;
}): Target | undefined {
  // A layer inside an instance is found in the drawn tree; `set` on it writes an override.
  const components = effectiveComponents(doc);
  const drawn = () => expandTree(tree, components);
  const nodes = ids
    .map((id) => findNode(tree, id) ?? (ownerOf(id) ? findNode(drawn(), id) : undefined))
    .filter((node): node is Node => !!node);
  if (!nodes.length) return undefined;
  const layers = nodes.map((node) => node.id);
  const types = [...new Set(nodes.map((node) => node.type))];
  const shared = new Set(commonFields(types));
  const only = nodes.length === 1 ? nodes[0] : undefined;
  const base =
    state && only
      ? findNode(ownerOf(only.id) ? drawnTree(doc, screen) : stateTree(screen), only.id)
      : undefined;
  const owner = only && ownerOf(only.id);
  const host = owner ? findNode(tree, owner.instance) : undefined;
  const hostComponent = host?.type === "instance" ? components?.[String(host.of)] : undefined;
  return {
    doc: withLibraries(doc),
    mode,
    screen,
    state,
    nodes,
    types,
    key: `${screen.id}/${state ?? ""}/${layers.join(",")}`,
    isRoot: layers.includes(tree.id),
    apply,
    ...(only?.type === "instance" && {
      instance: { node: only, component: components?.[String(only.of)] },
    }),
    ...(owner &&
      host &&
      hostComponent && {
        inside: { instance: host, component: hostComponent, inner: owner.inner },
      }),
    changed: state && only ? changedInState(base, only, [...shared]) : new Set(),
    dimTokens: tokensOfType(effectiveTokens(doc), "dimension"),
    has: (name) => shared.has(name),
    // An instance shows what it draws: the component root's values under its own.
    get: (name) =>
      commonValue(
        nodes.map((node) =>
          node.type === "instance" ? { ...expandTree(node, components), ...node } : node,
        ),
        name,
      ),
    set: (fields, label, join) => {
      apply(
        [{ op: "set", screen: screen.id, ...(state && { state }), layers, fields }],
        label,
        join,
      );
    },
    setEach: (fields, label) => {
      apply(
        nodes.map((node) => ({
          op: "set" as const,
          screen: screen.id,
          ...(state && { state }),
          layers: [node.id],
          fields: fields(node),
        })),
        label,
      );
    },
  };
}

/** Build an inspector target for editing a local component's root, inner layers, or active variant delta. */
export function makeComponentTarget({
  doc,
  mode,
  componentId,
  component,
  ids,
  activeVariant,
  apply,
}: {
  doc: DesignFile;
  mode: string;
  componentId: string;
  component: Component;
  ids: readonly string[];
  activeVariant?: ActiveVariant;
  apply: Apply;
}): Target | undefined {
  const variant = resolveVariant(component, activeVariant);
  const tree = variant ? variant.tree : component.root;
  const components = effectiveComponents(doc);
  const drawn = () => expandTree(tree, components);
  const nodes = ids
    .map((id) => findNode(tree, id) ?? (ownerOf(id) ? findNode(drawn(), id) : undefined))
    .filter((node): node is Node => !!node);
  if (!nodes.length) return undefined;
  const layers = nodes.map((node) => node.id);
  const types = [...new Set(nodes.map((node) => node.type))];
  const shared = new Set(commonFields(types));
  const only = nodes.length === 1 ? nodes[0] : undefined;
  const owner = only && ownerOf(only.id);
  const host = owner ? findNode(tree, owner.instance) : undefined;
  const hostComponent = host?.type === "instance" ? components?.[String(host.of)] : undefined;
  const baseNode =
    variant && only
      ? (findNode(component.root, only.id) ??
        (ownerOf(only.id) ? findNode(expandTree(component.root, components), only.id) : undefined))
      : undefined;
  const placeholderScreen: Screen = {
    id: `component-${componentId}`,
    name: component.name,
    w: typeof tree.w === "number" ? tree.w : 320,
    h: typeof tree.h === "number" ? tree.h : "hug",
    x: 0,
    y: 0,
    root: tree,
  };

  const applyVariantEdits = (
    edits: readonly { readonly id: string; readonly fields: Readonly<Record<string, unknown>> }[],
    label: string,
    join?: string,
  ) => {
    if (!variant) return;
    let nextTree = tree;
    for (const { id, fields } of edits) {
      const where = `components/${componentId}/${id}`;
      try {
        if (ownerOf(id)) {
          nextTree = setInner(nextTree, id, fields, components, where);
        } else {
          nextTree = updateNode(nextTree, id, (node) => setFields(node, fields, where));
        }
      } catch {
        return;
      }
    }
    const nextDelta = diffNode(component.root, nextTree);
    const nextDeltas = { ...(variant.prop.deltas ?? {}) };
    if (Object.keys(nextDelta).length > 0) nextDeltas[variant.value] = nextDelta;
    else delete nextDeltas[variant.value];
    const { deltas: _oldDeltas, ...propRest } = variant.prop;
    const nextProp: Prop =
      Object.keys(nextDeltas).length > 0 ? { ...propRest, deltas: nextDeltas } : propRest;
    const nextProps: Record<string, Prop> = {
      ...(component.props ?? {}),
      [variant.propName]: nextProp,
    };
    apply([{ op: "component", id: componentId, props: nextProps }], label, join);
  };

  return {
    doc: withLibraries(doc),
    mode,
    screen: placeholderScreen,
    state: undefined,
    nodes,
    types,
    key: `component/${componentId}/${variant ? `${variant.propName}=${variant.value}` : ""}/${layers.join(",")}`,
    isRoot: false,
    component: { id: componentId, component },
    apply,
    ...(only?.type === "instance" && {
      instance: { node: only, component: components?.[String(only.of)] },
    }),
    ...(owner &&
      host &&
      hostComponent && {
        inside: { instance: host, component: hostComponent, inner: owner.inner },
      }),
    changed: variant && only ? changedInState(baseNode, only, [...shared]) : new Set(),
    dimTokens: tokensOfType(effectiveTokens(doc), "dimension"),
    has: (name) => shared.has(name),
    get: (name) =>
      commonValue(
        nodes.map((node) =>
          node.type === "instance" ? { ...expandTree(node, components), ...node } : node,
        ),
        name,
      ),
    set: (fields, label, join) => {
      if (variant) {
        applyVariantEdits(
          layers.map((id) => ({ id, fields })),
          label,
          join,
        );
        return;
      }
      apply([{ op: "set", component: componentId, layers, fields }], label, join);
    },
    setEach: (fields, label) => {
      if (variant) {
        applyVariantEdits(
          nodes.map((node) => ({ id: node.id, fields: fields(node) })),
          label,
        );
        return;
      }
      apply(
        nodes.map(
          (node): Op => ({
            op: "set",
            component: componentId,
            layers: [node.id],
            fields: fields(node),
          }),
        ),
        label,
      );
    },
  };
}
