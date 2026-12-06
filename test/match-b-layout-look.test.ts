// MATCH-B: an instance's own layout, a frame shown scrolled (`scroll` px or "end"), and
// `look … lines` pairing each text layer's lines with the reference's.
import { describe, expect, test } from "vitest";
import { kitAnswer } from "../src/answers.js";
import { uiTsx } from "../src/export/app-runtime.js";
import { printScreen } from "../src/export/screen-file.js";
import { drawnTree } from "../src/model/components.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { checkField } from "../src/model/field-check.js";
import { mergeDocs } from "../src/model/merge.js";
import { scrollAt, scrollAxis, scrollOffset, scrolls } from "../src/model/scroll.js";
import { stateTree } from "../src/model/states.js";
import { nodeCss, rootCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Component, DesignFile, Node, Screen } from "../src/model/types.js";

const row: Component = {
  name: "Settings row",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    gap: 8,
    align: "center",
    children: [
      { id: "title", type: "text", text: "Schedules" },
      { id: "hint", type: "text", text: "No schedules" },
    ],
  },
};
function design(root: Node, states: Screen["states"] = []): DesignFile {
  return {
    format: 2,
    tokens: { modes: ["light", "dark"], set: {} },
    components: { row },
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [{ id: "about", name: "About", w: 390, h: 844, x: 0, y: 0, root, states }],
      },
    ],
  };
}

const page: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "empty", type: "instance", of: "row" },
    { id: "note", type: "text", text: "Studio desk" },
  ],
};

function edit(doc: DesignFile, ops: readonly Op[]): DesignFile {
  const done = applyOps(doc, ops);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file;
}

function refused(doc: DesignFile, ops: readonly Op[]): string {
  const done = applyOps(doc, ops);
  if (done.ok) throw new Error("expected the batch to be refused");
  return done.problems.map((problem) => `${problem.at}: ${problem.message}`).join("\n");
}

const drawnRow = (doc: DesignFile, state?: string) =>
  drawnTree(doc, screenById(doc, "about") as Screen, state).children?.[0] as Node;

describe("an instance lays out its component's root its own way", () => {
  test("gap, direction, alignment, distribution and wrap win over the root's", () => {
    const doc = edit(design(page), [
      {
        op: "set",
        screen: "about",
        layers: ["empty"],
        fields: { gap: 6, dir: "column", align: "start", justify: "between", wrap: true },
      },
    ]);
    const drawn = drawnRow(doc);
    expect(drawn).toMatchObject({
      gap: 6,
      dir: "column",
      align: "start",
      justify: "between",
      wrap: true,
    });
    const css = nodeCss(drawn, { resolve: makeResolver(doc.tokens, "light"), parent: "column" });
    expect(css).toMatchObject({ gap: "6px", flexDirection: "column", flexWrap: "wrap" });
  });

  test("null takes the component's value again", () => {
    const set = edit(design(page), [
      { op: "set", screen: "about", layers: ["empty"], fields: { gap: 6 } },
    ]);
    const reset = edit(set, [
      { op: "set", screen: "about", layers: ["empty"], fields: { gap: null } },
    ]);
    expect(drawnRow(reset).gap).toBe(8);
  });

  test("a state sets an instance's layout like any other field", () => {
    const doc = edit(design(page, [{ id: "dense", name: "Dense", delta: {} }]), [
      { op: "set", screen: "about", state: "dense", layers: ["empty"], fields: { gap: 2 } },
    ]);
    expect(drawnRow(doc).gap).toBe(8);
    expect(drawnRow(doc, "dense").gap).toBe(2);
  });

  test("checked like other fields", () => {
    expect(
      refused(design(page), [
        { op: "set", screen: "about", layers: ["empty"], fields: { gap: "wide" } },
      ]),
    ).toContain("gap is a number of px");
    expect(
      refused(design(page), [
        { op: "set", screen: "about", layers: ["empty"], fields: { dir: "diagonal" } },
      ]),
    ).toContain("dir is one of column, row");
  });

  test("Keep merges an instance's layout with a change to its component", () => {
    const base = design(page);
    const person = edit(base, [
      { op: "set", screen: "about", layers: ["empty"], fields: { gap: 6 } },
    ]);
    const agent = edit(base, [
      { op: "component", id: "row", root: { ...row.root, gap: 12, fill: "#f4f4f4" } },
    ]);
    const merged = mergeDocs(base, person, agent);
    expect(merged.clashes).toEqual([]);
    // The instance keeps its own gap over the component's new one, and draws the new fill.
    expect(drawnRow(merged.doc)).toMatchObject({ gap: 6, fill: "#f4f4f4" });
  });

  test("the kit says an instance may set its layout", () => {
    expect(JSON.stringify(kitAnswer("components"))).toContain(
      "layout (dir,gap,pad,align,justify,wrap) win over the root's",
    );
  });
});

