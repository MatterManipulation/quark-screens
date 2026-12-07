import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { blankFile, starterNames } from "../src/model/starters.js";
import {
  activeCorners,
  activeDensity,
  activeFontPairing,
  activePalette,
  cornersOps,
  densityOps,
  fontPairingOps,
  paletteOps,
  starterPreviews,
} from "../src/model/style-dials.js";
import { tokenValue } from "../src/model/tokens.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

function run(file: DesignFile, ops: ReturnType<typeof paletteOps>): DesignFile {
  const result = applyOps(file, ops);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  expect(checkFile(result.file).ok).toBe(true);
  return result.file;
}

describe("curated starters and style dials", () => {
  test("all 8 starters pass checkFile, have previews, and tokenize root pad/gap", () => {
    expect(starterNames).toEqual([
      "neutral",
      "editorial",
      "botanical",
      "technical",
      "glass",
      "minimal",
      "matter",
      "android",
    ]);
    expect(starterPreviews.length).toBe(starterNames.length);
    for (const name of starterNames) {
      const file = blankFile(name);
      expect(checkFile(file).ok).toBe(true);
      const root = file.pages[0]?.screens[0]?.root;
      expect(root?.pad).toBe("{space.6}");
      expect(root?.gap).toBe("{space.4}");
    }
  });

  test("palette dial re-themes Neutral, Matter, and Android files in one op without dropping custom tokens", () => {
    const neutral: DesignFile = {
      ...blankFile("neutral"),
      tokens: {
        ...blankFile("neutral").tokens,
        set: {
          ...blankFile("neutral").tokens.set,
          "color.brand-custom": { type: "color", value: "#ff00aa" },
        },
      },
    };
    const ops = paletteOps(neutral.tokens, "editorial");
    expect(ops.length).toBe(1);
    const updated = run(neutral, ops);
    expect(activePalette(updated.tokens)).toBe("editorial");
    expect(tokenValue(updated.tokens, "color.brand-custom", "light")).toBe("#ff00aa");

    // Matter token naming maps color.window + color.accent cleanly
    const matter = blankFile("matter");
    const matterBotanical = run(matter, paletteOps(matter.tokens, "botanical"));
    expect(tokenValue(matterBotanical.tokens, "color.window", "light")).toBe("#f3f6f2");
    expect(tokenValue(matterBotanical.tokens, "color.accent", "light")).toBe("#2d6a4f");

    // Android token naming maps color.primary + color.surface cleanly
    const android = blankFile("android");
    const androidTech = run(android, paletteOps(android.tokens, "technical"));
    expect(tokenValue(androidTech.tokens, "color.primary", "light")).toBe("#0369a1");
  });

  test("font pairing dial updates font.display/sans/mono and binds display typography", () => {
    const file = blankFile("neutral");
    const ops = fontPairingOps(file.tokens, "editorial");
    expect(ops.length).toBe(1);
    const updated = run(file, ops);
    expect(activeFontPairing(updated.tokens)).toBe("editorial");
    expect(tokenValue(updated.tokens, "font.display", "light")).toBe("Instrument Serif");
    expect(tokenValue(updated.tokens, "font.sans", "light")).toBe("Newsreader");
    expect(tokenValue(updated.tokens, "type.display", "light")).toMatchObject({
      family: "{font.display}",
    });
  });

  test("corners dial scales radius tokens while keeping pill/full (>=999) round", () => {
    const file = blankFile("neutral");
    const sharp = run(file, cornersOps(file.tokens, "sharp"));
    expect(activeCorners(sharp.tokens)).toBe("sharp");
    expect(tokenValue(sharp.tokens, "radius.md", "light")).toBe(2);
    expect(tokenValue(sharp.tokens, "radius.full", "light")).toBe(999);

    const round = run(sharp, cornersOps(sharp.tokens, "round"));
    expect(activeCorners(round.tokens)).toBe("round");
    expect(tokenValue(round.tokens, "radius.md", "light")).toBe(20);
    expect(tokenValue(round.tokens, "radius.full", "light")).toBe(999);
  });

  test("density dial computes from canonical spacing without compounding drift", () => {
    let file = blankFile("neutral");
    expect(activeDensity(file.tokens)).toBe("default");
    file = run(file, densityOps(file.tokens, "compact"));
    expect(activeDensity(file.tokens)).toBe("compact");
    expect(tokenValue(file.tokens, "space.4", "light")).toBe(13);

    file = run(file, densityOps(file.tokens, "airy"));
    expect(activeDensity(file.tokens)).toBe("airy");
    expect(tokenValue(file.tokens, "space.4", "light")).toBe(20);

    file = run(file, densityOps(file.tokens, "compact"));
    file = run(file, densityOps(file.tokens, "default"));
    expect(activeDensity(file.tokens)).toBe("default");
    expect(tokenValue(file.tokens, "space.4", "light")).toBe(16);
    expect(tokenValue(file.tokens, "space.6", "light")).toBe(24);
  });

  test("cornersOps preserves radius.none, zero radii, and per-mode structure", () => {
    const tokens = {
      modes: ["light", "dark"],
      set: {
        "radius.none": { type: "dimension" as const, value: 0 },
        "radius.md": { type: "dimension" as const, modes: { light: 8, dark: 10 } },
        "radius.pill": { type: "dimension" as const, value: 999 },
      },
    };
    const ops = cornersOps(tokens, "round");
    const op = ops[0] as { op: "tokens"; set: Record<string, unknown> };
    expect(op.set["radius.none"]).toBeUndefined();
    expect(op.set["radius.pill"]).toBeUndefined();
    expect(op.set["radius.md"]).toEqual({ type: "dimension", modes: { light: 20, dark: 20 } });
  });
});
