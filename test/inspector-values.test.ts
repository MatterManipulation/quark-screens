import { describe, expect, test } from "vitest";
import { nodeTypes } from "../src/model/fields.js";
import { isIcon } from "../src/model/icons.js";
import type { Node, Screen, Tokens } from "../src/model/types.js";
import { layerGlyph, layerKinds } from "../ui/editor/glyph.js";
import {
  changedInState,
  colorShown,
  colorTokens,
  colorWords,
  commonFields,
  commonValue,
  describeTypography,
  deviceOf,
  expandCorners,
  expandSides,
  formatDim,
  isMixed,
  MIXED,
  matchingTokens,
  newStateId,
  newStateName,
  normalizeColor,
  packCorners,
  packSides,
  parseNumber,
  placementFields,
  placementOf,
  replaceAt,
  sameColor,
  scrubNumber,
  searchTokens,
  sizeMode,
  stepNumber,
  typeTokens,
} from "../ui/editor/inspector/values.js";

const tokens: Tokens = {
  modes: ["light", "dark"],
  set: {
    "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#1a1b26" } },
    "color.text": { type: "color", modes: { light: "#1b1b1b", dark: "#c0caf5" } },
    "color.white": { type: "color", value: "#FFFFFF" },
    "color.alias": { type: "color", value: "{color.text}" },
    "space.4": { type: "dimension", value: 16 },
    "font.sans": { type: "fontFamily", value: "Inter" },
    "type.body": {
      type: "typography",
      value: { family: "{font.sans}", size: 15, weight: 400, leading: 1.5 },
    },
  },
};

const text = (id: string, extra: Record<string, unknown> = {}): Node =>
  ({ id, type: "text", text: "Mira", ...extra }) as Node;

test("every kind of layer has its own words and, but for a frame, its own icon", () => {
  const drawn = nodeTypes.map((type) => layerGlyph({ id: "n", type } as Node));
  expect(nodeTypes.filter((type) => !layerKinds[type])).toEqual([]);
  expect(new Set(drawn).size).toBe(nodeTypes.length);
  expect(drawn.filter((name) => !isIcon(name))).toEqual([]);
});

describe("selection", () => {
  test("a field every layer shares reads as its value", () => {
    expect(commonValue([text("a", { size: 14 }), text("b", { size: 14 })], "size")).toBe(14);
  });
  test("layers that disagree read as mixed", () => {
    const value = commonValue([text("a", { size: 14 }), text("b", { size: 16 })], "size");
    expect(value).toBe(MIXED);
    expect(isMixed(value)).toBe(true);
  });
  test("arrays compare by value, unset by absence", () => {
    expect(commonValue([text("a", { pad: [4, 8] }), text("b", { pad: [4, 8] })], "pad")).toEqual([
      4, 8,
    ]);
    expect(commonValue([text("a"), text("b")], "color")).toBeUndefined();
    expect(commonValue([text("a", { color: "#000" }), text("b")], "color")).toBe(MIXED);
  });
  test("only fields every type takes are common", () => {
    const shared = commonFields(["frame", "text"]);
    expect(shared).toContain("fill");
    expect(shared).toContain("w");
    expect(shared).not.toContain("gap");
    expect(shared).not.toContain("text");
    expect(commonFields([])).toEqual([]);
  });
});

