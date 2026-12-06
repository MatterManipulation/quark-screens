// Moving the pick through the layers by keys, and what the layers list opens to show it.
// Pure, so the keys, the list and the tests share one rule each.
import { findNode, findParent, pathTo } from "../../src/model/states.js";
import type { Node } from "../../src/model/types.js";

/** Where a step lands: a layer, or the screen itself (nothing picked). */
export type Step = { readonly layer: string | undefined };

/**
 * Enter: into the picked frame's first child; with nothing picked, the screen's first layer.
 * Shift+Enter: out to the picked layer's parent, and from a top layer to the screen.
 * Answers undefined where there is nowhere to go.
 */
export function layerStep(
  tree: Node,
  picked: string | undefined,
  way: "in" | "out",
): Step | undefined {
  const at = picked && picked !== tree.id ? findNode(tree, picked) : tree;
  if (!at) return undefined;
  if (way === "in") {
    const first = at.children?.[0];
    return first ? { layer: first.id } : undefined;
  }
  if (at.id === tree.id) return undefined;
  const parent = findParent(tree, at.id);
  if (!parent) return undefined;
  return { layer: parent.id === tree.id ? undefined : parent.id };
}

/** The layers holding any of `ids` (not the layers themselves), so the list can open them. */
export function holding(tree: Node, ids: ReadonlySet<string>): ReadonlySet<string> {
  const open = new Set<string>();
  for (const id of ids) {
    const path = pathTo(tree, id) ?? [];
    for (const node of path.slice(0, -1)) open.add(node.id);
  }
  return open;
}

/** Whether a key pressed at `target` belongs to what it was typed in: a field takes every
 * key and chord as text, and a focused control, dialog or popover takes its own Enter and
 * Space. */
export function keyIsTheTarget(target: EventTarget | null, key: string): boolean {
  const element = target instanceof Element ? target : null;
  if (!element) return false;
  if (element.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])"))
    return true;
  if (key !== "Enter" && key !== " ") return false;
  // A row of the layers list is the layers themselves: Enter steps through them from there.
  if (key === "Enter" && element.closest("[data-layer-pick]")) return false;
  return (
    element.closest(
      "button, a[href], [role=button], [role=menuitem], [role=option], [role=tab], [role=radio], [role=checkbox], [role=switch], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], .matter-menu",
    ) !== null
  );
}
