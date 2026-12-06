// Pad (and margin) take three values in CSS order: top, sides, bottom.
import { describe, expect, test } from "vitest";
import { nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Node } from "../src/model/types.js";
import { checkField } from "../src/model/validate.js";
import { expandSides, packSides } from "../ui/editor/inspector/values.js";

describe("pad with three values", () => {
  test("is accepted for pad and margin, and four is still the most", () => {
    expect(checkField("pad", [8, 12, 4])).toBeUndefined();
    expect(checkField("pad", [8, "{space.4}", 4])).toBeUndefined();
    expect(checkField("margin", [-4, 0, 8])).toBeUndefined();
    expect(checkField("pad", [1, 2, 3, 4, 5])).toContain("[top, sides, bottom]");
  });

  test("draws as CSS reads it", () => {
    const node: Node = { id: "row", type: "frame", pad: [8, 12, 4] };
    const resolve = makeResolver({ modes: ["light"], set: {} }, "light");
    expect(nodeCss(node, { resolve, parent: undefined }).padding).toBe("8px 12px 4px");
  });

  test("shows per side in the inspector and packs back to three", () => {
    expect(expandSides([8, 12, 4])).toEqual([8, 12, 4, 12]);
    expect(packSides([8, 12, 4, 12])).toEqual([8, 12, 4]);
    expect(packSides([8, 12, 8, 12])).toEqual([8, 12]);
    expect(packSides([8, 12, 4, 6])).toEqual([8, 12, 4, 6]);
  });
});
