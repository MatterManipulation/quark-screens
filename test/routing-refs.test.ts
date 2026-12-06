import { describe, expect, test } from "vitest";
import { applyOps, type EditResult } from "../src/model/edit.js";
import { linksAt } from "../src/model/routes.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "next", type: "text", text: "Next" },
    {
      id: "bar",
      type: "frame",
      children: [{ id: "help", type: "text", text: "Help" }],
    },
  ],
};

const screen = (id: string, name: string) => ({ id, name, w: 390, h: 844, x: 0, y: 0, root });

const base = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        { ...screen("desk", "Desk"), states: [{ id: "busy", name: "Busy", delta: {} }] },
        screen("done", "Done"),
      ],
    },
  ],
} as unknown as DesignFile;

function ok(result: EditResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
}

describe("removing things drops the routes that named them", () => {
  test("a layer removed from Default loses its links in Default and every state", () => {
    const linked = ok(
      applyOps(base, [
        { op: "link", from: { screen: "desk", layer: "next" }, to: { screen: "done" } },
        { op: "link", from: { screen: "desk", state: "busy", layer: "next" }, to: null },
        { op: "link", from: { screen: "desk", layer: "help" }, to: { screen: "done" } },
        { op: "link", from: { screen: "desk" }, on: "after", after: 500, to: { screen: "done" } },
      ]),
    ).file;
    const result = ok(
      applyOps(linked, [
        { op: "remove", screen: "desk", layers: ["next", "bar"] },
        { op: "layer", screen: "desk", node: { id: "next", type: "text", text: "Cancel" } },
      ]),
    );
    expect(result.file.links).toEqual([
      { from: { screen: "desk" }, on: "after", after: 500, to: { screen: "done" } },
    ]);
    expect(result.notes.join(" ")).toContain("next");
    expect(result.notes.join(" ")).toContain("help");
  });

  test("a layer removed only in a state keeps its Default link", () => {
    const linked = ok(
      applyOps(base, [
        { op: "link", from: { screen: "desk", layer: "next" }, to: { screen: "done" } },
      ]),
    ).file;
    const result = ok(
      applyOps(linked, [{ op: "remove", screen: "desk", state: "busy", layers: ["next"] }]),
    );
    expect(result.file.links).toHaveLength(1);
  });

  test("removing the start state clears it from start, with a note", () => {
    const started = ok(
      applyOps(base, [
        { op: "start", screen: "desk", state: "busy" },
        {
          op: "link",
          from: { screen: "done" },
          on: "after",
          after: 1,
          to: { screen: "desk", state: "busy" },
        },
      ]),
    ).file;
    const result = ok(applyOps(started, [{ op: "remove_state", screen: "desk", id: "busy" }]));
    expect(result.file.start).toEqual({ screen: "desk" });
    expect(result.file.links ?? []).toEqual([]);
    expect(result.notes.join(" ")).toMatch(/start/i);
    expect(result.notes.join(" ")).toMatch(/link/i);
  });

  test("a start state that isn't a state of its screen is refused", () => {
    const result = checkFile({ ...base, start: { screen: "done", state: "busy" } });
    expect(result.ok).toBe(false);
  });

  test("removing the start screen clears start, with a note", () => {
    const started = ok(applyOps(base, [{ op: "start", screen: "done" }])).file;
    const result = ok(applyOps(started, [{ op: "remove_screen", id: "done" }]));
    expect(result.file.start).toBeUndefined();
    expect(result.notes.join(" ")).toMatch(/start/i);
  });

  test("at a state, its own link replaces Default's for the same layer", () => {
    const linked = ok(
      applyOps(base, [
        { op: "link", from: { screen: "desk", layer: "next" }, to: { screen: "done" } },
        { op: "link", from: { screen: "desk", state: "busy", layer: "next" }, to: null },
      ]),
    ).file;
    expect(linksAt(linked, { screen: "desk", state: "busy" })).toEqual([
      { from: { screen: "desk", state: "busy", layer: "next" }, to: null },
    ]);
    expect(linksAt(linked, { screen: "desk" })).toHaveLength(1);
  });
});
