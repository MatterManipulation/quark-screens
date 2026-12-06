// One element tree for all of a screen's states: each layer once, with the states it shows
// in. A layer whose kind or child order differs between states splits into one element per
// group of states that agree, each shown only in its own.
import type { Node } from "../model/types.js";

export type Shown = { readonly state: string; readonly node: Node };

export type United = {
  readonly id: string;
  /** The layer as it is in each state it shows in, in the screen's state order. */
  readonly shown: readonly Shown[];
  readonly children: readonly United[];
};

const kids = (node: Node): readonly Node[] =>
  (node.children ?? []).filter((child) => child.hidden !== true);

/** Child IDs in an order every state agrees with, or undefined when two states disagree. */
export function mergedOrder(lists: readonly (readonly string[])[]): string[] | undefined {
  const order: string[] = [];
  for (const list of lists)
    for (const [index, id] of list.entries()) {
      if (order.includes(id)) continue;
      const before = list
        .slice(0, index)
        .reverse()
        .find((item) => order.includes(item));
      const after = list.slice(index + 1).find((item) => order.includes(item));
      // Just before the next layer it is known to precede, else just after the one before it.
      const at =
        after !== undefined
          ? order.indexOf(after)
          : before !== undefined
            ? order.indexOf(before) + 1
            : order.length;
      order.splice(at, 0, id);
    }
  const agrees = lists.every((list) => {
    const kept = order.filter((id) => list.includes(id));
    return kept.length === list.length && kept.every((id, i) => id === list[i]);
  });
  return agrees ? order : undefined;
}

/** What two states must share to be printed as one element. */
const kindOf = (node: Node) => `${node.type}|${typeof node.repeat === "string" ? node.repeat : ""}`;

function groups(shown: readonly Shown[]): (readonly Shown[])[] {
  const byKind = new Map<string, Shown[]>();
  for (const item of shown) {
    const key = kindOf(item.node);
    byKind.set(key, [...(byKind.get(key) ?? []), item]);
  }
  return [...byKind.values()].flatMap((same) => {
    if (mergedOrder(same.map((item) => kids(item.node).map((child) => child.id)))) return [same];
    // States that order the children differently each get their own element.
    const byOrder = new Map<string, Shown[]>();
    for (const item of same) {
      const key = kids(item.node)
        .map((child) => child.id)
        .join("\u0000");
      byOrder.set(key, [...(byOrder.get(key) ?? []), item]);
    }
    return [...byOrder.values()];
  });
}

function build(shown: readonly Shown[]): United {
  const order = mergedOrder(shown.map((item) => kids(item.node).map((child) => child.id))) ?? [];
  const children = order.flatMap((id) => {
    const inner = shown.flatMap(({ state, node }) => {
      const child = kids(node).find((item) => item.id === id);
      return child ? [{ state, node: child }] : [];
    });
    return groups(inner).map(build);
  });
  return { id: shown[0]?.node.id ?? "", shown, children };
}

/** The screen's states' roots as one tree; a root that splits gives several. */
export function unite(roots: readonly Shown[]): readonly United[] {
  return groups(roots.filter((item) => item.node.hidden !== true)).map(build);
}

/** Every layer ID in the tree with the states it is pressable in, looked up by the caller. */
export function walkUnited(tree: readonly United[], visit: (item: United) => void): void {
  for (const item of tree) {
    visit(item);
    walkUnited(item.children, visit);
  }
}
