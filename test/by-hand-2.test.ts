// The second by-hand run's frictions, as rules: new words in the body style, starter type
// styles on the font tokens, padding shorthand, Free without a jump, frames that keep their
// children's size, a board that refits, one Undo per run of typing, and deep layers.
import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { blankFile, type StarterName, starterNames, starters } from "../src/model/starters.js";
import { findNode } from "../src/model/states.js";
import { makeResolver } from "../src/model/tokens.js";
import type { DesignFile, Node, Screen, Tokens } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { resizedScreen } from "../ui/editor/board-view.js";
import { pickLayer } from "../ui/editor/hand.js";
import { formatSides, parseSides, placementFields } from "../ui/editor/inspector/values.js";
import { indentOf } from "../ui/editor/LayerTree.js";
import { bodyStyle, insertOps, newLayer } from "../ui/editor/layer-acts.js";
import { holding, layerStep } from "../ui/editor/layer-steps.js";
import { pushStep, type Snapshot } from "../ui/editor/rebase.js";

const screenOf = (doc: DesignFile): Screen => {
  const screen = doc.pages[0]?.screens[0];
  if (!screen) throw new Error("no screen");
  return screen;
};

describe("a new text layer", () => {
  test("starts in the file's body style and text colour", () => {
    const doc = blankFile("neutral");
    const screen = screenOf(doc);
    expect(newLayer("text", screen, screen.root, doc.tokens)).toMatchObject({
      type: "text",
      font: "{type.body}",
      color: "{color.text}",
    });
  });

  test("without a body style takes the first type style; without either, none", () => {
    const tokens: Tokens = {
      modes: ["light"],
      set: {
        "color.ink": { type: "color", value: "#111111" },
        "type.lead": { type: "typography", value: { family: "Inter", size: 18 } },
        "type.small": { type: "typography", value: { family: "Inter", size: 12 } },
      },
    };
    expect(bodyStyle(tokens)).toBe("{type.lead}");
    expect(bodyStyle({ modes: ["light"], set: {} })).toBeUndefined();
    const doc = blankFile("neutral");
    const text = newLayer("text", screenOf(doc), screenOf(doc).root, { modes: ["light"], set: {} });
    expect(text).not.toHaveProperty("font");
    expect(text).not.toHaveProperty("color");
  });

  test("is a valid layer in every starter", () => {
    for (const name of starterNames) {
      const doc = blankFile(name);
      const screen = screenOf(doc);
      const node = newLayer("text", screen, screen.root, doc.tokens);
      const result = applyOps(doc, insertOps(screen.root, { screen: screen.id }, undefined, node));
      expect(result.ok, name).toBe(true);
    }
  });
});

describe("starter type styles", () => {
  test("every starter's type styles name a font token that exists", () => {
    for (const name of starterNames) {
      const set = starters[name as StarterName].tokens.set as Tokens["set"];
      const styles = Object.entries(set).filter(([, token]) => token.type === "typography");
      expect(styles.length, name).toBeGreaterThan(0);
      for (const [style, token] of styles) {
        const family = (token.value as { family?: unknown }).family;
        expect(family, `${name} ${style}`).toMatch(/^\{font\.[a-z-]+\}$/);
        const font = String(family).slice(1, -1);
        expect(set[font]?.type, `${name} ${style}`).toBe("fontFamily");
      }
      expect(checkFile(blankFile(name)), name).toMatchObject({ ok: true });
    }
  });

  test("changing font.sans changes every style that uses it", () => {
    const doc = blankFile("neutral");
    const set: Tokens["set"] = {
      ...doc.tokens.set,
      "font.sans": { type: "fontFamily", value: "Space Grotesk" },
    };
    const resolve = makeResolver({ ...doc.tokens, set }, "light");
    for (const style of ["type.body", "type.display", "type.caption"])
      expect(resolve.typography(`{${style}}`)?.family).toBe("Space Grotesk");
  });
});

