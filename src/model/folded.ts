// A hidden layer that holds others, as read shows it folded, and how an edit treats one sent
// back. Read folds the outermost layers `foldsInRead` is true for in the stored tree of the
// state it reads (`stateTree`), decided before any width's changes; an edit protects exactly
// those layers in the same tree. So what read folds and what an edit protects are the same set
// by construction. A layer hidden only at a width is not folded: it reads whole.

import { record } from "./check-context.js";
import { fail } from "./edit.js";
import { countNodes, findNode } from "./states.js";
import type { Node } from "./types.js";

/** A layer as read shows it when it is hidden and holds others. */
export type FoldedLayer = {
  readonly id: string;
  readonly type: string;
  readonly hidden: true;
  readonly layers: number;
};

/** Whether read folds this layer: hidden, with layers inside. */
export const foldsInRead = (node: Node): boolean =>
  node.hidden === true && Boolean(node.children?.length);

/** The outermost layers read folds in `tree`, a state's stored tree, by ID. */
export function foldsIn(tree: Node, into = new Map<string, Node>()): Map<string, Node> {
  if (foldsInRead(tree)) into.set(tree.id, tree);
  else for (const child of tree.children ?? []) foldsIn(child, into);
  return into;
}

const foldedOf = (node: Node): FoldedLayer => ({
  id: node.id,
  type: node.type,
  hidden: true,
  layers: countNodes(node) - 1,
});

/** `shown` (the stored tree, or it at a width) with each of `folds` folded. */
export function foldTree(
  shown: Node,
  folds: ReadonlyMap<string, Node>,
): { readonly tree: Node; readonly found: boolean } {
  let found = false;
  const walk = (node: Node): Node => {
    const fold = folds.get(node.id);
    if (fold) {
      found = true;
      return foldedOf(fold) as unknown as Node;
    }
    const kids = node.children;
    if (!kids?.length) return node;
    const children = kids.map(walk);
    return children.some((child, index) => child !== kids[index]) ? { ...node, children } : node;
  };
  const tree = folds.size ? walk(shown) : shown;
  return { tree, found };
}

/** Exactly the folded form, nothing added. */
function isFolded(value: unknown): value is FoldedLayer {
  return (
    record(value) &&
    Object.keys(value).length === 4 &&
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    value.hidden === true &&
    typeof value.layers === "number"
  );
}

/**
 * The sent layer with each folded layer in it put back as `tree` stores it. Run before IDs are
 * made for the rest, so a made ID never takes one a kept layer holds.
 */
export function unfold(sent: unknown, tree: Node, where: string): unknown {
  if (isFolded(sent)) {
    const stored = findNode(tree, sent.id);
    if (stored?.type !== sent.type)
      fail(
        `${where}/${sent.id}`,
        `${sent.id} is sent folded, but there is no ${sent.type} ${sent.id} here to keep. Send it whole, or read the screen again.`,
      );
    return stored;
  }
  if (!record(sent) || !Array.isArray(sent.children)) return sent;
  const before: readonly unknown[] = sent.children;
  const children = before.map((child) => unfold(child, tree, where));
  return children.some((child, index) => child !== before[index]) ? { ...sent, children } : sent;
}

function byId(node: Node, into = new Map<string, Node>()): Map<string, Node> {
  into.set(node.id, node);
  for (const child of node.children ?? []) byId(child, into);
  return into;
}

/**
 * Refuses replacing `stored` with `sent` when that drops what a layer folded below it holds.
 * `stored` itself is the agent's to replace; each fold below it must come back folded (kept as
 * stored) or whole (with what it holds).
 */
export function keepUnseen(stored: Node, sent: Node, where: string): void {
  const kept = byId(sent);
  for (const child of stored.children ?? [])
    for (const [id, fold] of foldsIn(child))
      if (!kept.get(id)?.children?.length)
        fail(
          `${where}/${id}`,
          `This would delete what hidden layer ${id} holds (${countNodes(fold) - 1} layers), which you were shown folded. Send it back as read to keep it, read it with layer first to change it, or remove it by its own ID.`,
        );
}
