// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import type { DesignFile } from "../src/model/types.js";
import { measure } from "../ui/art/measure.js";

const file = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "desk",
          name: "Desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "next", type: "frame" }] },
        },
      ],
    },
  ],
  links: [{ from: { screen: "desk", layer: "next" }, to: null }],
} as unknown as DesignFile;

const box = (width: number, height: number) =>
  ({ x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height }) as DOMRect;

function surfaceOf(width: number): HTMLElement {
  const surface = document.createElement("div");
  surface.getBoundingClientRect = () => box(width, 844);
  const button = document.createElement("div");
  button.setAttribute("data-layer", "next");
  button.getBoundingClientRect = () => box(30, 30);
  surface.append(button);
  document.body.append(surface);
  return surface;
}

describe("look's touch rule follows the width the screen is drawn at", () => {
  test("a 390 design drawn at 390 warns about a 30×30 target", () => {
    expect(measure(surfaceOf(390), file, "desk")).toContain(
      "next: 30×30 touch target (44×44 needed)",
    );
  });

  test("the same design looked at width 900 doesn't get the phone warning", () => {
    expect(measure(surfaceOf(900), file, "desk").join("\n")).not.toContain("touch target");
  });

  test("a failing contrast just below its line prints the real ratio, never equal to the line", () => {
    const surface = document.createElement("div");
    surface.className = "screens-art";
    surface.style.backgroundColor = "#ffffff";
    surface.getBoundingClientRect = () => box(900, 600);
    const hint = document.createElement("div");
    hint.setAttribute("data-layer", "hint");
    hint.style.color = "#777777";
    hint.style.fontSize = "16px";
    hint.style.lineHeight = "20px";
    hint.textContent = "Fine print";
    hint.getBoundingClientRect = () => box(80, 20);
    surface.append(hint);
    document.body.append(surface);
    expect(measure(surface, file, "desk")).toContain("hint: contrast 4.47:1 (needs 4.5:1)");
  });
});
