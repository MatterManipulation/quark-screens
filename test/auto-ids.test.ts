// Auto IDs made from the same words never collide, and a problem
// with a layer the agent never named says which layer by its words.
import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { stateTree } from "../src/model/states.js";
import type { DesignFile, Node } from "../src/model/types.js";

const tokens = { modes: ["light"], set: {} } as const;

function file(root: Node): DesignFile {
  return {
    format: 2,
    tokens,
    pages: [
      {
        id: "main",
        name: "Home",
        screens: [{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root }],
      },
    ],
  } as DesignFile;
}

const blank: Node = { id: "root", type: "frame", children: [] };

function ids(node: Node, into: string[] = []): string[] {
  into.push(node.id);
  for (const child of node.children ?? []) ids(child, into);
  return into;
}

describe("auto IDs", () => {
  test("an unnamed layer never takes an ID named later in the same tree", () => {
    const result = applyOps(file(blank), [
      {
        op: "screen",
        id: "home",
        root: {
          type: "frame",
          children: [
            { type: "text", text: "Open" },
            { id: "open", type: "text", text: "Open" },
          ],
        },
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const root = screenById(result.file, "home")?.root as Node;
    expect(ids(root)).toEqual(["root", "open-2", "open"]);
  });

  test("a Default layer never takes the ID of a layer a state added", () => {
    const start = applyOps(file(blank), [
      { op: "state", screen: "home", id: "menu", name: "Menu" },
      { op: "layer", screen: "home", state: "menu", node: { type: "text", text: "Open" } },
      { op: "layer", screen: "home", node: { type: "text", text: "Open" } },
    ]);
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const screen = screenById(start.file, "home");
    if (!screen) throw new Error("no screen");
    expect(ids(stateTree(screen, "menu")).sort()).toEqual(["open", "open-2", "root"]);
  });

  test("replacing a root keeps clear of layers its states added", () => {
    const start = applyOps(file(blank), [
      { op: "state", screen: "home", id: "menu", name: "Menu" },
      { op: "layer", screen: "home", state: "menu", node: { type: "text", text: "Open" } },
    ]);
    if (!start.ok) throw new Error("setup");
    const result = applyOps(start.file, [
      {
        op: "screen",
        id: "home",
        root: { type: "frame", children: [{ type: "text", text: "Open" }] },
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const screen = screenById(result.file, "home");
    if (!screen) throw new Error("no screen");
    expect(ids(stateTree(screen, "menu")).sort()).toEqual(["open", "open-2", "root"]);
  });

  test("a problem on a generated ID names the layer by its words", () => {
    const result = applyOps(file(blank), [
      {
        op: "screen",
        id: "home",
        root: { type: "frame", children: [{ type: "text", text: "Open", size: "huge" }] },
      },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const problem = result.problems[0];
    expect(`${problem?.at}: ${problem?.message}`).toContain('the text "Open"');
  });
});
