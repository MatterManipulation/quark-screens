// What read returns is safe to send back: a folded hidden layer is kept as stored, and an
// edit that would drop the contents of one the agent only saw folded is refused.
import { describe, expect, test } from "vitest";
import { readScreen } from "../src/answers.js";
import { applyOps } from "../src/model/edit.js";
import type { Op } from "../src/model/op-types.js";
import { blankFile } from "../src/model/starters.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    {
      id: "bar",
      type: "frame",
      children: [
        { id: "title", type: "text", text: "Mira's desk" },
        {
          id: "menu",
          type: "frame",
          hidden: true,
          children: [
            { id: "rename", type: "text", text: "Rename" },
            { id: "menu-share", type: "text", text: "Share with Tomas" },
          ],
        },
      ],
    },
  ],
};

const blank = blankFile("neutral");
const start = blank.pages[0]?.screens[0] as Screen;
const desk: DesignFile = {
  ...blank,
  start: { screen: "desk" },
  pages: [{ id: "page-1", name: "Page 1", screens: [{ ...start, id: "desk", root }] }],
  links: [{ from: { screen: "desk", layer: "menu-share" }, to: "back" }],
};
const screenOf = (doc: DesignFile) => doc.pages[0]?.screens[0] as Screen;
/** The bar as read shows it: the menu folded. */
const readBar = () =>
  findNode(readScreen(desk, 1, screenOf(desk)).tree as Node, "bar") as unknown as Node;
const edit = (ops: readonly unknown[]) => applyOps(desk, ops as Op[], { by: "agent", now: 1 });
const problemOf = (result: ReturnType<typeof edit>) =>
  result.ok ? undefined : result.problems[0]?.message;

describe("a folded layer sent back", () => {
  test("a subtree read with folds and sent back unchanged changes nothing", () => {
    const result = edit([{ op: "layer", screen: "desk", node: readBar() }]);
    expect(problemOf(result)).toBeUndefined();
    if (!result.ok) return;
    expect(screenOf(result.file).root).toEqual(root);
    expect(result.file.links).toEqual(desk.links);
  });

  test("kept as stored under a parent the edit changes", () => {
    const bar = readBar();
    const changed = {
      ...bar,
      gap: 12,
      children: [
        { id: "title", type: "text", text: "Tomas's desk" },
        ...(bar.children ?? []).slice(1),
      ],
    };
    const result = edit([{ op: "layer", screen: "desk", node: changed }]);
    expect(problemOf(result)).toBeUndefined();
    if (!result.ok) return;
    const after = screenOf(result.file).root;
    expect(findNode(after, "title")).toMatchObject({ text: "Tomas's desk" });
    expect(findNode(after, "menu")).toEqual(findNode(root, "menu"));
    expect(result.file.links).toEqual(desk.links);
  });

  test("the whole tree sent back as a screen's root keeps it too", () => {
    const tree = readScreen(desk, 1, screenOf(desk)).tree;
    const result = edit([{ op: "screen", id: "desk", root: tree }]);
    expect(problemOf(result)).toBeUndefined();
    if (result.ok) expect(screenOf(result.file).root).toEqual(root);
  });

  test("a folded layer that isn't on the screen is refused in words that say so", () => {
    const bar = readBar();
    const stray = { id: "drawer", type: "frame", hidden: true, layers: 4 };
    const result = edit([
      { op: "layer", screen: "desk", node: { ...bar, children: [...(bar.children ?? []), stray] } },
    ]);
    expect(problemOf(result)).toMatch(/drawer.*folded.*no frame drawer/);
  });
});

describe("hidden contents the agent never saw", () => {
  test("replacing the parent without the folded layer is refused, with what to do", () => {
    const bar = readBar();
    const result = edit([
      { op: "layer", screen: "desk", node: { ...bar, children: bar.children?.slice(0, 1) } },
    ]);
    const words = problemOf(result);
    expect(words).toMatch(/menu/);
    expect(words).toMatch(/read it with layer/i);
    expect(words).toMatch(/remove it by its own ID/i);
  });

  test("the folded layer sent without its count and without children is refused", () => {
    const bar = readBar();
    const bare = { id: "menu", type: "frame", hidden: true };
    const result = edit([
      { op: "layer", screen: "desk", node: { ...bar, children: [bar.children?.[0], bare] } },
    ]);
    expect(problemOf(result)).toMatch(/menu.*read it with layer/i);
  });

  test("removing it by its own ID still works", () => {
    const result = edit([{ op: "remove", screen: "desk", layers: ["menu"] }]);
    expect(problemOf(result)).toBeUndefined();
    if (result.ok) expect(findNode(screenOf(result.file).root, "menu-share")).toBeUndefined();
  });

  test("sent whole, as read with layer, it is the agent's to change", () => {
    const opened = readScreen(desk, 1, screenOf(desk), undefined, "bar").tree as unknown as Node;
    const menu = findNode(opened, "menu") as Node;
    const fewer = { ...menu, children: menu.children?.slice(0, 1) };
    const result = edit([
      { op: "layer", screen: "desk", node: { ...opened, children: [opened.children?.[0], fewer] } },
    ]);
    expect(problemOf(result)).toBeUndefined();
    if (result.ok) expect(findNode(screenOf(result.file).root, "menu-share")).toBeUndefined();
  });
});

describe("read and edit agree on what is folded", () => {
  test("a layer hidden only at a width reads whole there, so what it holds is seen", () => {
    const bar = findNode(root, "bar") as Node;
    const menu = findNode(root, "menu") as Node;
    const wide: DesignFile = {
      ...desk,
      breakpoints: { desk: 1280 },
      pages: [
        {
          id: "page-1",
          name: "Page 1",
          screens: [
            {
              ...screenOf(desk),
              root: {
                ...root,
                children: [
                  {
                    ...bar,
                    children: [
                      bar.children?.[0] as Node,
                      { ...menu, hidden: undefined, at: { desk: { hidden: true } } } as Node,
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const answer = readScreen(
      wide,
      1,
      screenOf(wide),
      undefined,
      undefined,
      undefined,
      0,
      false,
      1280,
    );
    expect(answer.folded).toBeUndefined();
    expect(findNode(answer.tree as Node, "menu-share")).toBeTruthy();
  });

  test("a hidden layer read with layer is the agent's to replace, even with nothing", () => {
    const menu = readScreen(desk, 1, screenOf(desk), undefined, "menu").tree as unknown as Node;
    expect(findNode(menu, "menu-share")).toBeTruthy();
    const result = edit([
      { op: "layer", screen: "desk", node: { id: "menu", type: "frame", hidden: true } },
    ]);
    expect(problemOf(result)).toBeUndefined();
    if (result.ok) expect(findNode(screenOf(result.file).root, "menu-share")).toBeUndefined();
  });

  test("a new unnamed layer beside a folded one gets an ID clear of what the fold keeps", () => {
    const bar = readBar();
    const label = { type: "text", text: "Rename" };
    const result = edit([
      { op: "layer", screen: "desk", node: { ...bar, children: [...(bar.children ?? []), label] } },
    ]);
    expect(problemOf(result)).toBeUndefined();
    if (!result.ok) return;
    const after = screenOf(result.file).root;
    expect(findNode(after, "menu")).toEqual(findNode(root, "menu"));
    const made = (findNode(after, "bar") as Node).children?.at(-1);
    expect(made).toMatchObject({ type: "text", text: "Rename" });
    expect(made?.id).not.toBe("rename");
  });
});
