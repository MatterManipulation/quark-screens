// The matter token set carries the warn and accent tints and the
// 13/400 type Matter's own UI draws with, mixed the way Matter's CSS mixes them.
import { describe, expect, test } from "vitest";
import { blankFile, starters } from "../src/model/starters.js";
import type { Token } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const set = starters.matter.tokens.set as Record<string, Token>;
const modeValue = (name: string, mode: "light" | "dark") =>
  String((set[name] as { modes?: Record<string, string> }).modes?.[mode]);

const channels = (hex: string) =>
  [1, 3, 5, 7].map((at) => Number.parseInt(hex.slice(at, at + 2) || "ff", 16));
const hex = (values: number[]) =>
  `#${values.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** color-mix(in srgb, a p, b) for opaque colours; b undefined means transparent. */
function mix(a: string, p: number, b?: string): string {
  const [r, g, bl] = channels(a);
  if (b === undefined)
    return `${a}${Math.round(p * 255)
      .toString(16)
      .padStart(2, "0")}`;
  const under = channels(b);
  return hex([r, g, bl].map((value, at) => (value ?? 0) * p + (under[at] ?? 0) * (1 - p)));
}

describe("matter token set", () => {
  test.each(["light", "dark"] as const)("tints are Matter's own mixes in %s", (mode) => {
    const role = (name: string) => modeValue(`color.${name}`, mode);
    expect(role("warn-wash")).toBe(mix(role("warn"), 0.06, role("raised")));
    expect(role("warn-line")).toBe(mix(role("warn"), 0.28, role("border-subtle")));
    expect(role("warn-tint")).toBe(mix(role("warn"), 0.22));
    expect(role("accent-wash")).toBe(mix(role("accent"), 0.1));
    expect(role("accent-tint")).toBe(mix(role("accent"), 0.16));
  });

  test("has 13/400 type for check lines and a file made from it is valid", () => {
    expect(set["type.note"]).toEqual({
      type: "typography",
      value: { family: "{font.sans}", size: 13, weight: 400, leading: 1.45 },
    });
    expect(set["font.sans"]).toEqual({ type: "fontFamily", value: "Instrument Sans" });
    expect(checkFile(blankFile("matter")).ok).toBe(true);
  });
});