describe("a frame shown scrolled", () => {
  test("scroll takes true, false, px or end", () => {
    for (const ok of [true, false, 0, 383, "end"]) expect(checkField("scroll", ok)).toBeUndefined();
    for (const bad of [-1, "middle", "383", Number.NaN])
      expect(checkField("scroll", bad)).toContain('"end"');
  });

  test("an offset or end scrolls the frame; where it shows, along which axis", () => {
    expect([true, 0, 120, "end"].map(scrolls)).toEqual([true, true, true, true]);
    expect([false, undefined].map(scrolls)).toEqual([false, false]);
    expect(scrollAt({ scroll: 120 })).toBe(120);
    expect(scrollAt({ scroll: "end" })).toBe("end");
    expect(scrollAt({ scroll: 0 })).toBeUndefined();
    expect(scrollAt({ scroll: true })).toBeUndefined();
    expect(scrollAxis({ dir: "row" }, false)).toBe("x");
    expect(scrollAxis({ dir: "row" }, true)).toBe("y");
    expect(scrollOffset("end", 383)).toBe(383);
    expect(scrollOffset(500, 383)).toBe(383);
    expect(scrollOffset(120, 383)).toBe(120);
    const resolve = makeResolver({ modes: ["light"], set: {} }, "light");
    const frame = (scroll: Node["scroll"]): Node => ({ id: "list", type: "frame", scroll });
    expect(nodeCss(frame("end"), { resolve, parent: "column" }).overflowY).toBe("auto");
    expect(nodeCss(frame(40), { resolve, parent: "column" }).overflowY).toBe("auto");
    expect(rootCss(frame("end"), { resolve, parent: undefined }, 844).overflowY).toBe("auto");
  });

  test("a state shows the page scrolled to its end, Default from the start", () => {
    const doc = edit(design(page, [{ id: "bottom", name: "Bottom", delta: {} }]), [
      { op: "set", screen: "about", state: "bottom", layers: ["root"], fields: { scroll: "end" } },
    ]);
    const screen = screenById(doc, "about") as Screen;
    expect(stateTree(screen, "bottom").scroll).toBe("end");
    expect(stateTree(screen).scroll).toBeUndefined();
    expect(
      refused(doc, [{ op: "set", screen: "about", layers: ["note"], fields: { scroll: "end" } }]),
    ).toContain("scroll doesn't apply to a text.");
  });

  test("export scrolls the frame as it is drawn, in the states that ask", () => {
    const doc = edit(
      design(
        {
          id: "root",
          type: "frame",
          children: [
            {
              id: "chips",
              type: "frame",
              dir: "row",
              scroll: true,
              children: [{ id: "chip", type: "text", text: "Mira" }],
            },
          ],
        },
        [{ id: "bottom", name: "Bottom", delta: {} }],
      ),
      [
        {
          op: "set",
          screen: "about",
          state: "bottom",
          layers: ["root"],
          fields: { scroll: "end" },
        },
        { op: "set", screen: "about", layers: ["chips"], fields: { scroll: 24 } },
      ],
    );
    const out = printScreen(doc, screenById(doc, "about") as Screen, {
      component: "About",
      frame: "sc-a",
    });
    expect(out.tsx).toContain('ref={scrolled(at({ "bottom": "end" }, null))}');
    expect(out.tsx).toContain('ref={scrolled(24, "x")}');
    expect(out.tsx).toMatch(/import \{[^}]*scrolled[^}]*\} from "\.\.\/ui"/);
    expect(uiTsx).toContain("export const scrolled = ");
  });

  test("the kit names what scroll takes", () => {
    expect(JSON.stringify(kitAnswer("fields"))).toContain("the frame scrolls; px or");
  });
});
