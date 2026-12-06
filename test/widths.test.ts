import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import {
  atWidth,
  drawnAt,
  editingAt,
  extraWidths,
  insetsOf,
  keyboardIn,
  opsAt,
  widthLabel,
} from "../src/model/widths.js";

const root: Node = {
  id: "root",
  type: "frame",
  pad: 24,
  gap: 16,
  children: [
    {
      id: "row",
      type: "frame",
      gap: 8,
      children: [
        { id: "title", type: "text", text: "Studio desk" },
        { id: "email", type: "field", placeholder: "Email" },
      ],
    },
  ],
};

function file(extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens: { modes: ["light"], set: { "space.8": { type: "dimension", value: 48 } } },
    breakpoints: { phone: 390, tablet: 768, desk: 1280 },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          { id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root, widths: [390, 768, 1280] },
        ],
      },
    ],
    ...extra,
  } as DesignFile;
}

const ok = (result: ReturnType<typeof applyOps>) => {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
};

describe("set at a breakpoint", () => {
  test("writes a small delta on the layer, not its own fields", () => {
    const next = ok(
      applyOps(file(), [
        { op: "set", screen: "home", layers: ["row"], at: "desk", fields: { dir: "row", pad: 48 } },
      ]),
    );
    const row = findNode(screenById(next, "home")?.root as Node, "row");
    expect(row?.dir).toBeUndefined();
    expect(row?.at).toEqual({ desk: { dir: "row", pad: 48 } });
  });

  test("applies mobile-first: from the breakpoint up, never at the screen's own width", () => {
    const next = ok(
      applyOps(file(), [
        { op: "set", screen: "home", layers: ["row"], at: "tablet", fields: { gap: 12 } },
        { op: "set", screen: "home", layers: ["row"], at: "desk", fields: { dir: "row", gap: 24 } },
      ]),
    );
    const screen = screenById(next, "home");
    if (!screen) throw new Error("no screen");
    const rowAt = (width: number) => findNode(drawnAt(next, screen, undefined, width), "row");
    expect(rowAt(390)).toMatchObject({ gap: 8 });
    expect(rowAt(390)?.dir).toBeUndefined();
    expect(rowAt(800)).toMatchObject({ gap: 12 });
    expect(rowAt(800)?.dir).toBeUndefined();
    expect(rowAt(1280)).toMatchObject({ gap: 24, dir: "row" });
    expect(rowAt(1920)).toMatchObject({ gap: 24, dir: "row" });
  });

  test("null takes a width change away; the last one takes `at` with it", () => {
    const one = ok(
      applyOps(file(), [
        { op: "set", screen: "home", layers: ["row"], at: "desk", fields: { gap: 24 } },
      ]),
    );
    const two = ok(
      applyOps(one, [
        { op: "set", screen: "home", layers: ["row"], at: "desk", fields: { gap: null } },
      ]),
    );
    expect(findNode(screenById(two, "home")?.root as Node, "row")?.at).toBeUndefined();
  });

  test("refuses an unknown breakpoint, one not wider than the screen, and shared fields", () => {
    const refused = (at: string, fields: Record<string, unknown>) => {
      const result = applyOps(file(), [{ op: "set", screen: "home", layers: ["row"], at, fields }]);
      return result.ok ? "" : (result.problems[0]?.message ?? "");
    };
    expect(refused("wide", { gap: 4 })).toMatch(/wide isn't a breakpoint/);
    expect(refused("phone", { gap: 4 })).toMatch(/isn't wider than Home/);
    expect(refused("desk", { name: "Row" })).toMatch(/same at every width/);
    expect(refused("desk", { text: "x" })).toMatch(/doesn't apply to a frame/);
  });

  test("in a state, the width change belongs to that state", () => {
    const next = ok(
      applyOps(file(), [
        { op: "state", screen: "home", id: "failed" },
        {
          op: "set",
          screen: "home",
          state: "failed",
          layers: ["row"],
          at: "desk",
          fields: { gap: 40 },
        },
      ]),
    );
    const screen = screenById(next, "home");
    if (!screen) throw new Error("no screen");
    expect(findNode(drawnAt(next, screen, "failed", 1280), "row")?.gap).toBe(40);
    expect(findNode(drawnAt(next, screen, undefined, 1280), "row")?.gap).toBe(8);
  });

  test("on a layer inside an instance, writes that instance's override", () => {
    const withCard = ok(
      applyOps(file(), [
        {
          op: "component",
          id: "card",
          name: "Card",
          root: {
            id: "card",
            type: "frame",
            children: [{ id: "label", type: "text", text: "Hi" }],
          },
        },
        { op: "layer", screen: "home", node: { id: "c1", type: "instance", of: "card" } },
        { op: "set", screen: "home", layers: ["c1/label"], at: "desk", fields: { size: 20 } },
      ]),
    );
    const screen = screenById(withCard, "home");
    if (!screen) throw new Error("no screen");
    expect(findNode(drawnAt(withCard, screen, undefined, 1280), "c1/label")?.size).toBe(20);
    expect(findNode(drawnAt(withCard, screen, undefined, 390), "c1/label")?.size).toBeUndefined();
  });
});

describe("breakpoints and widths", () => {
  test("a removed breakpoint takes its changes from every layer", () => {
    const set = ok(
      applyOps(file(), [
        { op: "set", screen: "home", layers: ["row"], at: "desk", fields: { gap: 24 } },
        { op: "set", screen: "home", layers: ["row"], at: "tablet", fields: { gap: 12 } },
      ]),
    );
    const result = applyOps(set, [{ op: "breakpoints", set: { desk: null } }]);
    const next = ok(result);
    expect(next.breakpoints).toEqual({ phone: 390, tablet: 768 });
    expect(findNode(screenById(next, "home")?.root as Node, "row")?.at).toEqual({
      tablet: { gap: 12 },
    });
    expect(result.ok && result.notes.join(" ")).toMatch(/desk changes/);
  });

  test("checks breakpoints, widths, insets and unknown `at` names", () => {
    const bad = (extra: Partial<DesignFile>, screen: Record<string, unknown> = {}) => {
      const base = file(extra);
      const page = base.pages[0];
      const home = page?.screens[0];
      const value = {
        ...base,
        pages: [{ ...page, screens: [{ ...home, ...screen }] }],
      };
      const result = checkFile(value);
      return result.ok ? "" : (result.problems[0]?.message ?? "");
    };
    expect(bad({ breakpoints: { Desk: 1280 } })).toMatch(/lowercase/);
    expect(bad({ breakpoints: { a: 768, b: 768 } })).toMatch(/both 768/);
    expect(bad({}, { widths: [390, 50] })).toMatch(/widths/);
    expect(bad({}, { insets: [47] })).toMatch(/insets/);
    expect(bad({}, { root: { ...root, at: { huge: { gap: 2 } } } })).toMatch(
      /huge isn't a breakpoint/,
    );
    expect(bad({}, {})).toBe("");
  });

  test("screen op sets and clears widths and insets", () => {
    const next = ok(
      applyOps(file(), [{ op: "screen", id: "home", widths: [390, 1280], insets: [24, 0] }]),
    );
    expect(screenById(next, "home")).toMatchObject({ widths: [390, 1280], insets: [24, 0] });
    const cleared = ok(applyOps(next, [{ op: "screen", id: "home", widths: null, insets: null }]));
    expect(screenById(cleared, "home")?.widths).toBeUndefined();
    expect(screenById(cleared, "home")?.insets).toBeUndefined();
  });

  test("labels, extra widths and the breakpoint an edit at a width writes to", () => {
    const doc = file();
    expect(widthLabel(doc, 768)).toBe("Tablet · 768");
    expect(widthLabel(doc, 900)).toBe("900");
    expect(extraWidths({ w: 390, widths: [1280, 390, 768, 768] })).toEqual([768, 1280]);
    expect(editingAt(doc, 390, 390)).toBeUndefined();
    expect(editingAt(doc, 390, 768)).toBe("tablet");
    expect(editingAt(doc, 390, 1000)).toBe("tablet");
    expect(editingAt(doc, 390, 1280)).toBe("desk");
  });

  test("the resolver leaves a tree alone when no breakpoint applies, and memoises", () => {
    const doc = file();
    expect(atWidth(root, doc, 390, 390)).toBe(root);
    const tree: Node = { ...root, at: { desk: { pad: 48 } } };
    expect(atWidth(tree, doc, 390, 1280)).toBe(atWidth(tree, doc, 390, 1280));
    expect(atWidth(tree, doc, 390, 1280).pad).toBe(48);
  });

  test("inspector ops at a breakpoint keep names shared", () => {
    const ops = opsAt(
      [{ op: "set", fields: { gap: 4 } }, { op: "set", fields: { name: "Row" } }, { op: "layer" }],
      "desk",
    );
    expect(ops.map((op) => (op as { at?: string }).at)).toEqual(["desk", undefined, undefined]);
  });

  test("a three-way merge keeps the side that changed the breakpoints", () => {
    const base = file();
    const ours = { ...base, breakpoints: { phone: 390, desk: 1440 } };
    expect(mergeDocs(base, ours, base).doc.breakpoints).toEqual({ phone: 390, desk: 1440 });
    expect(mergeDocs(base, base, ours).doc.breakpoints).toEqual({ phone: 390, desk: 1440 });
  });
});

describe("keyboard and safe areas", () => {
  test("a state shows the keyboard on a named field, or the first one", () => {
    const next = ok(
      applyOps(file(), [
        { op: "state", screen: "home", id: "typing", keyboard: true },
        { op: "state", screen: "home", id: "named", keyboard: "email" },
      ]),
    );
    const screen = screenById(next, "home");
    if (!screen) throw new Error("no screen");
    expect(keyboardIn(screen, "typing", screen.root)).toEqual({ focus: "email" });
    expect(keyboardIn(screen, "named", screen.root)).toEqual({ focus: "email" });
    expect(keyboardIn(screen, undefined, screen.root)).toBeUndefined();
    const off = ok(
      applyOps(next, [{ op: "state", screen: "home", id: "typing", keyboard: false }]),
    );
    expect(screenById(off, "home")?.states?.[0]?.keyboard).toBeUndefined();
  });

  test("a keyboard on a layer that isn't a field is refused", () => {
    const result = applyOps(file(), [
      { op: "state", screen: "home", id: "typing", keyboard: "title" },
    ]);
    expect(result.ok ? "" : result.problems[0]?.message).toMatch(/title isn't a field/);
  });

  test("phones get the status bar and home indicator; others none unless set", () => {
    expect(insetsOf({ w: 390, h: 844 })).toEqual({ top: 47, bottom: 34 });
    expect(insetsOf({ w: 390, h: 844 }, 1280)).toEqual({ top: 0, bottom: 0 });
    expect(insetsOf({ w: 390, h: "hug" })).toEqual({ top: 0, bottom: 0 });
    expect(insetsOf({ w: 1280, h: 800, insets: [24, 8] })).toEqual({ top: 24, bottom: 8 });
  });

  test("safe takes true, top or bottom on frames only", () => {
    const set = (layer: string, safe: unknown) =>
      applyOps(file(), [{ op: "set", screen: "home", layers: [layer], fields: { safe } }]).ok;
    expect(set("root", true)).toBe(true);
    expect(set("row", "bottom")).toBe(true);
    expect(set("row", "left")).toBe(false);
    expect(set("title", true)).toBe(false);
  });
});
