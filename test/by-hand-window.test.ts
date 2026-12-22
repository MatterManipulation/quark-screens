import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import type { FileSummary } from "../src/service.js";
import { screenInView, statesThere } from "../ui/editor/board-view.js";
import { emptyFrames } from "../ui/editor/EmptyFrames.js";
import { changedSince, fileOrder } from "../ui/editor/file-order.js";
import {
  deletePageOps,
  duplicateScreenOps,
  moveScreenOps,
  moveToNewPageOps,
  newPageOps,
} from "../ui/editor/screen-acts.js";
import { typedToken } from "../ui/editor/tokens/typed.js";
import { treeDropOps, zoneAt } from "../ui/editor/tree-drop.js";

const tree: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "hero", type: "text", text: "Fix it yourself." },
    { id: "price", type: "frame", children: [{ id: "amount", type: "text", text: "€5" }] },
    { id: "cards", type: "frame", dir: "row", children: [] },
  ],
};
const scope = { screen: "home" };

describe("the states picked on the board", () => {
  const added = { op: "state", screen: "home", id: "s1", name: "State 1" } as const;
  const doc: DesignFile = {
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root: tree }],
      },
    ],
  };

  test("a state undone is left for Default, and comes back when it is redone", () => {
    const edited = applyOps(doc, [added]);
    if (!edited.ok) throw new Error("the state wasn't added");
    const picked = { home: "s1" };
    expect(statesThere(edited.file, picked)).toBe(picked);
    expect(statesThere(doc, picked)).toEqual({});
  });

  test("a pick waits for its file, and for a screen not in it yet", () => {
    const picked = { elsewhere: "s1" };
    expect(statesThere(undefined, picked)).toBe(picked);
    expect(statesThere(doc, picked)).toBe(picked);
  });
});

describe("layer tree drag", () => {
  test("a frame's middle takes the layer into it; its edges and other rows place it beside", () => {
    expect(zoneAt(2, 24, true, false)).toBe("before");
    expect(zoneAt(12, 24, true, false)).toBe("into");
    expect(zoneAt(22, 24, true, false)).toBe("after");
    expect(zoneAt(12, 24, false, false)).toBe("after");
    expect(zoneAt(2, 24, false, true)).toBe("into");
  });

  test("dropping into a frame moves the layer there, at its end", () => {
    expect(treeDropOps(tree, scope, "price", "cards", "into")).toEqual([
      { op: "move", screen: "home", layer: "price", parent: "cards", at: 0 },
    ]);
    expect(treeDropOps(tree, scope, "hero", "amount", "after")).toEqual([
      { op: "move", screen: "home", layer: "hero", parent: "price", at: 1 },
    ]);
  });

  test("reordering counts places without the dragged layer; a drop that changes nothing is none", () => {
    expect(treeDropOps(tree, scope, "hero", "cards", "after")).toEqual([
      { op: "move", screen: "home", layer: "hero", parent: "root", at: 2 },
    ]);
    expect(treeDropOps(tree, scope, "hero", "price", "before")).toBeUndefined();
    expect(treeDropOps(tree, scope, "price", "amount", "into")).toBeUndefined();
    expect(treeDropOps(tree, scope, "root", "cards", "into")).toBeUndefined();
  });

  test("the move a drop makes applies as one step", () => {
    const doc: DesignFile = {
      format: 2,
      tokens: { modes: ["light"], set: {} },
      pages: [
        {
          id: "p",
          name: "P",
          screens: [{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root: tree }],
        },
      ],
    };
    const result = applyOps(doc, treeDropOps(tree, scope, "hero", "cards", "into") ?? []);
    expect(
      result.ok &&
        findNode(result.file.pages[0]?.screens[0]?.root as Node, "cards")?.children?.[0]?.id,
    ).toBe("hero");
  });
});

const file = (id: string, title: string, updated: number): FileSummary => ({
  id,
  title,
  updated,
  screens: 1,
  pages: 1,
  components: 0,
  tokens: 0,
  rev: 1,
});

describe("the file list stays put", () => {
  const files = [file("a", "Studio catalog", 3), file("b", "Atlas", 9), file("c", "untitled 2", 1)];
  test("files read most recent first, and move to their new place once released", () => {
    expect(fileOrder(files, undefined, false)).toEqual(["b", "a", "c"]);
    const later = [file("a", "Studio catalog", 30), ...files.slice(1)];
    expect(fileOrder(later, ["b", "a", "c"], false)).toEqual(["a", "b", "c"]);
  });

  test("while held, a changed file keeps its row and a new file waits at the end", () => {
    const changed = [file("a", "Studio catalog", 30), file("b", "Atlas", 9), file("d", "Bike", 40)];
    expect(fileOrder(changed, ["b", "a", "c"], true)).toEqual(["b", "a", "d"]);
    expect(fileOrder(changed, ["b", "a", "c"], false)).toEqual(["d", "a", "b"]);
  });

  test("a file changed elsewhere is marked until opened; the open one never is", () => {
    const first = changedSince(files, new Map(), new Set(["a"]));
    expect(first.changed.size).toBe(0);
    const moved = [
      file("a", "Studio catalog", 40),
      file("b", "Atlas", 50),
      files[2] as FileSummary,
    ];
    const next = changedSince(moved, first.seen, new Set(["a"]));
    expect([...next.changed]).toEqual(["b"]);
    expect(changedSince(moved, next.seen, new Set(["b"])).changed.size).toBe(0);
  });
});

