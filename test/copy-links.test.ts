// A screen copied with `from` takes the source's links with it, pointing at its own layers,
// and never keeps a link whose layer or state the copy doesn't have.
import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import type { DesignFile, Link, Node } from "../src/model/types.js";

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "save", type: "text", text: "Save" },
    { id: "more", type: "text", text: "More" },
  ],
};

const settings: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Studio desk",
      screens: [
        {
          id: "appearance",
          name: "Appearance",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root,
          states: [{ id: "menu", name: "Menu", delta: {} }],
        },
        {
          id: "done",
          name: "Done",
          w: 390,
          h: 844,
          x: 500,
          y: 0,
          root: { id: "root", type: "frame", children: [] },
        },
      ],
    },
  ],
  links: [
    { from: { screen: "appearance", layer: "save" }, to: { screen: "done" } },
    { from: { screen: "appearance", layer: "more" }, to: { screen: "appearance", state: "menu" } },
    { from: { screen: "appearance", state: "menu" }, on: "after", after: 800, to: "back" },
  ],
};

const from = (links: readonly Link[] | undefined, screen: string) =>
  (links ?? []).filter((link) => link.from.screen === screen);

describe("copying a screen with from", () => {
  test("takes the source's links, pointing at the copy and its own states", () => {
    const result = applyOps(settings, [
      { op: "screen", id: "appearance-bottom", from: "appearance" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(from(result.file.links, "appearance-bottom")).toEqual([
      { from: { screen: "appearance-bottom", layer: "save" }, to: { screen: "done" } },
      {
        from: { screen: "appearance-bottom", layer: "more" },
        to: { screen: "appearance-bottom", state: "menu" },
      },
      { from: { screen: "appearance-bottom", state: "menu" }, on: "after", after: 800, to: "back" },
    ]);
    // The source keeps its own.
    expect(from(result.file.links, "appearance")).toHaveLength(3);
    expect(result.notes.join(" ")).toContain("Copied 3 links");
  });

  test("a copy with a new tree keeps only links whose layers and states it has", () => {
    const result = applyOps(settings, [
      {
        op: "screen",
        id: "appearance-bottom",
        from: "appearance",
        root: {
          type: "frame",
          children: [
            { id: "save", type: "text", text: "Save" },
            { type: "text", text: "More" },
          ],
        },
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // `more` is gone (its words took a new ID) and the copy has no Menu state: only Save's
    // link comes over, and nothing points at a layer the copy lacks.
    expect(from(result.file.links, "appearance-bottom")).toEqual([
      { from: { screen: "appearance-bottom", layer: "save" }, to: { screen: "done" } },
    ]);
  });

  test("a copy of a screen without links adds none", () => {
    const result = applyOps(settings, [{ op: "screen", id: "done-2", from: "done" }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(from(result.file.links, "done-2")).toEqual([]);
    expect(result.notes.join(" ")).not.toContain("Copied");
  });
});
