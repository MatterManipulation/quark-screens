import { describe, expect, test } from "vitest";
import { tokenChanges } from "../src/changes.js";
import { applyOps } from "../src/model/edit.js";
import { refsIn } from "../src/model/refs.js";
import { layerSpec } from "../src/model/spec.js";
import {
  aliasChain,
  makeResolver,
  resolveToken,
  tokenUses,
  tokenValue,
} from "../src/model/tokens.js";
import type { DesignFile, Tokens } from "../src/model/types.js";
import { classify } from "../src/model/uses.js";
import { checkFile } from "../src/model/validate.js";

const root = { id: "root", type: "frame", children: [] };

function file(tokens: unknown): DesignFile {
  return {
    format: 2,
    tokens,
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [{ id: "desk", name: "Desk", w: 390, h: 844, x: 0, y: 0, root }],
      },
    ],
  } as unknown as DesignFile;
}

const problems = (tokens: unknown) => {
  const result = checkFile(file(tokens));
  return result.ok ? [] : result.problems.map((problem) => problem.message);
};

describe("one token resolver for validation and drawing", () => {
  const crossed: Tokens = {
    modes: ["light", "dark"],
    set: {
      paper: { type: "color", modes: { light: "{ink}" } },
      ink: { type: "color", modes: { light: "#000000", dark: "{paper}" } },
    },
  };

  test("a cycle closed by the per-mode fallback is refused, naming the chain and mode", () => {
    const found = problems(crossed);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]).toContain("dark");
    expect(found[0]).toContain("{paper} → {ink} → {paper}");
  });

  test("the resolver reports the same cycle the checker refuses", () => {
    expect(resolveToken(crossed, "paper", "dark")).toMatchObject({
      ok: false,
      chain: ["paper", "ink", "paper"],
    });
    expect(tokenValue(crossed, "paper", "light")).toBe("#000000");
    expect(aliasChain(crossed, "paper", "light")).toEqual(["paper", "ink"]);
  });

  test("the alias chain falls back per mode like the drawing does", () => {
    const tokens: Tokens = {
      modes: ["light", "dark"],
      set: {
        accent: { type: "color", modes: { light: "{brand}" } },
        brand: { type: "color", modes: { light: "#2f6b4f", dark: "#8fd1ae" } },
      },
    };
    expect(aliasChain(tokens, "accent", "dark")).toEqual(["accent", "brand"]);
    expect(tokenValue(tokens, "accent", "dark")).toBe("#8fd1ae");
  });

  test("a colour alias to a dimension is refused", () => {
    const found = problems({
      modes: ["light"],
      set: {
        "space.4": { type: "dimension", value: 16 },
        "color.text": { type: "color", value: "{space.4}" },
      },
    });
    expect(found.join("\n")).toContain("{color.text}");
    expect(found.join("\n")).toContain("dimension");
  });

  test("a colour alias reaching a dimension further down the chain is refused", () => {
    const found = problems({
      modes: ["light"],
      set: {
        "space.4": { type: "dimension", value: 16 },
        "color.base": { type: "color", value: "{space.4}" },
        "color.text": { type: "color", value: "{color.base}" },
      },
    });
    expect(found.some((text) => text.includes("{color.text}"))).toBe(true);
  });

  test("dimension and number tokens may alias each other", () => {
    expect(
      problems({
        modes: ["light"],
        set: {
          "size.base": { type: "number", value: 4 },
          "space.1": { type: "dimension", value: "{size.base}" },
        },
      }),
    ).toEqual([]);
  });

  test("the tokens op can't introduce a cycle", () => {
    const start = file({ modes: ["light", "dark"], set: {} });
    const result = applyOps(start, [{ op: "tokens", set: crossed.set as Record<string, never> }]);
    expect(result.ok).toBe(false);
  });
});

describe("braces in plain words", () => {
  const base = file({
    modes: ["light"],
    set: { "color.text": { type: "color", value: "#111111" } },
  });

  test("braces that cannot be a token name stay literal words everywhere", () => {
    const samples = [
      "{ } [ ] => …",
      "{}",
      "{ a: 1, b: 2 }",
      "fn() { return x; }",
      "{color.}",
      "{.text}",
    ];
    const added = applyOps(base, [
      ...samples.map((text, index) => ({
        op: "layer" as const,
        screen: "desk",
        node: { id: `code-${index}`, type: "text" as const, text },
      })),
      {
        op: "layer",
        screen: "desk",
        node: { id: "seg", type: "segmented", labels: ["{ }", "[ ]"], value: "{ }" },
      },
    ]);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const screen = added.file.pages[0]?.screens[0];
    if (!screen) throw new Error("expected desk screen");
    const resolve = makeResolver(added.file.tokens, "light");
    for (const sample of samples) expect(resolve.value(sample)).toBe(sample);
    expect(tokenUses([{ screen: "desk", root: screen.root }]).size).toBe(0);
    expect(refsIn(screen, added.file).tokens.size).toBe(0);
    const spec = layerSpec(added.file, screen, { layer: "code-0", mode: "light" });
    expect(spec?.values.find((entry) => entry.field === "text")).toEqual({
      field: "text",
      value: "{ } [ ] => …",
      from: "layer",
    });
    expect(spec?.tokens).toEqual(["color.text"]);
    expect(classify(added.file, "{ }")).toEqual({ kind: "text", key: "{ }" });
  });

  test("a brace pair that looks like a token name but names nothing is still refused", () => {
    for (const bad of ["Use {color.missing}", "Value {nope}"]) {
      const result = applyOps(base, [
        { op: "layer", screen: "desk", node: { id: "bad", type: "text", text: bad } },
      ]);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.problems[0]?.message).toContain("isn't in the file");
    }
  });
});

describe("tokenChanges", () => {
  test("counts added, changed, removed and current total separately", () => {
    const start = file({
      modes: ["light", "dark"],
      set: {
        "color.keep": { type: "color", modes: { light: "#111111", dark: "#eeeeee" } },
        "color.edit": { type: "color", value: "#222222" },
        "color.drop": { type: "color", value: "#333333" },
      },
    });
    const next = applyOps(start, [
      {
        op: "tokens",
        set: {
          // Same token with reordered mode keys is not changed.
          "color.keep": { type: "color", modes: { dark: "#eeeeee", light: "#111111" } },
          "color.edit": { type: "color", value: "#444444" },
          "color.new-1": { type: "color", value: "#555555" },
          "color.new-2": { type: "color", value: "#666666" },
          "color.drop": null,
        },
      },
    ]);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(tokenChanges(start, next.file)).toEqual({
      added: 2,
      changed: 1,
      removed: 1,
      total: 4,
    });
    const cleared = applyOps(next.file, [
      {
        op: "tokens",
        set: {
          "color.keep": null,
          "color.edit": null,
          "color.new-1": null,
          "color.new-2": null,
        },
      },
    ]);
    expect(cleared.ok).toBe(true);
    if (cleared.ok)
      expect(tokenChanges(next.file, cleared.file)).toEqual({
        added: 0,
        changed: 0,
        removed: 4,
        total: 0,
      });
  });
});
