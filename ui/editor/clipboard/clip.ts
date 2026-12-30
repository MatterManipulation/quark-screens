// What Copy holds and what Paste makes of it, as edit ops. Pure, so keys, menus and
// tests share one rule. A copy carries the tokens, components and pictures its layers
// use, so pasting into another file brings what that file lacks.

import { usedComponents } from "../../../src/model/components.js";
import { freshCopies, namesIn, outermost, screenLayerIds } from "../../../src/model/duplicate.js";
import type { Op } from "../../../src/model/edit.js";
import { fieldAllowed, fields, isFieldName, type NodeType } from "../../../src/model/fields.js";
import { componentIdPattern, freeId, rewriteOf } from "../../../src/model/library-parts.js";
import { effectiveComponents, effectiveTokens } from "../../../src/model/library-view.js";
import { refsIn } from "../../../src/model/refs.js";
import { findNode } from "../../../src/model/states.js";
import type {
  Asset,
  Component,
  DesignFile,
  FieldValue,
  Node,
  Screen,
  Token,
} from "../../../src/model/types.js";
import { insertPlace, type Place } from "../layer-acts.js";

export type Scope = { readonly screen: string; readonly state?: string };

/** What a copy brings with it into a file that lacks it. */
type Carried = {
  readonly tokens: Readonly<Record<string, Token>>;
  readonly components: Readonly<Record<string, Component>>;
  readonly assets: Readonly<Record<string, Asset>>;
};

export type LayersClip = Carried & {
  readonly kind: "layers";
  /** Marks this copy on the system clipboard, so a paste knows it is still ours. */
  readonly stamp: string;
  readonly file: string;
  readonly screen: string;
  readonly nodes: readonly Node[];
  /** The plain words the copy puts on the system clipboard. */
  readonly words: string;
};

export type StyleClip = Carried & {
  readonly kind: "style";
  readonly fields: Readonly<Record<string, FieldValue>>;
};

/** Field groups Copy properties takes: how a layer looks, never what it holds or where. */
const styleGroups = new Set(["Fill", "Stroke", "Effects", "Text"]);
const styleExtras = new Set(["dir", "gap", "pad", "align", "justify", "wrap", "clip"]);
export const styleFieldNames: readonly string[] = Object.entries(fields)
  .filter(([name, spec]) => styleGroups.has(spec.group) || styleExtras.has(name))
  .map(([name]) => name);
const styleSet = new Set(styleFieldNames);

/** The tokens, components, pictures and fonts `values` use, followed through components (their
 * variants too) and aliases. */
function carried(doc: DesignFile, values: readonly unknown[]): Carried {
  const known = effectiveComponents(doc);
  const components: Record<string, Component> = {};
  // Both sets grow while they are read, until nothing new is named.
  const used = usedComponents(values);
  for (const id of used) {
    const component = known?.[id];
    if (!component) continue;
    components[id] = component;
    usedComponents([component.root, component.props], used);
  }
  const { set } = effectiveTokens(doc);
  const tokens: Record<string, Token> = {};
  const refs = refsIn([values, Object.values(components)], doc);
  for (const name of refs.tokens) {
    const token = set[name];
    if (!token) continue;
    tokens[name] = token;
    const inner = refsIn(token, doc);
    for (const alias of inner.tokens) refs.tokens.add(alias);
    for (const id of inner.pictures) refs.pictures.add(id);
  }
  const assets = Object.fromEntries(
    Object.entries(doc.assets ?? {}).filter(([id]) => refs.pictures.has(id)),
  );
  return { tokens, components, assets };
}

/** Words for the system clipboard: the layers' text, else their names. */
function wordsOf(nodes: readonly Node[]): string {
  const lines: string[] = [];
  const visit = (node: Node) => {
    if (typeof node.text === "string" && node.text) lines.push(node.text);
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of nodes) visit(node);
  if (lines.length) return lines.join("\n");
  return nodes.map((node) => String(node.name ?? node.id)).join("\n");
}

/** A copy of the picked layers (the outermost of them; never the screen's root). */
export function copyLayers(
  doc: DesignFile,
  file: string,
  screen: string,
  tree: Node,
  ids: readonly string[],
  stamp: string,
): LayersClip | undefined {
  const picked = outermost(
    tree,
    ids.filter((id) => id !== tree.id),
  );
  const nodes = picked.flatMap((id) => {
    const node = findNode(tree, id);
    return node ? [node] : [];
  });
  if (!nodes.length) return undefined;
  return {
    kind: "layers",
    stamp,
    file,
    screen,
    nodes,
    words: wordsOf(nodes),
    ...carried(doc, nodes),
  };
}

/** A token as the target file's modes read it: a per-mode value for each of its modes. */
function fitModes(token: Token, modes: readonly string[]): Token {
  if (!token.modes) return token;
  const first = Object.values(token.modes)[0];
  const fitted = Object.fromEntries(
    modes.map((mode) => [mode, token.modes?.[mode] ?? first]),
  ) as Record<string, NonNullable<Token["value"]>>;
  return { type: token.type, modes: fitted, ...(token.note && { note: token.note }) };
}

/** Sanitize a dotted or foreign component ID (such as `kit.button`) into a valid local ID stem. */
function localComponentStem(id: string): string {
  const stem = id
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 64);
  return componentIdPattern.test(stem) ? stem : "component";
}

