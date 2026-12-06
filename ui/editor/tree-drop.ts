// Where a layer dragged in the layer tree lands: before or after a row, or into a frame's
// row (its middle). Pure, so the tree and the tests share the rule; the op is hand.ts's move.
import type { Op } from "../../src/model/edit.js";
import { findNode, findParent } from "../../src/model/states.js";
import type { Node } from "../../src/model/types.js";
import { moveOps, type Scope } from "./hand.js";

export type Zone = "before" | "after" | "into";

/** The zone of a row under the pointer: a frame's middle half takes the layer into it. */
export function zoneAt(offset: number, height: number, frame: boolean, root: boolean): Zone {
  if (root) return "into";
  const share = height > 0 ? offset / height : 0.5;
  if (frame) return share < 0.25 ? "before" : share > 0.75 ? "after" : "into";
  return share < 0.5 ? "before" : "after";
}

/** The move a drop makes, or undefined when it would change nothing or can't be. */
export function treeDropOps(
  tree: Node,
  scope: Scope,
  layer: string,
  target: string,
  zone: Zone,
): readonly Op[] | undefined {
  if (layer === target || layer === tree.id) return undefined;
  if (zone === "into") {
    const into = findNode(tree, target);
    const kids = (into?.children ?? []).filter((child) => child.id !== layer);
    return moveOps(tree, scope, layer, target, kids.length);
  }
  const parent = findParent(tree, target);
  if (!parent) return undefined;
  const kids = (parent.children ?? []).filter((child) => child.id !== layer);
  const index = kids.findIndex((child) => child.id === target);
  return moveOps(tree, scope, layer, parent.id, zone === "before" ? index : index + 1);
}
