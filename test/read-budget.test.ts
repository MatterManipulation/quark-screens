import { describe, expect, test } from "vitest";
import { answerBudget, outline, readMotion, readScreen } from "../src/answers.js";
import { findAnswer } from "../src/answers-find.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Link, Node, Screen } from "../src/model/types.js";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

const row = (index: number): Node => ({
  id: `row-${index}`,
  type: "text",
  text: `Mira's studio desk booking number ${index}, kept for Tomas`,
  size: 15,
  weight: 500,
  color: "{color.text}",
  leading: 1.4,
  w: "fill",
});

const wide: Screen = {
  id: "list",
  name: "List",
  w: 390,
  h: "hug",
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    gap: 8,
    pad: 16,
    children: [
      { id: "head", type: "frame", children: [{ id: "title", type: "text", text: "Bookings" }] },
      ...Array.from({ length: 470 }, (_, index) => row(index)),
    ],
  },
};

const links: Link[] = [
  { from: { screen: "list", layer: "title" }, to: "back" },
  ...Array.from({ length: 470 }, (_, index) => ({
    from: { screen: "list", layer: `row-${index}` },
    label: `Open booking ${index}`,
    to: { screen: "list" },
  })),
  { from: { screen: "list" }, on: "after" as const, after: 2000, to: null },
];

const file = {
  format: 2,
  tokens: { modes: ["light"], set: { "color.text": { type: "color", value: "#111111" } } },
  pages: [{ id: "main", name: "Main", screens: [wide] }],
  links,
} as unknown as DesignFile;

const layerIds = (tree: unknown): string[] => {
  const node = tree as { id: string; children?: unknown };
  return [
    node.id,
    ...(Array.isArray(node.children) ? node.children.flatMap((child) => layerIds(child)) : []),
  ];
};

describe("read answers stay inside the byte budget", () => {
  test("a flat list of 470 text layers read at depth 2 pages under 48 KB", () => {
    const first = readScreen(file, 3, wide, undefined, undefined, 2);
    expect(bytes(first)).toBeLessThanOrEqual(answerBudget);
    expect(first.cursor).toBeGreaterThan(0);
    expect(first.more).toBeTruthy();
  });

  test("following the cursor returns every layer once", () => {
    const seen: string[] = [];
    let cursor: number | undefined = 0;
    for (let page = 0; cursor !== undefined && page < 20; page++) {
      const answer = readScreen(file, 3, wide, undefined, undefined, undefined, cursor);
      expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
      const ids = layerIds(answer.tree).filter((id) => id !== "root");
      seen.push(...ids);
      cursor = answer.cursor;
    }
    const expected = layerIds(wide.root).filter((id) => id !== "root");
    expect(seen).toEqual(expected);
  });

  test("only links from layers in the returned part (or below its depth) come with it", () => {
    const head = readScreen(file, 3, wide, undefined, "head");
    expect(head.links).toEqual([{ layer: "title", to: "back" }]);
    const first = readScreen(file, 3, wide, undefined, undefined, 2);
    // A shallow read still carries links from layers below its depth inside the returned part.
    const returned = new Set(
      layerIds(first.tree).flatMap((id) => {
        const node = findNode(wide.root, id);
        return node ? layerIds(node) : [id];
      }),
    );
    expect(
      first.links.every((link) => !("layer" in link) || returned.has(String(link.layer))),
    ).toBe(true);
    expect(first.links.some((link) => link.on === "after")).toBe(true);
  });

  test("a small screen comes whole, without a cursor", () => {
    const answer = readScreen(file, 3, wide, undefined, "head");
    expect(answer.cursor).toBeUndefined();
    expect(layerIds(answer.tree)).toEqual(["head", "title"]);
  });

  test("outline pages screens under the budget", () => {
    const many = {
      ...file,
      links: [],
      pages: [
        {
          id: "main",
          name: "Main",
          screens: Array.from({ length: 400 }, (_, index) => ({
            ...wide,
            id: `screen-${index}`,
            name: `Studio desk screen ${index} for Mira and Tomas`.padEnd(120, "x"),
            root: { id: "root", type: "frame", children: [] },
            states: Array.from({ length: 30 }, (_, n) => ({
              id: `state-${n}-of-screen-${index}`,
              name: "S",
              delta: {},
            })),
          })),
        },
      ],
    } as unknown as DesignFile;
    const seen: string[] = [];
    let cursor: number | undefined = 0;
    for (let page = 0; cursor !== undefined && page < 50; page++) {
      const answer = outline(many, 1, undefined, cursor);
      expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
      seen.push(...answer.pages.flatMap((item) => item.screens.map((screen) => screen.id)));
      cursor = answer.cursor;
    }
    expect(seen).toHaveLength(400);
    expect(new Set(seen).size).toBe(400);
  });

  test("find stays under the budget", () => {
    const answer = findAnswer(file, "booking");
    expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
    expect(Object.keys(answer).slice(0, 4)).toEqual(["find", "kind", "uses", "where"]);
  });
});

