// Inspect's red lines: distances to the parent's edges, and the gaps between two layers.
import { describe, expect, test } from "vitest";
import { between, px, toEdges } from "../ui/editor/inspect/geometry.js";

const parent = { x: 0, y: 0, w: 390, h: 844 };
const button = { x: 24, y: 700, w: 342, h: 48 };
const title = { x: 24, y: 120, w: 200, h: 32 };

describe("measure", () => {
  test("a layer's distances to its parent's edges, at its middle", () => {
    expect(toEdges(button, parent)).toEqual([
      { axis: "x", from: 0, to: 24, at: 724 },
      { axis: "x", from: 366, to: 390, at: 724 },
      { axis: "y", from: 0, to: 700, at: 195 },
      { axis: "y", from: 748, to: 844, at: 195 },
    ]);
    expect(toEdges(parent, parent)).toEqual([]);
  });

  test("two layers apart show the gap between them where they overlap", () => {
    expect(between(title, button)).toEqual([{ axis: "y", from: 152, to: 700, at: 124 }]);
    const side = { x: 300, y: 120, w: 40, h: 32 };
    expect(between(title, side)).toEqual([{ axis: "x", from: 224, to: 300, at: 136 }]);
  });

  test("a layer inside the other measures to its edges", () => {
    expect(between(button, parent)).toEqual(toEdges(button, parent));
    expect(between(parent, button)).toEqual(toEdges(button, parent));
  });

  test("lengths read as whole pixels, or one decimal", () => {
    expect(px(24)).toBe("24");
    expect(px(23.96)).toBe("24");
    expect(px(12.25)).toBe("12.3");
  });
});
