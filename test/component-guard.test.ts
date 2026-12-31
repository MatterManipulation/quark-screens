import { describe, expect, test } from "vitest";
import { changes } from "../src/changes.js";
import { expandTree } from "../src/model/components.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { findNode } from "../src/model/states.js";
import type { Component, DesignFile, Node } from "../src/model/types.js";

const blank = (root: Node = { id: "root", type: "frame", children: [] }): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root }],
    },
  ],
});

const refusal = (doc: DesignFile, ops: readonly Op[]) => {
  const done = applyOps(doc, ops);
  if (done.ok) throw new Error("expected the batch to be refused");
  return { step: done.step, text: done.problems.map((p) => `${p.at}: ${p.message}`).join("\n") };
};

describe("a malformed component is refused before anything expands it", () => {
  test("a variant with deltas but no options names its step and props.<name>.options", () => {
    const ops = [
      {
        op: "component",
        id: "chip",
        root: {
          id: "root",
          type: "frame",
          children: [{ id: "label", type: "text", text: "Mira" }],
        },
        props: { size: { kind: "variant", default: "big", deltas: { big: { set: { pad: 8 } } } } },
      },
      {
        op: "layer",
        screen: "home",
        node: { id: "tag", type: "instance", of: "chip", props: { size: "big" } },
      },
      { op: "link", from: { screen: "home", layer: "tag/label" }, to: null },
    ] as unknown as Op[];
    const { step, text } = refusal(blank(), ops);
    expect(step).toBe(1);
    expect(text).toContain("props.size.options");
  });
});

describe("a component edit doesn't strand a link from a layer inside its instances", () => {
  const chip = (inner: string) =>
    ({
      op: "component",
      id: "chip",
      root: { id: "root", type: "frame", children: [{ id: inner, type: "text", text: "Mira" }] },
    }) as unknown as Op;
  const setup = [
    chip("label"),
    { op: "layer", screen: "home", node: { id: "tag", type: "instance", of: "chip" } },
    { op: "state", screen: "home", id: "busy" },
    { op: "link", from: { screen: "home", layer: "tag/label" }, to: null },
    { op: "link", from: { screen: "home", state: "busy", layer: "tag/label" }, to: null },
    { op: "link", from: { screen: "home", layer: "tag" }, label: "Tomas", to: null },
  ] as unknown as Op[];

  test("replacing the linked inner layer removes its links and names them", () => {
    const first = applyOps(blank(), setup);
    if (!first.ok) throw new Error(JSON.stringify(first.problems));
    const done = applyOps(first.file, [chip("title")]);
    if (!done.ok) throw new Error(JSON.stringify(done.problems));
    expect(done.file.links?.map((link) => link.from.layer)).toEqual(["tag"]);
    expect(done.notes.join("\n")).toContain("tag/label on Home");
  });

  test("also when another component draws it, or only a state does", () => {
    const ops = [
      ...setup.slice(0, 3),
      {
        op: "component",
        id: "card",
        root: { id: "root", type: "frame", children: [{ id: "in", type: "instance", of: "chip" }] },
      },
      { op: "screen", id: "away", name: "Away" },
      { op: "state", screen: "away", id: "busy" },
      {
        op: "layer",
        screen: "away",
        state: "busy",
        node: { id: "c", type: "instance", of: "card" },
      },
      { op: "link", from: { screen: "away", state: "busy", layer: "c/in/label" }, to: null },
    ] as unknown as Op[];
    const first = applyOps(blank(), ops);
    if (!first.ok) throw new Error(JSON.stringify(first.problems));
    expect(first.file.links).toHaveLength(1);
    const done = applyOps(first.file, [chip("title")]);
    if (!done.ok) throw new Error(JSON.stringify(done.problems));
    expect(done.file.links).toEqual([]);
  });

  test.each([
    ["Look", "over"],
    ["Look", "props"],
    ["over", "on"],
    ["props", "on"],
  ])("also when only a variant draws it: %s, option %s", (prop, option) => {
    const ops = [
      chip("label"),
      {
        op: "component",
        id: "card",
        root: { id: "root", type: "frame", children: [] },
        props: {
          [prop]: {
            kind: "variant",
            options: ["plain", option],
            default: "plain",
            deltas: { [option]: { add: [{ id: "in", type: "instance", of: "chip" }] } },
          },
        },
      },
      {
        op: "layer",
        screen: "home",
        node: { id: "c", type: "instance", of: "card", props: { [prop]: option } },
      },
      { op: "link", from: { screen: "home", layer: "c/in/label" }, to: null },
    ] as unknown as Op[];
    const first = applyOps(blank(), ops);
    if (!first.ok) throw new Error(JSON.stringify(first.problems));
    expect(first.file.links).toHaveLength(1);
    const done = applyOps(first.file, [chip("title")]);
    if (!done.ok) throw new Error(JSON.stringify(done.problems));
    expect(done.file.links ?? []).toEqual([]);
    expect(done.notes.join("\n")).toContain("c/in/label on Home");
  });
});

