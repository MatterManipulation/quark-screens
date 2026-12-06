// What a hand on the canvas does to the design, as ops: nudge, reorder, move into a frame,
// resize. Pure, so the board and the keys share one rule each.
import type { Op } from "../../src/model/edit.js";
import { findNode, findParent, pathTo } from "../../src/model/states.js";
import type { DesignFile, Node } from "../../src/model/types.js";
import { atWidth, editingAt } from "../../src/model/widths.js";

export type Scope = { readonly screen: string; readonly state?: string };

const edges = ["top", "right", "bottom", "left"] as const;

/** Placed by its edges (absolute) rather than by its parent's layout. */
export function isFree(node: Node): boolean {
  return edges.some((edge) => node[edge] !== undefined);
}

/** A field value as drawn: a token resolved in the shown mode. */
export type Resolve = (value: unknown) => unknown;
const asIs: Resolve = (value) => value;
/** A pin's px as drawn (0 when unset); a token pin moves from its value in the shown mode. */
function pinPx(resolve: Resolve, value: unknown): number {
  const drawn = resolve(value);
  return typeof drawn === "number" ? drawn : 0;
}

/**
 * Arrow keys. A free layer moves by its pins; a layer in a layout moves one place
 * earlier or later among its siblings in auto layout.
 */
export function nudgeOps(
  tree: Node,
  scope: Scope,
  layer: string,
  dx: number,
  dy: number,
  resolve: Resolve = asIs,
): readonly Op[] | undefined {
  const num = (value: unknown) => pinPx(resolve, value);
  const node = findNode(tree, layer);
  const parent = findParent(tree, layer);
  if (!node || !parent || node.id === tree.id) return undefined;
  if (isFree(node)) {
    const fields: Record<string, number> = {};
    if (dx) {
      if (node.right !== undefined && node.left === undefined) fields.right = num(node.right) - dx;
      else fields.left = num(node.left) + dx;
    }
    if (dy) {
      if (node.bottom !== undefined && node.top === undefined)
        fields.bottom = num(node.bottom) - dy;
      else fields.top = num(node.top) + dy;
    }
    return [{ op: "set", ...scope, layers: [layer], fields }];
  }
  const siblings = parent.children ?? [];
  const index = siblings.findIndex((child) => child.id === layer);
  const row = parent.dir === "row";
  const step = Math.sign(row ? dx || dy : dy || dx);
  const at = index + step;
  if (step === 0 || at < 0 || at >= siblings.length) return undefined;
  return [{ op: "move", ...scope, layer, parent: parent.id, at }];
}

/** The tree being edited: the stored one, its screen's own width, and the width on show. */
export type Editing = {
  readonly tree: Node;
  readonly file: Pick<DesignFile, "breakpoints">;
  readonly base: number;
  readonly width?: number;
};

/** What the arrow keys say instead of reordering at a breakpoint. */
export const orderNote = "Order is the same at every width: reorder at the screen's own width.";

/**
 * Arrow keys where the person edits. At a breakpoint a free layer moves from its pins as
 * drawn there (the caller writes the change at that breakpoint); a layer in a layout keeps
 * its place, since order is the same at every width, and the note says so.
 */
export function keyNudge(
  editing: Editing,
  scope: Scope,
  layer: string,
  dx: number,
  dy: number,
  resolve: Resolve = asIs,
): { readonly ops: readonly Op[] } | { readonly note: string } | undefined {
  const { tree, file, base, width } = editing;
  const wide = width !== undefined && editingAt(file, base, width) !== undefined;
  const drawn = wide ? atWidth(tree, file, base, width) : tree;
  const node = findNode(drawn, layer);
  if (wide && node && node.id !== drawn.id && !isFree(node)) return { note: orderNote };
  const ops = nudgeOps(drawn, scope, layer, dx, dy, resolve);
  return ops && { ops };
}