describe("read folds the layers a state hides", () => {
  const menu: Screen = {
    id: "desk",
    name: "Desk",
    w: 390,
    h: 844,
    x: 0,
    y: 0,
    root: {
      id: "root",
      type: "frame",
      children: [
        { id: "title", type: "text", text: "Mira's desk" },
        {
          id: "menu",
          type: "frame",
          hidden: true,
          pad: 8,
          children: [
            { id: "menu-rename", type: "text", text: "Rename" },
            {
              id: "menu-more",
              type: "frame",
              children: [{ id: "menu-share", type: "text", text: "Share with Tomas" }],
            },
          ],
        },
        { id: "note", type: "text", text: "Booked", hidden: true },
      ],
    },
    states: [
      {
        id: "open",
        name: "Menu open",
        delta: { edit: [{ id: "menu", delta: { set: { hidden: null } } }] },
      },
    ],
  };
  const desk = {
    ...file,
    pages: [{ id: "main", name: "Main", screens: [menu] }],
    links: [{ from: { screen: "desk", layer: "menu-share" }, to: "back" }],
  } as unknown as DesignFile;

  test("a hidden frame reads as its id, type and layer count, and says how to open it", () => {
    const answer = readScreen(desk, 3, menu);
    expect(layerIds(answer.tree)).toEqual(["root", "title", "menu", "note"]);
    expect(findNode(answer.tree as Node, "menu")).toEqual({
      id: "menu",
      type: "frame",
      hidden: true,
      layers: 3,
    });
    // A hidden layer with nothing inside reads whole.
    expect(findNode(answer.tree as Node, "note")).toMatchObject({ text: "Booked" });
    expect(answer.folded).toMatch(/layer/);
    // Links from inside it still come with the screen.
    expect(answer.links).toEqual([{ layer: "menu-share", to: "back" }]);
  });

  test("read with its layer, or in the state that shows it, it opens as before", () => {
    const opened = readScreen(desk, 3, menu, undefined, "menu");
    expect(layerIds(opened.tree)).toEqual(["menu", "menu-rename", "menu-more", "menu-share"]);
    expect(opened.folded).toBeUndefined();
    const shown = readScreen(desk, 3, menu, "open");
    expect(layerIds(shown.tree)).toContain("menu-share");
    expect(shown.folded).toBeUndefined();
  });

  test("outline says how many layers each screen has, hidden ones too", () => {
    const answer = outline(desk, 3);
    expect(answer.pages[0]?.screens[0]).toMatchObject({ id: "desk", layers: 7 });
  });

  test("read with motion returns its summary first and source only on request", () => {
    const code = `export default function mount() { return { frame() {}, dispose() {} }; }\n// ${"x".repeat(25_000)}`;
    const withMotion = {
      ...file,
      motions: {
        nucleus: {
          name: "Nucleus",
          code,
          fps: 60,
          tokens: ["color.text"],
          params: { speed: { kind: "number", min: 0, max: 2, default: 1 } },
        },
      },
    } as unknown as DesignFile;
    const summary = readMotion(withMotion, 4, "nucleus");
    expect(summary).toBeDefined();
    expect(summary?.motion.code).toBeUndefined();
    expect(summary?.motion.codeBytes).toBe(new TextEncoder().encode(code).byteLength);
    expect(summary?.motion.tokens).toEqual(["color.text"]);
    expect(summary?.motion.params).toEqual({
      speed: { kind: "number", min: 0, max: 2, default: 1 },
    });
    expect(summary?.source).toContain("source: true");
    expect(bytes(summary)).toBeLessThan(500);
    const full = readMotion(withMotion, 4, "nucleus", true);
    expect(full?.motion.code).toBe(code);
    expect(full?.source).toBeUndefined();
    expect(Object.keys(full?.motion ?? {})).toEqual([
      "id",
      "name",
      "fps",
      "params",
      "tokens",
      "codeBytes",
      "code",
    ]);
  });
});
