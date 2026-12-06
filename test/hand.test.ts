import { describe, expect, test } from "vitest";
import { makeResolver } from "../src/model/tokens.js";
import type { Node } from "../src/model/types.js";
import {
  canDropInto,
  dragFreeOps,
  dropIndex,
  moveOps,
  nudgeOps,
  pickLayer,
  resizeOps,
} from "../ui/editor/hand.js";

const tree: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "title", type: "text", text: "Matter" },
    {
      id: "actions",
      type: "frame",
      dir: "row",
      children: [
        { id: "scan", type: "frame", children: [] },
        { id: "paste", type: "frame", children: [] },
      ],
    },
    { id: "badge", type: "text", text: "New", top: 8, right: 8 },
  ],
};
const scope = { screen: "pair" };

describe("nudge", () => {
  test("a free layer moves by its pins, keeping the edge it is pinned to", () => {
    expect(nudgeOps(tree, scope, "badge", 1, 10)).toEqual([
      { op: "set", screen: "pair", layers: ["badge"], fields: { right: 7, top: 18 } },
    ]);
  });

  test("a layer in a column moves one place with up and down", () => {
    expect(nudgeOps(tree, scope, "title", 0, 1)).toEqual([
      { op: "move", screen: "pair", layer: "title", parent: "root", at: 1 },
    ]);
    expect(nudgeOps(tree, scope, "title", 0, -1)).toBeUndefined();
  });

  test("a layer in a row moves with left and right", () => {
    expect(nudgeOps(tree, { ...scope, state: "busy" }, "paste", -1, 0)).toEqual([
      { op: "move", screen: "pair", state: "busy", layer: "paste", parent: "actions", at: 0 },
    ]);
  });

  test("the root doesn't move", () => {
    expect(nudgeOps(tree, scope, "root", 1, 0)).toBeUndefined();
  });
});

describe("drop", () => {
  test("only into a frame that isn't the layer or inside it", () => {
    expect(canDropInto(tree, "title", "actions")).toBe(true);
    expect(canDropInto(tree, "actions", "scan")).toBe(false);
    expect(canDropInto(tree, "title", "badge")).toBe(false);
  });

  test("lands before the first child whose middle is past the pointer", () => {
    const mids = [
      { id: "a", mid: 10 },
      { id: "b", mid: 30 },
      { id: "c", mid: 50 },
    ];
    expect(dropIndex(mids, 5, "x")).toBe(0);
    expect(dropIndex(mids, 35, "x")).toBe(2);
    expect(dropIndex(mids, 60, "x")).toBe(3);
    expect(dropIndex(mids, 35, "a")).toBe(1);
  });

  test("a move to where it already is changes nothing", () => {
    expect(moveOps(tree, scope, "scan", "actions", 0)).toBeUndefined();
    expect(moveOps(tree, scope, "title", "actions", 2)).toEqual([
      { op: "move", screen: "pair", layer: "title", parent: "actions", at: 2 },
    ]);
  });
});

describe("drag and resize", () => {
  test("a free drag rounds to whole pixels and keeps the pinned edges", () => {
    const badge = tree.children?.[2] as Node;
    expect(dragFreeOps(badge, scope, 4.4, -2.6)).toEqual([
      { op: "set", screen: "pair", layers: ["badge"], fields: { right: 4, top: 5 } },
    ]);
  });

  test("resizing fixes the size on the moved axes only", () => {
    expect(resizeOps("scan", scope, { w: 120.4 })).toEqual([
      { op: "set", screen: "pair", layers: ["scan"], fields: { w: 120 } },
    ]);
  });
});

describe("pick", () => {
  test("the outermost layer first, deeper by double-click, deepest with a modifier", () => {
    expect(pickLayer(tree, "scan", undefined)).toBe("actions");
    expect(pickLayer(tree, "scan", "actions", { deeper: true })).toBe("scan");
    expect(pickLayer(tree, "scan", "actions")).toBe("actions");
    expect(pickLayer(tree, "scan", undefined, { deepest: true })).toBe("scan");
  });

  test("a first click passes a wrapper that is its parent's only child", () => {
    const wrapped: Node = {
      id: "root",
      type: "frame",
      children: [
        {
          id: "page",
          type: "frame",
          children: [tree.children?.[0] as Node, tree.children?.[1] as Node],
        },
      ],
    };
    expect(pickLayer(wrapped, "scan", undefined)).toBe("actions");
    expect(pickLayer(wrapped, "title", undefined)).toBe("title");
  });

  test("a click among the chosen layer's siblings stays at its depth", () => {
    expect(pickLayer(tree, "paste", "scan")).toBe("paste");
    expect(pickLayer(tree, "title", "scan")).toBe("title");
  });
});

describe("a pin bound to a token", () => {
  const tokens = {
    modes: ["light", "roomy"],
    set: { "space.margin": { type: "dimension" as const, modes: { light: 16, roomy: 24 } } },
  };
  const pinned: Node = {
    id: "root",
    type: "frame",
    children: [{ id: "chip", type: "text", text: "Mira", left: "{space.margin}", top: 4 }],
  };

  test("a nudge starts from the token's value in the shown mode", () => {
    const resolve = makeResolver(tokens, "roomy").value;
    expect(nudgeOps(pinned, scope, "chip", 1, 0, resolve)).toEqual([
      { op: "set", screen: "pair", layers: ["chip"], fields: { left: 25 } },
    ]);
  });

  test("a drag starts from the token's value too", () => {
    const resolve = makeResolver(tokens, "light").value;
    const node = pinned.children?.[0] as Node;
    expect(dragFreeOps(node, scope, 10, 0, resolve)).toEqual([
      { op: "set", screen: "pair", layers: ["chip"], fields: { left: 26, top: 4 } },
    ]);
  });
});