describe("numbers", () => {
  test("plain numbers, px and simple sums parse", () => {
    expect(parseNumber("12")).toEqual({ kind: "number", value: 12 });
    expect(parseNumber(" 12px ")).toEqual({ kind: "number", value: 12 });
    expect(parseNumber("-.5")).toEqual({ kind: "number", value: -0.5 });
    expect(parseNumber("12+4")).toEqual({ kind: "number", value: 16 });
    expect(parseNumber("10 / 3")).toEqual({ kind: "number", value: 3.33 });
    expect(parseNumber("0.1+0.2")).toEqual({ kind: "number", value: 0.3 });
  });
  test("tokens, blanks and nonsense", () => {
    expect(parseNumber("{space.4}")).toEqual({ kind: "token", value: "{space.4}" });
    expect(parseNumber("  ")).toEqual({ kind: "clear" });
    expect(parseNumber("big")).toEqual({ kind: "invalid" });
    expect(parseNumber("4/0")).toEqual({ kind: "invalid" });
  });
  test("arrow steps are 1, or 10 with Shift, within bounds", () => {
    expect(stepNumber(8, 1, false)).toBe(9);
    expect(stepNumber(8, -1, true)).toBe(-2);
    expect(stepNumber(8, -1, true, { min: 0 })).toBe(0);
    expect(stepNumber(0.5, 1, false, { step: 0.1, max: 1 })).toBe(0.6);
    expect(stepNumber(0.95, 1, true, { step: 0.1, max: 1 })).toBe(1);
  });
  test("scrubbing moves a step every two pixels", () => {
    expect(scrubNumber(10, 7)).toBe(13);
    expect(scrubNumber(10, -7)).toBe(7);
    expect(scrubNumber(10, -100, { min: 0 })).toBe(0);
  });
  test("a field shows a number or a token's path", () => {
    expect(formatDim(12.345)).toBe("12.35");
    expect(formatDim("{space.4}")).toBe("space.4");
    expect(formatDim(undefined)).toBe("");
  });
});

