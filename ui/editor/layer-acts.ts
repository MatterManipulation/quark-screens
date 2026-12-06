// Where new layers go and how layers are wrapped and unwrapped, as edit ops. Pure, so the
// dock, the keys, the layer menu and the tests share one rule each.
import { freeId, freeName, outermost, screenLayerIds } from "../../src/model/duplicate.js";
import type { Op } from "../../src/model/edit.js";
import { starterPaint } from "../../src/model/paint.js";
import { findNode, findParent } from "../../src/model/states.js";
import type { Node, Screen, TokenRef, Tokens } from "../../src/model/types.js";

export type Scope = { readonly screen: string; readonly state?: string };
/** A parent frame and an index in it (the end when absent). */
export type Place = { readonly parent: string; readonly at?: number };

/**
 * Where a layer added with `picked` chosen goes: inside it if it is a frame (unless
 * `beside`), else right after it in its parent; at the end of the screen with nothing picked.
 */
export function insertPlace(tree: Node, picked: string | undefined, beside = false): Place {
  if (!picked || picked === tree.id) return { parent: tree.id };
  const node = findNode(tree, picked);
  if (!node) return { parent: tree.id };
  if (!beside && node.type === "frame") return { parent: node.id };
  const parent = findParent(tree, picked) ?? tree;
  const index = (parent.children ?? []).findIndex((child) => child.id === picked);
  return { parent: parent.id, at: index + 1 };
}

export type LayerKind = "frame" | "text" | "icon" | "field";

/** The type style words start in: the file's body style, else its first type style. */
export function bodyStyle(tokens: Tokens): TokenRef | undefined {
  const styles = Object.keys(tokens.set).filter((name) => tokens.set[name]?.type === "typography");
  const body = styles.includes("type.body") ? "type.body" : styles[0];
  return body ? `{${body}}` : undefined;
}

/**
 * A new layer of each kind, clean of paint where a person would remove it, named to hold.
 * Words start in the file's body style and text colour; a frame keeps its children's own
 * height and width (align start) rather than stretching them.
 */
export function newLayer(kind: LayerKind, screen: Screen, tree: Node, tokens: Tokens): Node {
  const id = freeId(kind, screenLayerIds(screen));
  switch (kind) {
    case "frame":
      return {
        id,
        type: "frame",
        name: freeName(tree, "Frame"),
        pad: 16,
        gap: 8,
        align: "start",
        children: [],
      };
    case "text": {
      const font = bodyStyle(tokens);
      return {
        id,
        type: "text",
        text: "Text",
        ...(font && { font }),
        ...(tokens.set["color.text"] && { color: "{color.text}" }),
      };
    }
    case "icon":
      return { id, type: "icon", icon: "star", size: 24 };
    case "field":
      return {
        id,
        type: "field",
        placeholder: "Type here",
        h: 44,
        pad: [0, 12],
        radius: 8,
        stroke: starterPaint.stroke,
      };
  }
}

/** Add a layer where `insertPlace` says. */
export function insertOps(
  tree: Node,
  scope: Scope,
  picked: string | undefined,
  node: Node,
): readonly Op[] {
  const place = insertPlace(tree, picked);
  return [
    {
      op: "layer",
      ...scope,
      parent: place.parent,
      ...(place.at !== undefined && { at: place.at }),
      node,
    },
  ];
}

/**
 * Wrap in frame: a new frame where the first picked layer stands, holding the picked
 * layers of that parent in their order. The frame lays out as their parent did.
 */
export function wrapOps(
  screen: Screen,
  tree: Node,
  scope: Scope,
  ids: readonly string[],
): { readonly ops: readonly Op[]; readonly id: string } | undefined {
  const picked = outermost(
    tree,
    ids.filter((id) => id !== tree.id),
  );
  const first = picked[0];
  const parent = first ? findParent(tree, first) : undefined;
  if (!first || !parent || parent.type !== "frame") return undefined;
  const kids = parent.children ?? [];
  const inside = kids.filter((child) => picked.includes(child.id)).map((child) => child.id);
  const at = kids.findIndex((child) => child.id === inside[0]);
  const id = freeId("frame", screenLayerIds(screen));
  const frame: Node = {
    id,
    type: "frame",
    name: freeName(tree, "Frame"),
    ...(parent.dir === "row" && { dir: "row" }),
    ...(parent.gap !== undefined && { gap: parent.gap }),
    children: [],
  };
  return {
    id,
    ops: [
      { op: "layer", ...scope, parent: parent.id, at, node: frame },
      ...inside.map((layer, index) => ({
        op: "move" as const,
        ...scope,
        layer,
        parent: id,
        at: index,
      })),
    ],
  };
}

/** Remove wrapper: the frame's layers take its place in its parent, and the frame goes. */
export function unwrapOps(
  tree: Node,
  scope: Scope,
  id: string,
): { readonly ops: readonly Op[]; readonly ids: readonly string[] } | undefined {
  const node = findNode(tree, id);
  const parent = findParent(tree, id);
  if (!node || !parent || node.type !== "frame" || id === tree.id) return undefined;
  const at = (parent.children ?? []).findIndex((child) => child.id === id);
  const kids = (node.children ?? []).map((child) => child.id);
  return {
    ids: kids,
    ops: [
      ...kids.map((layer, index) => ({
        op: "move" as const,
        ...scope,
        layer,
        parent: parent.id,
        at: at + index,
      })),
      { op: "remove", ...scope, layers: [id] },
    ],
  };
}