/** Whether `layer` may be dropped into `target`: a frame, not itself or inside itself. */
export function canDropInto(tree: Node, layer: string, target: string): boolean {
  const node = findNode(tree, layer);
  const into = findNode(tree, target);
  return (
    node !== undefined &&
    into !== undefined &&
    into.type === "frame" &&
    layer !== tree.id &&
    findNode(node, target) === undefined
  );
}

/**
 * Where a dragged layer lands among a frame's children, from the pointer's position along
 * the frame's axis and the children's midpoints (the dragged layer itself left out).
 */
export function dropIndex(
  midpoints: readonly { readonly id: string; readonly mid: number }[],
  pointer: number,
  dragged: string,
): number {
  const others = midpoints.filter((item) => item.id !== dragged);
  const before = others.findIndex((item) => pointer < item.mid);
  return before === -1 ? others.length : before;
}

export function moveOps(
  tree: Node,
  scope: Scope,
  layer: string,
  parent: string,
  at: number,
): readonly Op[] | undefined {
  if (!canDropInto(tree, layer, parent)) return undefined;
  const current = findParent(tree, layer);
  const index = current?.children?.findIndex((child) => child.id === layer) ?? -1;
  if (current?.id === parent && index === at) return undefined;
  return [{ op: "move", ...scope, layer, parent, at }];
}

/** A free layer dragged by (dx, dy) design pixels. */
export function dragFreeOps(
  node: Node,
  scope: Scope,
  dx: number,
  dy: number,
  resolve: Resolve = asIs,
): readonly Op[] {
  const num = (value: unknown) => pinPx(resolve, value);
  const fields: Record<string, number> = {};
  if (node.right !== undefined && node.left === undefined)
    fields.right = Math.round(num(node.right) - dx);
  else fields.left = Math.round(num(node.left) + dx);
  if (node.bottom !== undefined && node.top === undefined)
    fields.bottom = Math.round(num(node.bottom) - dy);
  else fields.top = Math.round(num(node.top) + dy);
  return [{ op: "set", ...scope, layers: [node.id], fields }];
}

/** Resizing sets a fixed size on the axes the handle moves. */
export function resizeOps(
  layer: string,
  scope: Scope,
  size: { readonly w?: number; readonly h?: number },
): readonly Op[] {
  const fields: Record<string, number> = {};
  if (size.w !== undefined) fields.w = Math.max(1, Math.round(size.w));
  if (size.h !== undefined) fields.h = Math.max(1, Math.round(size.h));
  return [{ op: "set", ...scope, layers: [layer], fields }];
}

/**
 * Which layer a click picks: the outermost layer under the pointer at first;
 * the same depth as the chosen layer when clicking among its siblings; one level deeper on
 * a double-click inside the chosen layer; the deepest at once with Ctrl or Cmd.
 */
export function pickLayer(
  tree: Node,
  hit: string,
  chosen: string | undefined,
  how: { readonly deeper?: boolean; readonly deepest?: boolean } = {},
): string | undefined {
  const path = (pathTo(tree, hit) ?? []).filter((node) => node.id !== tree.id);
  if (path.length === 0) return undefined;
  if (how.deepest) return path.at(-1)?.id;
  const at = chosen ? path.findIndex((node) => node.id === chosen) : -1;
  if (at >= 0) return how.deeper ? (path[at + 1] ?? path[at])?.id : path[at]?.id;
  const parent = chosen ? findParent(tree, chosen) : undefined;
  const level = parent ? path.findIndex((node) => findParent(tree, node.id)?.id === parent.id) : -1;
  if (level >= 0) return path[level]?.id;
  // A wrapper that is its parent's only child fills the same room, so picking it would look
  // like nothing was picked: start below it.
  // An instance (drawn, its inner layers named "instance/inner") is always taken whole.
  const isInstance = (node: Node) =>
    node.type === "instance" ||
    (node.children ?? []).some((child) => child.id.startsWith(`${node.id}/`));
  const first = path.findIndex(
    (node, at) =>
      at === path.length - 1 ||
      node.type !== "frame" ||
      isInstance(node) ||
      (findParent(tree, node.id)?.children?.length ?? 0) > 1,
  );
  return path[Math.max(0, first)]?.id;
}
