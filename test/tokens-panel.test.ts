import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { blankFile } from "../src/model/starters.js";
import { tokenValue } from "../src/model/tokens.js";
import type { DesignFile, Tokens } from "../src/model/types.js";
import {
  formatColor,
  hsvToRgb,
  parseColor,
  pickerPaint,
  rgbToHsv,
} from "../ui/editor/tokens/color.js";
import { addMode, removeMode, renameMode, valuesIn } from "../ui/editor/tokens/mode-ops.js";
import {
  addToken,
  type Change,
  type Checked,
  deleteToken,
  dependents,
  groupTokens,
  joinModes,
  layerUses,
  loopsOf,
  nameProblem,
  renameToken,
  setValue,
  splitByMode,
  starterToken,
} from "../ui/editor/tokens/model.js";

const studio = (): DesignFile => {
  const base = blankFile("matter");
  const tokens: Tokens = {
    ...base.tokens,
    set: {
      ...base.tokens.set,
      "color.ink": { type: "color", value: "{color.text}" },
      "type.note": {
        type: "typography",
        value: { family: "{font.sans}", size: 13, weight: 500, leading: 1.4 },
      },
    },
  };
  const [page] = base.pages;
  if (!page) throw new Error("no page");
  const [screen] = page.screens;
  if (!screen) throw new Error("no screen");
  return {
    ...base,
    tokens,
    pages: [
      {
        ...page,
        screens: [
          {
            ...screen,
            mode: "dark",
            refs: { "default/dark": "mira-ref" },
            refNotes: { "default/dark": { specks: true } },
            root: {
              ...screen.root,
              children: [
                { id: "title", type: "text", text: "Studio desk", color: "{color.text}" },
                { id: "hint", type: "text", text: "Mira", color: "{color.text}" },
              ],
            },
            states: [{ id: "quiet", name: "Quiet", delta: { set: { fill: "{color.sunken}" } } }],
          },
        ],
      },
    ],
    assets: { "mira-ref": { name: "Mira", type: "image/png", w: 390, h: 844, bytes: 10 } },
  };
};

function applied(doc: DesignFile, change: Change | undefined): DesignFile {
  if (!change) throw new Error("no change");
  const result = applyOps(doc, change.ops);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join("; "));
  return result.file;
}

const ok = (checked: Checked): Change => {
  if (!checked.ok) throw new Error(checked.problem);
  return checked.change;
};

describe("reading the file's tokens", () => {
  test("groups by the first part of the name, known groups first, numbers in order", () => {
    const groups = groupTokens(studio().tokens);
    expect(groups.map((group) => group.key)).toEqual([
      "color",
      "type",
      "font",
      "space",
      "radius",
      "shadow",
    ]);
    const space = groups.find((group) => group.key === "space");
    expect(space?.names.slice(0, 4)).toEqual(["space.1", "space.2", "space.3", "space.4"]);
    expect(space?.names.at(-1)).toBe("space.12");
  });

  test("search matches names and values", () => {
    const groups = groupTokens(studio().tokens, "7aa2f7");
    expect(groups.flatMap((group) => group.names)).toEqual([
      "color.accent",
      "color.accent-tint",
      "color.accent-wash",
      "color.info",
    ]);
    expect(groupTokens(studio().tokens, "nothing-here")).toEqual([]);
  });

  test("counts layers per token across Default, states, without counting a layer twice", () => {
    const uses = layerUses(studio());
    expect(uses.get("color.text")).toBe(2);
    expect(uses.get("color.window")).toBe(1);
    expect(uses.get("color.sunken")).toBe(1);
    expect(uses.get("color.accent")).toBeUndefined();
  });

  test("finds tokens that point at a token, inside type styles too", () => {
    const tokens = studio().tokens;
    expect(dependents(tokens, "color.text")).toEqual(["color.ink"]);
    // The starter's type styles point at font.sans too, so one font change restyles them.
    expect(dependents(tokens, "font.sans")).toEqual(
      expect.arrayContaining(["type.note", "type.body", "type.title"]),
    );
    expect(dependents(tokens, "font.mono")).toEqual(["type.digits"]);
  });

  test("a token may not point at itself or anything that points back at it", () => {
    const tokens: Tokens = {
      ...studio().tokens,
      set: {
        ...studio().tokens.set,
        "color.ink-soft": { type: "color", value: "{color.ink}" },
      },
    };
    expect([...loopsOf(tokens, "color.text")].sort()).toEqual([
      "color.ink",
      "color.ink-soft",
      "color.text",
    ]);
    expect([...loopsOf(tokens, "color.accent")]).toEqual(["color.accent"]);
  });
});

