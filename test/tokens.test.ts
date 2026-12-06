import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { aliasChain, resolveToken, tokenValue } from "../src/model/tokens.js";
import type { DesignFile, Tokens } from "../src/model/types.js";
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