describe("padding typed in one field", () => {
  const read = (text: string) => {
    const raw = text.trim();
    if (raw === "") return null;
    if (raw === "space.4") return "{space.4}" as const;
    return /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : undefined;
  };

  test("takes one to four values, as CSS and the agent's pad do", () => {
    expect(parseSides("16", read)).toBe(16);
    expect(parseSides("20 72", read)).toEqual([20, 72]);
    expect(parseSides("8 16 24", read)).toEqual([8, 16, 24]);
    expect(parseSides("8 16 24 32", read)).toEqual([8, 16, 24, 32]);
    expect(parseSides("space.4 72", read)).toEqual(["{space.4}", 72]);
    expect(parseSides("20, 72", read)).toEqual([20, 72]);
  });

  test("packs to the shortest form and refuses what isn't padding", () => {
    expect(parseSides("20 20", read)).toBe(20);
    expect(parseSides("8 16 8 16", read)).toEqual([8, 16]);
    expect(parseSides("", read)).toBeNull();
    expect(parseSides("1 2 3 4 5", read)).toBeUndefined();
    expect(parseSides("20 wide", read)).toBeUndefined();
  });

  test("shows the value back the way it was typed", () => {
    expect(formatSides(16)).toBe("16");
    expect(formatSides([20, 72])).toBe("20 72");
    expect(formatSides([8, 16, 24])).toBe("8 16 24");
    expect(formatSides(["{space.4}", 72])).toBe("space.4 72");
    expect(formatSides(undefined)).toBe("");
  });

  test("a two-value padding applies and reads back", () => {
    const doc = blankFile("neutral");
    const pad = parseSides("20 72", read);
    const result = applyOps(doc, [
      { op: "set", screen: "screen-1", layers: ["root"], fields: { pad } },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(formatSides(screenOf(result.file).root.pad)).toBe("20 72");
  });
});

describe("turning a layer free", () => {
  const card: Node = { id: "card", type: "frame", w: "fill", children: [] };

  test("pins it top and left where it is drawn, keeping a filled width", () => {
    expect(placementFields("free", card, { top: 112.4, left: 72, w: 400, h: 340 })).toEqual({
      sticky: null,
      top: 112,
      left: 72,
      w: 400,
    });
  });

  test("keeps pins it already has, and pins at the corner when unmeasured", () => {
    expect(
      placementFields("free", { ...card, right: 24 }, { top: 9, left: 9, w: 1, h: 1 }),
    ).toEqual({
      sticky: null,
    });
    expect(placementFields("free", card)).toEqual({ sticky: null, top: 0, left: 0 });
  });
});

describe("a frame added by hand", () => {
  test("starts with align start, so its children keep their own size", () => {
    const doc = blankFile("neutral");
    const screen = screenOf(doc);
    expect(newLayer("frame", screen, screen.root, doc.tokens)).toMatchObject({ align: "start" });
  });

  test("existing frames keep their own align", () => {
    const doc = blankFile("neutral");
    expect(screenOf(doc).root).not.toHaveProperty("align");
  });
});

describe("the board refits", () => {
  const phone = { ...screenOf(blankFile("neutral")), id: "home" };
  const other = { ...phone, id: "about", x: 500 };

  test("when a screen's device or size changes", () => {
    expect(resizedScreen([phone, other], [{ ...phone, w: 1440, h: "hug" }, other])).toBe("home");
    expect(resizedScreen([phone, other], [phone, { ...other, h: 700 }])).toBe("about");
  });

  test("not when screens move, arrive or go", () => {
    expect(resizedScreen([phone], [{ ...phone, x: 40 }])).toBeUndefined();
    expect(resizedScreen([phone], [phone, other])).toBeUndefined();
    expect(resizedScreen([phone, other], [other])).toBeUndefined();
  });
});

describe("one Undo step per run of typing", () => {
  const doc = (text: string): DesignFile => {
    const base = blankFile("neutral");
    const screen = screenOf(base);
    return {
      ...base,
      pages: [
        {
          id: "page-1",
          name: "Page 1",
          screens: [
            { ...screen, root: { ...screen.root, children: [{ id: "t", type: "text", text }] } },
          ],
        },
      ],
    };
  };
  const step = (from: string, join?: string): Snapshot => ({
    doc: doc(from),
    label: "Change text",
    ...(join && { join }),
  });

  test("steps of one run keep the first; another run or edit adds its own", () => {
    let past = pushStep([], step("Studio"), doc("Mira"));
    past = pushStep(past, step("Mira", "run-1"), doc("Mira's"));
    past = pushStep(past, step("Mira's", "run-1"), doc("Mira's desk"));
    expect(past).toHaveLength(2);
    expect(findNode(screenOf(past[1]?.doc as DesignFile).root, "t")?.text).toBe("Mira");
    past = pushStep(past, step("Mira's desk", "run-2"), doc("Tomas"));
    expect(past).toHaveLength(3);
  });

  test("a run that ends where it began leaves no step", () => {
    let past = pushStep([], step("Mira", "run-1"), doc("Mira!"));
    past = pushStep(past, step("Mira!", "run-1"), doc("Mira"));
    expect(past).toHaveLength(0);
  });

  test("keeps at most a hundred steps", () => {
    let past: readonly Snapshot[] = [];
    for (let at = 0; at < 120; at++) past = pushStep(past, step(`${at}`), doc(`${at + 1}`));
    expect(past).toHaveLength(100);
  });
});

describe("deep layers", () => {
  // root > page > band > card > body > row > label: six levels under the screen.
  const deep: Node = {
    id: "root",
    type: "frame",
    children: [
      { id: "aside", type: "text", text: "Mira" },
      {
        id: "page",
        type: "frame",
        children: [
          {
            id: "band",
            type: "frame",
            children: [
              { id: "band-note", type: "text", text: "Open" },
              {
                id: "card",
                type: "frame",
                children: [
                  {
                    id: "body",
                    type: "frame",
                    children: [
                      {
                        id: "row",
                        type: "frame",
                        children: [
                          { id: "label", type: "text", text: "Tomas" },
                          { id: "hours", type: "text", text: "9–5" },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  test("a double-click goes one level deeper each time, down to the words", () => {
    let chosen = pickLayer(deep, "label", undefined);
    const seen = [chosen];
    for (let at = 0; at < 6; at++) {
      chosen = pickLayer(deep, "label", chosen, { deeper: true });
      seen.push(chosen);
    }
    expect(seen).toEqual(["page", "band", "card", "body", "row", "label", "label"]);
  });

  test("Enter goes into the picked frame's first layer; Shift+Enter back to its parent", () => {
    expect(layerStep(deep, undefined, "in")).toEqual({ layer: "aside" });
    expect(layerStep(deep, "card", "in")).toEqual({ layer: "body" });
    expect(layerStep(deep, "label", "in")).toBeUndefined();
    expect(layerStep(deep, "label", "out")).toEqual({ layer: "row" });
    expect(layerStep(deep, "page", "out")).toEqual({ layer: undefined });
    expect(layerStep(deep, undefined, "out")).toBeUndefined();
    expect(layerStep(deep, "gone", "in")).toBeUndefined();
  });

  test("the layers list opens every row that holds a picked layer", () => {
    expect([...holding(deep, new Set(["label"]))]).toEqual([
      "root",
      "page",
      "band",
      "card",
      "body",
      "row",
    ]);
    expect(holding(deep, new Set())).toEqual(new Set());
  });

  test("a row six levels down keeps most of the list's width for its name", () => {
    expect(indentOf(1)).toBe(6);
    expect(indentOf(7)).toBeLessThanOrEqual(66);
    expect(indentOf(7) - indentOf(6)).toBe(10);
  });
});