describe("editing values", () => {
  test("a colour changed in dark only leaves light as it was", () => {
    const doc = studio();
    const change = setValue(doc.tokens, "color.window", "dark", "#101010");
    expect(change?.label).toBe("Change color.window in dark");
    const next = applied(doc, change);
    expect(tokenValue(next.tokens, "color.window", "dark")).toBe("#101010");
    expect(tokenValue(next.tokens, "color.window", "light")).toBe("#eff1f5");
  });

  test("a shared value changes in every mode", () => {
    const doc = studio();
    const next = applied(doc, setValue(doc.tokens, "space.4", "dark", 18));
    expect(next.tokens.set["space.4"]).toEqual({ type: "dimension", value: 18 });
  });

  test("the same value is no change", () => {
    const doc = studio();
    expect(setValue(doc.tokens, "space.4", undefined, 16)).toBeUndefined();
  });

  test("an alias is a value like any other", () => {
    const doc = studio();
    const next = applied(doc, setValue(doc.tokens, "color.hover", "light", "{color.tint}"));
    expect(tokenValue(next.tokens, "color.hover", "light")).toBe("#4c4f690d");
  });

  test("a type style changes as a whole", () => {
    const doc = studio();
    const next = applied(
      doc,
      setValue(doc.tokens, "type.body", undefined, {
        family: "Instrument Sans",
        size: 16,
        weight: 400,
        leading: 1.5,
      }),
    );
    expect(tokenValue(next.tokens, "type.body", "dark")).toMatchObject({ size: 16 });
  });

  test("vary by mode, then back to one value", () => {
    const doc = studio();
    const split = applied(doc, splitByMode(doc.tokens, "radius.md"));
    expect(split.tokens.set["radius.md"]).toEqual({
      type: "dimension",
      modes: { light: 8, dark: 8 },
    });
    expect(splitByMode(split.tokens, "radius.md")).toBeUndefined();
    const joined = applied(split, joinModes(split.tokens, "radius.md"));
    expect(joined.tokens.set["radius.md"]).toEqual({ type: "dimension", value: 8 });
  });
});

describe("names", () => {
  test("refuses bad and taken names", () => {
    const tokens = studio().tokens;
    expect(nameProblem(tokens, "")).toMatch(/name/);
    expect(nameProblem(tokens, "Color Text")).toMatch(/dotted/);
    expect(nameProblem(tokens, "color.text")).toMatch(/already/);
    expect(nameProblem(tokens, "color.text", "color.text")).toBeUndefined();
    expect(nameProblem(tokens, "color.paper")).toBeUndefined();
  });

  test("renames an unused token and the tokens that point at it", () => {
    const doc = studio();
    const next = applied(doc, ok(renameToken(doc, "font.sans", "font.body")));
    expect(next.tokens.set["font.sans"]).toBeUndefined();
    expect(next.tokens.set["font.body"]).toEqual({ type: "fontFamily", value: "Instrument Sans" });
    expect(next.tokens.set["type.note"]?.value).toMatchObject({ family: "{font.body}" });
  });

  test("renames a token layers use, and the layers with it, in one step", () => {
    const doc = studio();
    const change = ok(renameToken(doc, "color.text", "color.ink-strong"));
    expect(change.ops).toHaveLength(1);
    const next = applied(doc, change);
    expect(layerUses(next).get("color.ink-strong")).toBe(2);
    expect(layerUses(next).get("color.text")).toBeUndefined();
    expect(next.tokens.set["color.ink"]?.value).toBe("{color.ink-strong}");
  });

  test("refuses renaming onto another token", () => {
    const doc = studio();
    expect(renameToken(doc, "space.1", "space.2").ok).toBe(false);
  });
});

describe("adding and deleting", () => {
  test("a new colour has a value in every mode and starts grey", () => {
    const doc = studio();
    const token = starterToken(doc.tokens, "color", "#888888");
    expect(token).toEqual({ type: "color", modes: { light: "#888888", dark: "#888888" } });
    const next = applied(doc, ok(addToken(doc.tokens, "color.paper", token)));
    expect(tokenValue(next.tokens, "color.paper", "dark")).toBe("#888888");
  });

  test("a new type style starts like the file's others", () => {
    const token = starterToken(studio().tokens, "typography", "#888888");
    expect(token.value).toMatchObject({ family: "{font.sans}" });
  });

  test("refuses a name already taken", () => {
    const doc = studio();
    expect(addToken(doc.tokens, "color.text", { type: "color", value: "#000000" }).ok).toBe(false);
  });

  test("deletes an unused token; tokens that pointed at it keep its value per mode", () => {
    const doc = studio();
    const uses = new Map([...layerUses(doc)].filter(([name]) => name !== "color.text"));
    // As if no layer used color.text: color.ink keeps its light and dark values.
    const bare = { ...doc, pages: [] } as unknown as DesignFile;
    const change = ok(deleteToken(bare, "color.text", uses));
    const set = (change.ops[0] as { set: Record<string, unknown> }).set;
    expect(set["color.text"]).toBeNull();
    expect(set["color.ink"]).toEqual({
      type: "color",
      modes: { light: "#4c4f69", dark: "#a9b1d6" },
    });
  });

  test("deletes a token that only another token's type style mentions", () => {
    const doc = studio();
    const next = applied(doc, ok(deleteToken(doc, "font.sans", layerUses(doc))));
    expect(next.tokens.set["type.note"]?.value).toMatchObject({ family: "Instrument Sans" });
  });

  test("won't delete a token layers use", () => {
    const doc = studio();
    expect(deleteToken(doc, "color.window", layerUses(doc)).ok).toBe(false);
  });
});