describe("sides and corners", () => {
  test("padding expands to four sides", () => {
    expect(expandSides(8)).toEqual([8, 8, 8, 8]);
    expect(expandSides([4, 12])).toEqual([4, 12, 4, 12]);
    expect(expandSides([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(expandSides("{space.4}")).toEqual(["{space.4}", "{space.4}", "{space.4}", "{space.4}"]);
    expect(expandSides(undefined)).toBeUndefined();
  });
  test("sides pack to the shortest form", () => {
    expect(packSides([8, 8, 8, 8])).toBe(8);
    expect(packSides([4, 12, 4, 12])).toEqual([4, 12]);
    expect(packSides([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(packSides(replaceAt([8, 8, 8, 8], 2, 16))).toEqual([8, 8, 16]);
  });
  test("corners are one or four", () => {
    expect(expandCorners(6)).toEqual([6, 6, 6, 6]);
    expect(expandCorners([1, 2])).toBeUndefined();
    expect(packCorners([6, 6, 6, 6])).toBe(6);
    expect(packCorners([6, 6, 0, 0])).toEqual([6, 6, 0, 0]);
  });
});

describe("size and placement", () => {
  test("size modes", () => {
    expect(sizeMode("hug")).toBe("hug");
    expect(sizeMode("fill")).toBe("fill");
    expect(sizeMode(120)).toBe("fixed");
    expect(sizeMode("{space.4}")).toBe("fixed");
    expect(sizeMode(undefined)).toBeUndefined();
  });
  test("a pinned edge frees a layer; sticky pins it to a side", () => {
    expect(placementOf(text("a"))).toBe("flow");
    expect(placementOf(text("a", { right: 0 }))).toBe("free");
    expect(placementOf(text("a", { sticky: "bottom" }))).toBe("bottom");
  });
  test("moving between placements clears what no longer applies", () => {
    expect(placementFields("free", text("a"))).toEqual({ sticky: null, top: 0, left: 0 });
    expect(placementFields("free", text("a", { bottom: 8 }))).toEqual({ sticky: null });
    expect(placementFields("top", text("a", { left: 2 }))).toEqual({
      top: null,
      right: null,
      bottom: null,
      left: null,
      sticky: "top",
    });
    expect(placementFields("flow", text("a"))).toMatchObject({ sticky: null, top: null });
  });
});

describe("colours and tokens", () => {
  test("hex normalizes; colour functions pass; nonsense doesn't", () => {
    expect(normalizeColor("FFF")).toBe("#ffffff");
    expect(normalizeColor("#AbCdEf")).toBe("#abcdef");
    expect(normalizeColor("#12345678")).toBe("#12345678");
    expect(normalizeColor("#123456ff")).toBe("#123456");
    expect(normalizeColor("rgba(0, 0, 0, 0.5)")).toBe("rgba(0, 0, 0, 0.5)");
    expect(normalizeColor("transparent")).toBe("transparent");
    expect(normalizeColor("blue-ish")).toBeUndefined();
    expect(normalizeColor("")).toBeUndefined();
  });
  test("same colour across spellings", () => {
    expect(sameColor("#fff", "#FFFFFF")).toBe(true);
    expect(sameColor("#ffffffff", "#ffffff")).toBe(true);
    expect(sameColor("#fff", "#000")).toBe(false);
    expect(sameColor(undefined, "#000")).toBe(false);
  });
  test("colour tokens carry every mode's value, aliases followed", () => {
    const list = colorTokens(tokens);
    expect(list.map((token) => token.name)).toEqual([
      "color.ground",
      "color.text",
      "color.white",
      "color.alias",
    ]);
    expect(list.find((token) => token.name === "color.alias")?.values).toEqual({
      light: "#1b1b1b",
      dark: "#c0caf5",
    });
  });
  test("a raw colour finds the tokens it matches, one-value tokens first, on- tokens last", () => {
    const list = colorTokens(tokens);
    expect(matchingTokens(list, "#fff", "light").map((token) => token.name)).toEqual([
      "color.white",
      "color.ground",
    ]);
    expect(matchingTokens(list, "#1a1b26", "dark").map((token) => token.name)).toEqual([
      "color.ground",
    ]);
    expect(matchingTokens(list, "#123456", "light")).toEqual([]);
    const withOn = colorTokens({
      modes: ["light", "dark"],
      set: {
        "color.on-accent": { type: "color", modes: { light: "#ffffff", dark: "#000000" } },
        "color.surface": { type: "color", modes: { light: "#ffffff", dark: "#1d1d1d" } },
      },
    });
    expect(matchingTokens(withOn, "#fff", "light").map((token) => token.name)).toEqual([
      "color.surface",
      "color.on-accent",
    ]);
  });
  test("token search by name or value", () => {
    const list = colorTokens(tokens);
    expect(searchTokens(list, "gro").map((token) => token.name)).toEqual(["color.ground"]);
    expect(searchTokens(list, "c0caf5").length).toBe(2);
    expect(searchTokens(list, "").length).toBe(4);
  });
  test("what a colour field shows", () => {
    expect(colorShown("{color.ground}", tokens)).toEqual({
      kind: "token",
      path: "color.ground",
      values: { light: "#ffffff", dark: "#1a1b26" },
    });
    expect(colorShown("#123456", tokens)).toEqual({ kind: "raw", value: "#123456" });
    expect(colorShown("linear-gradient(#fff, #000)", tokens).kind).toBe("gradient");
    expect(colorShown(undefined, tokens)).toEqual({ kind: "none" });
    expect(colorWords("#abc")).toBe("AABBCC");
    expect(colorWords("rgba(0,0,0,0.5)")).toBe("rgba(0,0,0,0.5)");
  });
});

describe("type", () => {
  test("typography tokens resolve their inner tokens", () => {
    const [body] = typeTokens(tokens, "light");
    expect(body?.name).toBe("type.body");
    expect(body?.value).toEqual({ family: "Inter", size: 15, weight: 400, leading: 1.5 });
    expect(describeTypography(body?.value)).toBe("Inter 15/1.5 · Regular");
    expect(describeTypography(undefined)).toBe("");
  });
});

describe("screens and states", () => {
  const screen = {
    id: "home",
    name: "Home",
    w: 390,
    h: 844,
    x: 0,
    y: 0,
    root: { id: "root", type: "frame" },
    states: [{ id: "empty", name: "State 2", delta: {} }],
  } as Screen;
  test("devices are recognised by size", () => {
    expect(deviceOf(390, 844)).toBe("phone");
    expect(deviceOf(1440, "hug")).toBe("desk-page");
    expect(deviceOf(400, 800)).toBe("custom");
  });
  test("new states get free IDs and names", () => {
    expect(newStateId(screen, "Empty")).toBe("empty-2");
    expect(newStateId(screen, "Default")).toBe("default-2");
    expect(newStateId(screen, "!!!")).toBe("state");
    expect(newStateName(screen)).toBe("State 3");
  });
  test("what a state changes on a layer", () => {
    const base = text("a", { size: 14, color: "#000" });
    const now = text("a", { size: 16, color: "#000" });
    expect([...changedInState(base, now, ["size", "color", "text"])]).toEqual(["size"]);
    expect([...changedInState(undefined, now, ["size"])]).toEqual(["size"]);
  });
});
