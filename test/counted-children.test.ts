// A trimmed read's count for children, sent back, is refused in words before any tree walks it,
// on screens with states and later in a batch too (these used to crash the edit).
import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import type { Op } from "../src/model/op-types.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile, Screen } from "../src/model/types.js";

const blank = blankFile("neutral");
const start = blank.pages[0]?.screens[0] as Screen;
const root = {
  id: "root",
  type: "frame",
  children: [
    {
      id: "menu",
      type: "frame",
      hidden: true,
      children: [
        { id: "rename", type: "text", text: "Rename" },
        { id: "share", type: "text", text: "Share with Tomas" },
      ],
    },
  ],
};
const open = {
  id: "open",
  name: "Menu open",
  delta: { edit: [{ id: "menu", delta: { set: { hidden: null } } }] },
};
const fileWith = (states?: readonly unknown[]) =>
  ({
    ...blank,
    pages: [{ ...blank.pages[0], screens: [{ ...start, root, ...(states && { states }) }] }],
  }) as unknown as DesignFile;
/** The menu as a trimmed read shows it. */
const trimmed = { id: "menu", type: "frame", hidden: true, children: 2 };
const words =
  "children: 2 is the count a trimmed read shows, not layers. Read menu with layer and send its layers; leaving children out would empty it.";
const refusal = (doc: DesignFile, ops: readonly unknown[]) => {
  const result = applyOps(doc, ops as Op[], { by: "agent", now: 1 });
  return result.ok ? undefined : result.problems[0]?.message;
};

describe("a count sent back for children", () => {
  test("in a layer edit on a screen with states", () => {
    const ops = [{ op: "layer", screen: start.id, node: trimmed }];
    expect(refusal(fileWith([open]), ops)).toBe(words);
  });

  test("in a layer edit in a state", () => {
    const ops = [{ op: "layer", screen: start.id, state: "open", node: trimmed }];
    expect(refusal(fileWith([open]), ops)).toBe(words);
  });

  test("in a screen edit's root on a screen with states", () => {
    const ops = [{ op: "screen", id: start.id, root: { ...root, children: [trimmed] } }];
    expect(refusal(fileWith([open]), ops)).toBe(words);
  });

  test("with another edit after it in the batch", () => {
    const ops = [
      { op: "layer", screen: start.id, node: trimmed },
      { op: "set", screen: start.id, layers: ["rename"], fields: { text: "Rename desk" } },
    ];
    expect(refusal(fileWith(), ops)).toBe(words);
  });

  test("in a component's root", () => {
    const ops = [{ op: "component", id: "card", root: { ...root, children: [trimmed] } }];
    expect(refusal(fileWith(), ops)).toBe(words);
  });

  test("in a component variant's delta", () => {
    const ops = [
      {
        op: "component",
        id: "card",
        root: { id: "root", type: "frame", children: [{ id: "label", type: "text", text: "Hi" }] },
        props: {
          state: {
            kind: "variant",
            options: ["rest", "open"],
            default: "rest",
            deltas: { open: { add: [{ parent: "root", node: trimmed }] } },
          },
        },
      },
    ];
    expect(refusal(fileWith(), ops)).toBe(words);
  });

  test("a number an instance's own prop or a canvas's own param is named children stays", () => {
    const named = [
      { id: "card", type: "instance", of: "card", props: { children: 2 } },
      { id: "art", type: "canvas", motion: "stars", params: { children: 2 } },
    ];
    for (const node of named) {
      const ops = [{ op: "layer", screen: start.id, node }];
      expect(refusal(fileWith([open]), ops) ?? "").not.toContain("trimmed read");
    }
  });

  test("a delta's set is fields, not a layer: these words are not for it", () => {
    const ops = [
      {
        op: "component",
        id: "card",
        root: { id: "root", type: "frame", children: [{ id: "label", type: "text", text: "Hi" }] },
        props: {
          state: {
            kind: "variant",
            options: ["rest", "open"],
            default: "rest",
            deltas: { open: { set: { children: 2 } } },
          },
        },
      },
    ];
    expect(refusal(fileWith(), ops) ?? "").not.toContain("trimmed read");
  });

  test("a data row may have a field named children", () => {
    const ops = [{ op: "data", id: "people", samples: { some: [{ name: "Ana", children: 2 }] } }];
    expect(refusal(fileWith(), ops) ?? "").not.toContain("trimmed read");
  });
});
