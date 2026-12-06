import { describe, expect, test } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import type { DesignFile } from "../src/model/types.js";

const base = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "desk",
          name: "Desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "title", type: "text", text: "Mira" }],
          },
        },
      ],
    },
  ],
} as unknown as DesignFile;

const malformed: [string, unknown, string][] = [
  ["a layer op with a null node", { op: "layer", screen: "desk", node: null }, "node"],
  ["a layer op naming a screen as a number", { op: "layer", screen: 4, node: {} }, "screen"],
  ["an unknown op", { op: "paint", screen: "desk" }, "op"],
  ["an op that isn't an object", null, "op"],
  ["set with layers as text", { op: "set", screen: "desk", layers: "title", fields: {} }, "layers"],
  ["set without fields", { op: "set", screen: "desk", layers: ["title"] }, "fields"],
  ["move without a parent", { op: "move", screen: "desk", layer: "title" }, "parent"],
  ["state without an id", { op: "state", screen: "desk" }, "id"],
  ["link without from", { op: "link", to: null }, "from"],
  [
    "link to a number",
    { op: "link", from: { screen: "desk" }, on: "after", after: 1, to: 3 },
    "to",
  ],
  ["unlink with from as text", { op: "unlink", from: "desk" }, "from"],
  ["tokens with set as text", { op: "tokens", set: "color" }, "set"],
  ["tokens with a token as text", { op: "tokens", set: { "color.a": "#fff" } }, "set"],
  ["screen with refs as text", { op: "screen", id: "desk", refs: "p-1" }, "refs"],
  ["screen with a root as text", { op: "screen", id: "lab", root: "frame" }, "root"],
  ["remove with no layers", { op: "remove", screen: "desk" }, "layers"],
];

describe("each op's shape is decoded before it is applied", () => {
  for (const [name, op, field] of malformed)
    test(`${name} is a step problem, not an internal error`, () => {
      const ops = [{ op: "page", id: "spare", name: "Spare" }, op] as unknown as Op[];
      const result = applyOps(base, ops);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.step).toBe(2);
      expect(result.problems[0]?.message).toContain(field);
    });

  test("well-formed ops still pass", () => {
    const result = applyOps(base, [
      { op: "set", screen: "desk", layers: ["title"], fields: { text: "Tomas" } },
      { op: "link", from: { screen: "desk", layer: "title" }, to: "back" },
    ]);
    expect(result.ok).toBe(true);
  });
});
