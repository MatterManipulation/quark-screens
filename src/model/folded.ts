// A hidden layer that holds others, as read shows it folded, and how an edit treats one sent
// back: kept as stored, and its contents never dropped by an edit that was only shown the fold.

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

export const foldedOf = (node: Node): FoldedLayer => ({
  id: node.id,
  type: node.type,
  hidden: true,
  layers: countNodes(node) - 1,
});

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

/** The sent layer with each folded layer in it put back as `tree` stores it. */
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
 * Refuses replacing `stored` with `sent` when that drops what a folded layer holds: the agent
 * was shown only its count, so it must send it back folded, read it whole, or remove it by ID.
 */
export function keepUnseen(stored: Node, sent: Node, where: string): void {
  const kept = byId(sent);
  const walk = (node: Node): void => {
    if (!foldsInRead(node)) {
      for (const child of node.children ?? []) walk(child);
      return;
    }
    if (kept.get(node.id)?.children?.length) return;
    fail(
      `${where}/${node.id}`,
      `This would delete what hidden layer ${node.id} holds (${countNodes(node) - 1} layers), which you were shown folded. Send it back as read to keep it, read it with layer first to change it, or remove it by its own ID.`,
    );
  };
  walk(stored);
}
