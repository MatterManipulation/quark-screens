import { describe, expect, test } from "vitest";
import { answerBudget, outline, readMotion, readScreen } from "../src/answers.js";
import { findAnswer } from "../src/answers-find.js";
import { applyOps } from "../src/model/edit.js";
import type { Op } from "../src/model/op-types.js";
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

/** A layer in a read's tree, where a trimmed layer's children are a count. */
const shownNode = (tree: unknown, id: string): Node | undefined => {
  const node = tree as Node & { children?: unknown };
  if (node.id === id) return node;
  if (!Array.isArray(node.children)) return undefined;
  for (const child of node.children) {
    const found = shownNode(child, id);
    if (found) return found;
  }
  return undefined;
};

describe("read trims the layers a state hides", () => {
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

  test("a hidden frame reads as itself with a count for children, and says how to open it", () => {
    const answer = readScreen(desk, 3, menu);
    expect(layerIds(answer.tree)).toEqual(["root", "title", "menu", "note"]);
    expect(shownNode(answer.tree as Node, "menu")).toEqual({
      id: "menu",
      type: "frame",
      hidden: true,
      pad: 8,
      children: 2,
    });
    // A hidden layer with nothing inside reads whole.
    expect(shownNode(answer.tree as Node, "note")).toMatchObject({ text: "Booked" });
    expect(answer.folded).toMatch(/children.*layer.*send it whole/);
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

  test("decided on the tree shown: hidden only at a width, it is trimmed at that width alone", () => {
    const at = (fields: Record<string, unknown>, hidden: boolean): DesignFile => {
      const root = menu.root;
      const children = root.children?.map((child) =>
        child.id === "menu" ? ({ ...child, hidden, at: { desk: fields } } as Node) : child,
      );
      const screen = { ...menu, root: { ...root, children } };
      return {
        ...desk,
        breakpoints: { desk: 1280 },
        pages: [{ id: "main", name: "Main", screens: [screen] }],
      } as DesignFile;
    };
    const read = (doc: DesignFile, width?: number) =>
      readScreen(
        doc,
        3,
        doc.pages[0]?.screens[0] as Screen,
        undefined,
        undefined,
        undefined,
        0,
        false,
        width,
      );
    const deskOnly = at({ hidden: true }, false);
    expect(shownNode(read(deskOnly).tree as Node, "menu-share")).toBeTruthy();
    expect(shownNode(read(deskOnly, 1280).tree as Node, "menu")).toMatchObject({ children: 2 });
    const shownAtDesk = at({ hidden: null }, true);
    expect(shownNode(read(shownAtDesk).tree as Node, "menu")).toMatchObject({ children: 2 });
    expect(shownNode(read(shownAtDesk, 1280).tree as Node, "menu-share")).toBeTruthy();
  });

  test("a depth read is unchanged", () => {
    const answer = readScreen(desk, 3, menu, undefined, undefined, 1);
    expect(answer.tree).toMatchObject({ id: "root", children: 3 });
    expect(answer.folded).toBeUndefined();
  });

  test("a count sent back is refused, saying how to send the layers instead", () => {
    const trimmed = shownNode(readScreen(desk, 3, menu).tree, "menu");
    const shallow = readScreen(desk, 3, menu, undefined, "menu", 1).tree;
    for (const node of [trimmed, shallow]) {
      const result = applyOps(desk, [{ op: "layer", screen: "desk", node }] as Op[], {
        by: "agent",
        now: 1,
      });
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.problems[0]?.message).toBe(
          "children: 2 is the count a trimmed read shows, not layers. Read menu with layer and send its layers; leaving children out would empty it.",
        );
    }
  });

  test("a whole screen drawn out stops at the depth that fits, and says so", () => {
    const deep = (level: number): Node =>
      ({
        id: `level-${level}`,
        type: "frame",
        children:
          level > 6
            ? [{ id: `words-${level}`, type: "text", text: "Mira ".repeat(700) }]
            : [{ id: `t-${level}`, type: "text", text: "Tomas" }, deep(level + 1)],
      }) as unknown as Node;
    const screen = { id: "deep", name: "Deep", w: 390, h: 844, root: deep(1) } as Screen;
    const file = {
      tokens: { modes: ["light"], set: {} },
      pages: [{ id: "p", name: "P", screens: [screen] }],
    };
    const small = readScreen(
      file as unknown as DesignFile,
      1,
      screen,
      undefined,
      undefined,
      undefined,
      0,
      true,
    );
    expect(small.folded).toBeUndefined();
    const many = {
      ...screen,
      root: {
        ...screen.root,
        children: [1, 2, 3, 4].map((n) => ({ ...deep(1), id: `part-${n}` })),
      },
    } as Screen;
    const answer = readScreen(
      file as unknown as DesignFile,
      1,
      many,
      undefined,
      undefined,
      undefined,
      0,
      true,
    );
    expect(bytes(answer.tree)).toBeLessThanOrEqual(12 * 1024);
    expect(answer.folded).toMatch(/levels deep.*with layer/);
    const asked = readScreen(
      file as unknown as DesignFile,
      1,
      many,
      undefined,
      undefined,
      40,
      0,
      true,
    );
    expect(asked.folded).toBeUndefined();
    expect(bytes(asked.tree)).toBeGreaterThan(12 * 1024);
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