describe("the board", () => {
  const screen = (id: string, x: number): Screen => ({
    id,
    name: id,
    w: 390,
    h: 844,
    x,
    y: 0,
    root: { id: "root", type: "frame", children: [] },
  });
  test("the screen in view is the one under the middle, else the nearest", () => {
    const screens = [screen("home", 0), screen("visit", 600)];
    expect(screenInView(screens, { x: 0, y: 0, zoom: 1 }, 1600, 800)).toBe("visit");
    expect(screenInView(screens, { x: 400, y: 0, zoom: 1 }, 800, 800)).toBe("home");
    expect(screenInView([], { x: 0, y: 0, zoom: 1 }, 800, 800)).toBeUndefined();
  });

  test("an empty frame with no paint gets the quiet outline; a painted, filled or spacer one doesn't", () => {
    const marked = emptyFrames({
      id: "root",
      type: "frame",
      children: [
        { id: "blank", type: "frame", children: [] },
        { id: "card", type: "frame", fill: "{color.card}", children: [] },
        { id: "row", type: "frame", children: [{ id: "x", type: "text", text: "x" }] },
        { id: "gone", type: "frame", hidden: true, children: [] },
        { id: "spacer", type: "frame", grow: 1, children: [] },
      ],
    });
    expect(marked).toEqual(["blank"]);
  });
});

describe("a new token's value typed beside its name", () => {
  const tokens = { modes: ["light", "dark"], set: {} };
  test("a colour is the same in every mode, as typed", () => {
    expect(typedToken(tokens, "color", "ffd400")).toEqual({
      ok: true,
      token: { type: "color", modes: { light: "#ffd400", dark: "#ffd400" } },
    });
  });
  test("sizes and fonts read as typed; a wrong value says what to give", () => {
    expect(typedToken(tokens, "dimension", "24px")).toEqual({
      ok: true,
      token: { type: "dimension", value: 24 },
    });
    expect(typedToken(tokens, "fontFamily", "JetBrains Mono")).toEqual({
      ok: true,
      token: { type: "fontFamily", value: "JetBrains Mono" },
    });
    const wrong = typedToken(tokens, "color", "yellowish");
    expect(!wrong.ok && wrong.problem).toBe("Value: give a hex or rgba colour.");
  });
});

describe("screens and pages by hand", () => {
  const blank = { id: "root", type: "frame" as const, children: [] };
  const doc = (): DesignFile => ({
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [
      {
        id: "p1",
        name: "Home",
        screens: [
          { id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root: blank },
          { id: "settings", name: "Settings", w: 390, h: 844, x: 510, y: 0, root: blank },
        ],
      },
      {
        id: "p2",
        name: "Pairing",
        screens: [{ id: "pair", name: "Pair", w: 390, h: 844, x: 0, y: 0, root: blank }],
      },
    ],
    links: [{ from: { screen: "home" }, on: "after", after: 500, to: { screen: "settings" } }],
  });
  const run = (file: DesignFile, ops: readonly unknown[] | undefined) => {
    const result = applyOps(file, (ops ?? []) as never);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    return result.file;
  };

  test("duplicate copies a screen beside the others on its page, its links with it", () => {
    const made = duplicateScreenOps(doc(), "home");
    expect(made?.id).toBe("home-2");
    const numbered = {
      ...doc(),
      pages: [
        {
          id: "p1",
          name: "P",
          screens: [{ ...(doc().pages[0]?.screens[0] as Screen), name: "Screen 1" }],
        },
      ],
    };
    const renamed = duplicateScreenOps(numbered, "home")?.ops[0] as { name?: string } | undefined;
    expect(renamed?.name).toBe("Screen 2");
    const after = run(doc(), made?.ops);
    const copy = after.pages[0]?.screens.at(-1);
    expect([copy?.id, copy?.name, copy?.x]).toEqual(["home-2", "Home 2", 1020]);
    expect(after.links?.some((link) => link.from.screen === "home-2")).toBe(true);
  });

  test("move takes a screen to another page, right of the screens there; not to its own", () => {
    const after = run(doc(), moveScreenOps(doc(), "settings", "p2"));
    expect(after.pages[0]?.screens.map((s) => s.id)).toEqual(["home"]);
    const moved = after.pages[1]?.screens.at(-1);
    expect([moved?.id, moved?.x, moved?.y]).toEqual(["settings", 510, 0]);
    expect(moveScreenOps(doc(), "settings", "p1")).toBeUndefined();
  });

  test("a new page, a move onto one, and deleting a page with its screens are one step each", () => {
    expect(run(doc(), newPageOps(doc()).ops).pages.map((p) => p.name)).toEqual([
      "Home",
      "Pairing",
      "Page 3",
    ]);
    const moved = run(doc(), moveToNewPageOps(doc(), "pair"));
    expect(moved.pages.map((p) => p.screens.map((s) => s.id))).toEqual([
      ["home", "settings"],
      [],
      ["pair"],
    ]);
    const gone = run(doc(), deletePageOps(doc(), "p2"));
    expect(gone.pages.map((p) => p.id)).toEqual(["p1"]);
    expect(deletePageOps(gone, "p1")).toBeUndefined();
  });
});