/** Ops that give `doc` the tokens, components and pictures it lacks, plus any renamed component IDs. */
function bringOps(
  doc: DesignFile,
  carry: Carried,
): { readonly ops: Op[]; readonly renamedComponents: ReadonlyMap<string, string> } {
  const ops: Op[] = [];
  const existingTokens = effectiveTokens(doc).set;
  const existingComponents = effectiveComponents(doc);
  const missing = Object.entries(carry.tokens).filter(([name]) => !existingTokens[name]);
  if (missing.length)
    ops.push({
      op: "tokens",
      set: Object.fromEntries(
        missing.map(([name, token]) => [name, fitModes(token, doc.tokens.modes)]),
      ),
    });
  for (const [id, asset] of Object.entries(carry.assets))
    if (!doc.assets?.[id]) {
      const { kit: _kit, ...plain } = asset;
      ops.push({ op: "asset", id, ...plain });
    }
  const taken = new Set(Object.keys(doc.components ?? {}));
  const renamed = new Map<string, string>();
  const missingComponents: [string, Component][] = [];
  for (const [id, component] of Object.entries(carry.components)) {
    if (existingComponents?.[id]) continue;
    const localId =
      componentIdPattern.test(id) && !taken.has(id) ? id : freeId(localComponentStem(id), taken);
    taken.add(localId);
    if (localId !== id) renamed.set(id, localId);
    missingComponents.push([localId, component]);
  }
  for (const [localId, component] of missingComponents)
    ops.push({
      op: "component",
      id: localId,
      name: component.name,
      root: rewriteOf(component.root, renamed),
      ...(component.props && { props: rewriteOf(component.props, renamed) }),
    });
  return { ops, renamedComponents: renamed };
}

/**
 * Where a paste lands: beside the picked layer when it is one of the copied (or a copy
 * pasted from them), else into the picked frame, else beside the picked layer; with
 * nothing picked, at the end of the screen.
 */
export function pastePlace(
  tree: Node,
  picked: readonly string[],
  besides: ReadonlySet<string>,
): Place {
  // In the tree's order, so a copy of several follows the last of them, not the first.
  const ordered = outermost(
    tree,
    picked.filter((id) => id !== tree.id),
  );
  const near = ordered.filter((id) => besides.has(id));
  const last = near.at(-1);
  if (last) return insertPlace(tree, last, true);
  return insertPlace(tree, ordered[0]);
}

/** The ops a paste makes and the IDs of what it adds, in order. */
export function pasteOps(
  clip: LayersClip,
  doc: DesignFile,
  screen: Screen,
  scope: Scope,
  place: Place,
): { readonly ops: readonly Op[]; readonly ids: readonly string[] } {
  const { ops: brought, renamedComponents } = bringOps(doc, clip);
  const copies = freshCopies(
    rewriteOf(clip.nodes, renamedComponents),
    screenLayerIds(screen),
    namesIn(screen.root),
  );
  const layers: Op[] = copies.map((node, index) => ({
    op: "layer",
    ...scope,
    parent: place.parent,
    ...(place.at !== undefined && { at: place.at + index }),
    node,
  }));
  return { ops: [...brought, ...layers], ids: copies.map((node) => node.id) };
}

/** Words pasted from outside: into the picked text layer, else as a new text layer. */
export function textPasteOps(
  text: string,
  tree: Node,
  screen: Screen,
  scope: Scope,
  picked: readonly string[],
): { readonly ops: readonly Op[]; readonly ids: readonly string[] } | undefined {
  const words = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").slice(0, 4000);
  if (!words.trim()) return undefined;
  const only = picked.length === 1 ? findNode(tree, picked[0] ?? "") : undefined;
  if (only?.type === "text")
    return {
      ops: [{ op: "set", ...scope, layers: [only.id], fields: { text: words } }],
      ids: [only.id],
    };
  const [node] = freshCopies([{ id: "text", type: "text", text: words }], screenLayerIds(screen));
  if (!node) return undefined;
  const place = insertPlace(
    tree,
    picked.find((id) => findNode(tree, id)),
  );
  return {
    ops: [
      {
        op: "layer",
        ...scope,
        parent: place.parent,
        ...(place.at !== undefined && { at: place.at }),
        node,
      },
    ],
    ids: [node.id],
  };
}

/** How a layer looks, for Copy properties. */
export function copyStyle(doc: DesignFile, node: Node): StyleClip {
  const picked = Object.fromEntries(
    Object.entries(node).filter(([key]) => styleSet.has(key)),
  ) as Record<string, FieldValue>;
  return { kind: "style", fields: picked, ...carried(doc, [picked]) };
}

/** Paste properties: each layer takes the copied look where its kind allows, and drops its own. */
export function pasteStyleOps(
  clip: StyleClip,
  doc: DesignFile,
  scope: Scope,
  nodes: readonly Node[],
): readonly Op[] {
  const sets: Op[] = nodes.flatMap((node) => {
    const type = node.type as NodeType;
    const allowed = (name: string) => isFieldName(name) && fieldAllowed(type, name);
    const cleared = Object.keys(node).filter(
      (key) => styleSet.has(key) && allowed(key) && !(key in clip.fields),
    );
    const next = Object.fromEntries([
      ...cleared.map((key) => [key, null] as const),
      ...Object.entries(clip.fields).filter(([key]) => allowed(key)),
    ]);
    return Object.keys(next).length
      ? [{ op: "set" as const, ...scope, layers: [node.id], fields: next }]
      : [];
  });
  return sets.length ? [...bringOps(doc, clip).ops, ...sets] : [];
}