describe("a slot on the component's root", () => {
  test("draws the instance's own content inside the root", () => {
    const doc: DesignFile = {
      ...blank({
        id: "root",
        type: "frame",
        children: [
          {
            id: "card",
            type: "instance",
            of: "panel",
            children: [{ id: "note", type: "text", text: "Tomas" }],
          },
        ],
      }),
      components: {
        panel: {
          name: "Panel",
          root: { id: "root", type: "frame", pad: 12, children: [] },
          props: { body: { kind: "slot", layer: "root" } },
        },
      },
    };
    const card = findNode(
      expandTree(doc.pages[0]?.screens[0]?.root as Node, doc.components),
      "card",
    );
    expect(card?.children?.map((child) => child.id)).toEqual(["note"]);
  });
});

describe("the drawn-layer cap", () => {
  test("holds in a named state too", () => {
    const many = (count: number, make: (n: number) => Node): Node => ({
      id: "root",
      type: "frame",
      children: Array.from({ length: count }, (_, n) => make(n)),
    });
    const doc: DesignFile = {
      ...blank(),
      components: {
        leaf: { name: "Leaf", root: many(300, (n) => ({ id: `f${n}`, type: "frame" })) },
        mid: {
          name: "Mid",
          root: many(12, (n) => ({ id: `l${n}`, type: "instance", of: "leaf" })),
        },
      },
    };
    const add = Array.from({ length: 3 }, (_, n) => ({ id: `m${n}`, type: "instance", of: "mid" }));
    const { text } = refusal(doc, [
      { op: "state", screen: "home", id: "full" },
      ...add.map((node) => ({ op: "layer", screen: "home", state: "full", node }) as Op),
    ]);
    expect(text).toContain("screens/home/full: Instances draw more than 8000 layers here.");
  });
});

describe("what a component-only change counts as changed", () => {
  test("every screen drawing it, through another component or a state, is a changed screen", () => {
    const inner = (text: string): Component => ({
      name: "Label",
      root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text }] },
    });
    const wrap = {
      name: "Wrap",
      root: { id: "root", type: "frame", children: [{ id: "l", type: "instance", of: "label" }] },
    } as const;
    const base: DesignFile = {
      ...blank(),
      components: { label: inner("Mira"), wrap: wrap as never },
      pages: [
        {
          id: "main",
          name: "Main",
          screens: [
            {
              id: "plain",
              name: "Plain",
              w: 390,
              h: 844,
              x: 0,
              y: 0,
              root: { id: "root", type: "frame" },
            },
            {
              id: "deep",
              name: "Deep",
              w: 390,
              h: 844,
              x: 500,
              y: 0,
              root: {
                id: "root",
                type: "frame",
                children: [{ id: "w", type: "instance", of: "wrap" }],
              },
            },
            {
              id: "later",
              name: "Later",
              w: 390,
              h: 844,
              x: 1000,
              y: 0,
              root: { id: "root", type: "frame", children: [] },
              states: [
                {
                  id: "on",
                  name: "On",
                  delta: { add: [{ id: "x", type: "instance", of: "label" }] },
                },
              ],
            },
          ],
        },
      ],
    };
    const proposed: DesignFile = {
      ...base,
      components: { ...base.components, label: inner("Tomas") },
    };
    expect(changes(base, proposed).screens).toEqual(["deep", "later"]);
  });
});

describe("a refused link is named, not numbered", () => {
  test("names the step that wrote it and the link from screen/layer to its target", () => {
    const doc: DesignFile = {
      ...blank({
        id: "root",
        type: "frame",
        children: [{ id: "save", type: "text", text: "Save" }],
      }),
      links: Array.from({ length: 5 }, () => ({
        from: { screen: "home" },
        on: "after" as const,
        after: 10,
        to: null,
      })),
    };
    const { step, text } = refusal(doc, [
      { op: "layer", screen: "home", node: { id: "more", type: "text", text: "Tomas" } },
      { op: "link", from: { screen: "home", layer: "save" }, on: "event", to: "back" } as Op,
      { op: "layer", screen: "home", node: { id: "end", type: "text", text: "Mira" } },
    ]);
    expect(step).toBe(2);
    expect(text).not.toMatch(/links\/\d/);
    expect(text).toContain("link from home/save → back: event: name the outside event");
  });
});
