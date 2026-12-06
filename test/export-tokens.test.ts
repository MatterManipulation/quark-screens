import { describe, expect, it } from "vitest";
import { dtcgTokens, shadowParts, tokensCss } from "../src/export/tokens-dtcg.js";
import { nativeTokens } from "../src/export/tokens-native.js";
import { parseColour } from "../src/model/colour.js";
import { tokenValue } from "../src/model/tokens.js";
import { sprout, studio } from "./export-fixture.js";

const block = (css: string, selector: string) => {
  const start = css.indexOf(selector);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
};

const android = (r: number, g: number, b: number, a: number) =>
  `#${[a * 255, r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;

describe("tokens out", () => {
  it("prints CSS variables for light on :root and for dark under its mode", () => {
    const file = sprout();
    const css = tokensCss(file.tokens);
    const light = block(css, ":root");
    const dark = block(css, '[data-mode="dark"]');
    expect(light).toContain('[data-mode="light"]');
    for (const name of ["color.text", "color.ground"]) {
      const variable = `--${name.replace(".", "-")}`;
      expect(light).toContain(`${variable}: ${tokenValue(file.tokens, name, "light")};`);
      expect(dark).toContain(`${variable}: ${tokenValue(file.tokens, name, "dark")};`);
    }
    expect(tokenValue(file.tokens, "color.text", "light")).not.toBe(
      tokenValue(file.tokens, "color.text", "dark"),
    );
  });

  it("prints Android colours for light in values/ and for dark in values-night/", async () => {
    const file = sprout();
    const { files } = await nativeTokens(file.tokens);
    for (const [mode, path] of [
      ["light", "android/values/colors.xml"],
      ["dark", "android/values-night/colors.xml"],
    ] as const) {
      const xml = files[path] ?? "";
      const value = String(tokenValue(file.tokens, "color.text", mode));
      const [r, g, b, a] = parseColour(value) ?? [0, 0, 0, 0];
      expect(xml).toContain(`<color name="color_text">${android(r, g, b, a)}</color>`);
    }
  });

  it("prints sizes in dp, a type style per text style, Swift and a colour set with a dark look", async () => {
    const file = studio();
    const { files, skipped } = await nativeTokens(file.tokens);
    expect(files["android/values/dimens.xml"]).toContain('<dimen name="space_md">16dp</dimen>');
    expect(files["android/values/type.xml"]).toContain('<style name="TextAppearance.Type.Body">');
    expect(files["android/values/type.xml"]).toContain(
      '<item name="android:lineHeight">21sp</item>',
    );
    expect(files["ios/Tokens.swift"]).toContain("public static let spaceMd: CGFloat = 16");
    const set = JSON.parse(files["ios/Colors.xcassets/colorText.colorset/Contents.json"] ?? "{}");
    expect(set.colors).toHaveLength(2);
    expect(set.colors[1].appearances[0]).toEqual({ appearance: "luminosity", value: "dark" });
    expect(set.colors[1].color.components.red).toBe("0xEE");
    // Shadows have no Android or iOS resource: said, not dropped silently.
    expect(skipped).toContain("shadow.card (shadow)");
  });

  it("writes one DTCG file per mode, keeping aliases and turning shadows into parts", () => {
    const file = studio();
    const light = dtcgTokens(file.tokens, "light").json as Record<string, Record<string, unknown>>;
    expect(light.color?.accent).toEqual({ $type: "color", $value: "{color.text}" });
    expect(light.space?.gap).toEqual({ $type: "dimension", $value: "8px" });
    expect(dtcgTokens(file.tokens, "dark").json).toMatchObject({
      space: { gap: { $value: "12px" } },
    });
    expect(light.type?.body).toMatchObject({ $value: { fontSize: "15px", lineHeight: 1.4 } });
    expect(shadowParts("0 2 8 0 rgba(0,0,0,0.2), inset 0 1 0 0 #fff")).toEqual([
      { color: "rgba(0,0,0,0.2)", offsetX: "0px", offsetY: "2px", blur: "8px", spread: "0px" },
      { color: "#fff", offsetX: "0px", offsetY: "1px", blur: "0px", spread: "0px", inset: true },
    ]);
    expect(shadowParts("not a shadow")).toBeUndefined();
  });
});
