// Matter's own mark (the logo, MIT) ships as a matter: icon drawn in the
// layer's colour; engine marks are their owners' and are not bundled.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { kitAnswer } from "../src/answers.js";
import { iconMarkup, isIcon, searchIcons } from "../src/model/icons.js";

describe("matter:logo", () => {
  test("is an icon found by its words", () => {
    expect(isIcon("matter:logo")).toBe(true);
    expect(searchIcons("matter galaxy")).toContain("matter:logo");
    expect(searchIcons("logo")[0]).toBe("matter:logo");
  });

  test("draws the bundled picture as a mask over the layer's colour, one mask per drawing", () => {
    const one = iconMarkup("matter:logo", "a1") ?? "";
    const two = iconMarkup("matter:logo", "b2") ?? "";
    expect(one).toContain('fill="currentColor"');
    expect(one).toContain("data:image/png;base64,");
    const ids = (markup: string) => [...markup.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids(one)).toHaveLength(1);
    expect(ids(one)[0]).not.toBe(ids(two)[0]);
    expect(one).toContain(`url(#${ids(one)[0]})`);
    // Other glyphs are unchanged by a key.
    expect(iconMarkup("matter:mark", "a1")).toBe(iconMarkup("matter:mark"));
  });

  test("the six Lucide draws anew stay as Matter draws them", () => {
    for (const [own, newer] of [
      ["matter:help", "circle-question-mark"],
      ["matter:question", "message-circle-question-mark"],
      ["matter:link", "link"],
      ["matter:devices", "smartphone"],
      ["matter:fast", "zap"],
      ["matter:stop", "square"],
    ] as const) {
      expect(iconMarkup(own)).toBeTruthy();
      expect(iconMarkup(own)).not.toBe(iconMarkup(newer));
    }
  });

  test("is in the notices, and no engine's mark is bundled", () => {
    const notices = readFileSync(join(import.meta.dirname, "..", "THIRD-PARTY-NOTICES.md"), "utf8");
    expect(notices).toContain("`matter:logo`");
    for (const engine of ["claude", "codex", "opencode", "antigravity"])
      expect(searchIcons(engine).filter((name) => name.startsWith("matter:"))).toEqual([]);
  });

  test("the kit says in one line how to show another brand's mark", () => {
    const answer = kitAnswer("icons", "claude") as { icons: string[]; brands: string };
    expect(answer.icons).toEqual([]);
    expect(answer.brands).toContain("matter:logo");
    expect(answer.brands).toContain("image layer");
    expect(answer.brands.includes("\n")).toBe(false);
  });
});