describe("modes", () => {
  test("adds a mode that reads as the first until set", () => {
    const doc = studio();
    const next = applied(doc, ok(addMode(doc.tokens, "dim")));
    expect(next.tokens.modes).toEqual(["light", "dark", "dim"]);
    expect(tokenValue(next.tokens, "color.window", "dim")).toBe("#eff1f5");
    expect(addMode(next.tokens, "dim").ok).toBe(false);
    expect(addMode(next.tokens, "not a name").ok).toBe(false);
  });

  test("renames a mode in its values, its pinned screens and their pictures", () => {
    const doc = studio();
    const next = applied(doc, ok(renameMode(doc, "dark", "night")));
    expect(next.tokens.modes).toEqual(["light", "night"]);
    expect(tokenValue(next.tokens, "color.window", "night")).toBe("#1a1b26");
    const screen = next.pages[0]?.screens[0];
    expect(screen?.mode).toBe("night");
    expect(screen?.refs).toEqual({ "default/night": "mira-ref" });
    // What was declared about the picture moves with it.
    expect(screen?.refNotes).toEqual({ "default/night": { specks: true } });
  });

  test("removing a mode drops its values and unpins its screens", () => {
    const doc = studio();
    expect(valuesIn(doc.tokens, "dark")).toBeGreaterThan(20);
    const next = applied(doc, ok(removeMode(doc, "dark")));
    expect(next.tokens.modes).toEqual(["light"]);
    expect(next.tokens.set["color.window"]).toEqual({
      type: "color",
      modes: { light: "#eff1f5" },
    });
    const screen = next.pages[0]?.screens[0];
    expect(screen?.mode).toBeUndefined();
    expect(screen?.refs).toBeUndefined();
    expect(screen?.refNotes).toBeUndefined();
  });

  test("a token whose only value was in the removed mode keeps it", () => {
    const doc = studio();
    // Dark first, so a token with only a dark value reads in light too.
    const only = applied(doc, {
      ops: [
        {
          op: "tokens",
          modes: ["dark", "light"],
          set: { "color.night": { type: "color", modes: { dark: "#000000" } } },
        },
      ],
      label: "",
    });
    const next = applied(only, ok(removeMode(only, "dark")));
    expect(next.tokens.set["color.night"]).toEqual({ type: "color", value: "#000000" });
  });

  test("keeps the last mode", () => {
    const doc = studio();
    const one = applied(doc, ok(removeMode(doc, "dark")));
    expect(removeMode(one, "light").ok).toBe(false);
  });
});

describe("colour maths", () => {
  test("reads hex and rgb(a) forms", () => {
    expect(parseColor("#abc")).toEqual({ r: 170, g: 187, b: 204, a: 1 });
    expect(parseColor("#0000001a")?.a).toBeCloseTo(26 / 255);
    expect(parseColor("rgba(0,0,0,0.54)")).toEqual({ r: 0, g: 0, b: 0, a: 0.54 });
    expect(parseColor("rgb(255 0 0 / 50%)")).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor("tomato")).toBeUndefined();
    expect(parseColor("rgb(1,2)")).toBeUndefined();
  });

  test("writes the shortest hex, with alpha only when see-through", () => {
    expect(formatColor({ r: 255, g: 0, b: 16, a: 1 })).toBe("#ff0010");
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0.5 })).toBe("#00000080");
  });

  test("hue, saturation and value round-trip", () => {
    for (const hex of ["#7aa2f7", "#be2a2a", "#216f30", "#000000", "#ffffff", "#595959"]) {
      const rgb = parseColor(hex);
      if (!rgb) throw new Error(hex);
      expect(formatColor(hsvToRgb(rgbToHsv(rgb)))).toBe(hex);
    }
    expect(rgbToHsv({ r: 0, g: 0, b: 255, a: 1 }).h).toBe(240);
  });

  test("the picker's paints are computed colours", () => {
    expect(pickerPaint.hueAt(120)).toBe("#00ff00");
    expect(pickerPaint.hues()).toContain("#ff0000");
    expect(pickerPaint.field(0)).toContain("#ffffff");
  });
});
