// The side panel's counts: how many layers use each picture and each token, first and after edits.
import { describe, expect, test } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import type { Component, DesignFile, Node, Screen } from "../src/model/types.js";
import { findUses, pictureUses } from "../src/model/uses.js";
import { layerUses } from "../ui/editor/tokens/model.js";

const picture = { name: "a.png", type: "image/png" as const, w: 40, h: 40, bytes: 120 };
const image = (id: string, src?: Node["src"]): Node =>
  ({ id, type: "image", w: 40, h: 40, ...(src && { src }) }) as Node;
const screen = (id: string, children: Node[], states?: Screen["states"]): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", fill: "{color.paper}", children },
  ...(states && { states }),
});
const file = (screens: Screen[], more: Partial<DesignFile>): DesignFile => ({
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: Object.fromEntries(
      ["paper", "ink", "loud"].map((name) => [
        `color.${name}`,
        { type: "color" as const, value: "#111111" },
      ]),
    ),
  },
  pages: [{ id: "p1", name: "Page", screens }],
  ...more,
});

describe("picture uses", () => {
  test("every picture counts what a search for it finds", () => {
    const badge: Component = { name: "Badge", root: image("art", "kit-art") };
    const card: Component = {
      name: "Card",
      root: { id: "card", type: "frame", children: [image("pic", "day")] },
      props: {
        look: {
          kind: "variant",
          options: ["plain", "night"],
          default: "plain",
          deltas: { night: { edit: [{ id: "pic", delta: { set: { src: "night" } } }] } },
        },
      },
    };
    const doc = file(
      [
        screen(
          "home",
          [
            { ...image("hero", { light: "day", dark: "night" }), at: { desk: { src: "wide" } } },
            { id: "one", type: "instance", of: "card", over: { pic: { src: "detail" } } },
            { id: "two", type: "instance", of: "kit.badge", over: { art: { src: "detail" } } },
          ] as Node[],
          [
            { id: "same", name: "Same", delta: {} },
            {
              id: "late",
              name: "Late",
              delta: {
                edit: [{ id: "hero", delta: { set: { src: { light: "day", dark: "late" } } } }],
                add: [image("extra", "wide")],
              },
            },
          ],
        ),
      ],
      {
        breakpoints: { desk: 1000 },
        components: { card },
        libraries: { kit: { file: "kit", title: "Kit", rev: 1, components: { badge } } },
        assets: Object.fromEntries(
          ["day", "night", "wide", "detail", "late", "kit-art", "unused"].map((id) => [
            id,
            picture,
          ]),
        ),
      },
    );
    const counts = pictureUses(doc);
    const ids = Object.keys(doc.assets ?? {});
    expect(ids.map((id) => [id, counts.get(id) ?? 0])).toEqual(
      ids.map((id) => [id, findUses(doc, { kind: "picture", key: id }).length]),
    );
    expect(Object.fromEntries(counts)).toEqual({ day: 2, night: 2, wide: 2, detail: 2, late: 1 });
  });
});

describe("token uses after an edit", () => {
  const chip = (fill: string): Component => ({
    name: "Chip",
    root: { id: "chip", type: "frame", fill, children: [] },
  });
  const words = (id: string): Node => ({ id, type: "text", text: "Mira", color: "{color.ink}" });
  const start = () =>
    file(
      [
        screen(
          "home",
          [words("title"), { id: "tag", type: "instance", of: "chip" }],
          [
            {
              id: "busy",
              name: "Busy",
              delta: { edit: [{ id: "title", delta: { set: { color: "{color.loud}" } } }] },
            },
          ],
        ),
        screen("away", [words("note"), { id: "tag", type: "instance", of: "chip" }]),
      ],
      { components: { chip: chip("{color.ink}") } },
    );
  /** The counts after `ops`, on a file that was counted before them. */
  const after = (...ops: Op[]) => {
    const doc = start();
    expect(Object.fromEntries(layerUses(doc))).toEqual({
      "color.paper": 2,
      "color.ink": 5,
      "color.loud": 1,
    });
    const next = applyOps(doc, ops);
    if (!next.ok) throw new Error(JSON.stringify(next.problems));
    return Object.fromEntries(layerUses(next.file));
  };

  test("a screen's", () => {
    expect(
      after({ op: "set", screen: "away", layers: ["note"], fields: { color: "{color.loud}" } }),
    ).toEqual({ "color.paper": 2, "color.ink": 4, "color.loud": 2 });
  });

  test("a component's, on every screen that draws it", () => {
    expect(after({ op: "component", id: "chip", root: chip("{color.loud}").root })).toEqual({
      "color.paper": 2,
      "color.ink": 2,
      "color.loud": 4,
    });
  });

  test("a token's new name", () => {
    expect(after({ op: "rename_token", from: "color.ink", to: "color.text" })).toEqual({
      "color.paper": 2,
      "color.text": 5,
      "color.loud": 1,
    });
  });

  test("a removed state's", () => {
    expect(after({ op: "remove_state", screen: "home", id: "busy" })).toEqual({
      "color.paper": 2,
      "color.ink": 5,
    });
  });

  test("a changed component's, on the screens it reaches and no other", () => {
    const box = (id: string, children: Node[], fill?: string): Component => ({
      name: id,
      root: { id, type: "frame", ...(fill && { fill }), children } as Node,
    });
    const place = (of: string): Node => ({ id: `a-${of}`, type: "instance", of }) as Node;
    // "row" holds a dot; "menu" holds one only in a variant whose names are a layer's own fields.
    const menu: Component = {
      ...box("menu", []),
      props: {
        props: {
          kind: "variant",
          options: ["none", "over"],
          default: "over",
          deltas: { over: { add: [place("dot")] } },
        },
      },
    };
    const doc = file(
      [
        screen("straight", [place("dot")]),
        screen("nested", [place("row")]),
        screen("variant", [place("menu")]),
        screen("state", [], [{ id: "on", name: "On", delta: { add: [place("dot")] } }]),
        screen("library", [place("kit.dot")]),
        screen("missing", [place("late")]),
      ],
      {
        components: { dot: box("dot", [], "{color.ink}"), row: box("row", [place("dot")]), menu },
        libraries: {
          kit: { file: "kit", title: "Kit", rev: 1, components: { dot: box("dot", []) } },
        },
      },
    );
    const uses = (from: DesignFile, name: string) => layerUses(from).get(name) ?? 0;
    // The dot itself, the four screens that draw it, and the menu's variant doesn't expand.
    expect(uses(doc, "color.ink")).toBe(5);
    // As an agent's edit arrives: every component a new object, the screens the same ones.
    const components = structuredClone(doc.components ?? {});
    const loud = { ...components, dot: box("dot", [], "{color.loud}") };
    const changed = { ...doc, components: loud };
    expect(uses(changed, "color.loud")).toBe(5);
    expect(uses(changed, "color.ink")).toBe(0);
    // A component that was missing, one taken out, and a library's.
    const late = { ...changed, components: { ...loud, late: box("late", [], "{color.ink}") } };
    expect(uses(late, "color.ink")).toBe(2);
    const { dot: _, ...rest } = loud;
    expect(uses({ ...changed, components: rest }, "color.loud")).toBe(0);
    const kit = {
      file: "kit",
      title: "Kit",
      rev: 2,
      components: { dot: box("dot", [], "{color.ink}") },
    };
    expect(uses({ ...changed, libraries: { kit } }, "color.ink")).toBe(2);
    // Undone: the first file's own counts again.
    expect(uses(doc, "color.ink")).toBe(5);
  });
});
