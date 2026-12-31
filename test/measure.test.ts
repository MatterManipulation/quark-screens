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

  test("problems past the twelfth are counted, not dropped", () => {
    const surface = surfaceOf(390);
    const button = surface.firstElementChild as HTMLElement;
    for (let n = 0; n < 14; n++) {
      const copy = button.cloneNode() as HTMLElement;
      copy.getBoundingClientRect = () => box(30, 30);
      surface.append(copy);
    }
    const problems = measure(surface, file, "desk");
    expect(problems).toHaveLength(13);
    expect(problems.at(-1)).toBe("3 more problems: look with a layer, whose own come first");
  });

  test("with a layer, its own problems come before the screen's others", () => {
    const surface = surfaceOf(390);
    const button = surface.firstElementChild as HTMLElement;
    for (let n = 0; n < 14; n++) {
      const copy = button.cloneNode() as HTMLElement;
      copy.getBoundingClientRect = () => box(30, 30);
      surface.append(copy);
    }
    const card = document.createElement("div");
    card.setAttribute("data-layer", "card");
    card.getBoundingClientRect = () => box(100, 100);
    const inside = document.createElement("div");
    inside.setAttribute("data-layer", "inside");
    inside.getBoundingClientRect = () => box(500, 20);
    card.append(inside);
    surface.append(card);
    const hidden = "inside runs past the screen's edge";
    expect(measure(surface, file, "desk")).not.toContain(hidden);
    expect(measure(surface, file, "desk", undefined, "card")[0]).toBe(hidden);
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
