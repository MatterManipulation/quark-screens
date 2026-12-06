// @vitest-environment jsdom
// Styled words are drawn as spans inside their text layer; look still measures that layer.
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
          name: "Studio desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [
              {
                id: "hint",
                type: "text",
                text: "Press OK",
                runs: ["Press ", { text: "OK", fill: "#c8c8c8" }],
              },
            ],
          },
        },
      ],
    },
  ],
} as unknown as DesignFile;

const box = (width: number, height: number) =>
  ({ x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height }) as DOMRect;

function span(text: string, color: string): HTMLSpanElement {
  const run = document.createElement("span");
  run.style.color = color;
  run.textContent = text;
  return run;
}

/** The text layer as Art draws runs: a div of spans, on a white screen. */
function surfaceWith(cut: boolean, okColour: string): HTMLElement {
  const surface = document.createElement("div");
  surface.className = "screens-art";
  surface.style.backgroundColor = "#ffffff";
  surface.getBoundingClientRect = () => box(390, 844);
  const text = document.createElement("div");
  text.setAttribute("data-layer", "hint");
  text.style.color = "#161616";
  text.style.fontSize = "16px";
  text.style.lineHeight = "20px";
  text.getBoundingClientRect = () => box(60, 20);
  Object.defineProperty(text, "clientWidth", { value: 60 });
  Object.defineProperty(text, "scrollWidth", { value: cut ? 90 : 60 });
  Object.defineProperty(text, "clientHeight", { value: 20 });
  Object.defineProperty(text, "scrollHeight", { value: 20 });
  text.append(span("Press ", "#161616"), span("OK", okColour));
  surface.append(text);
  document.body.append(surface);
  return surface;
}

describe("look measures a paragraph of styled words", () => {
  test("words cut off inside the text layer are named", () => {
    expect(measure(surfaceWith(true, "#161616"), file, "desk")).toContain("hint: text is cut off");
  });

  test("a run's own colour is checked against its ground", () => {
    const said = measure(surfaceWith(false, "#c8c8c8"), file, "desk");
    expect(said.find((line) => line.includes("contrast"))).toMatch(
      /^hint: contrast 1\.\d:1 on “OK” \(needs 4\.5:1\)$/,
    );
  });

  test("runs that read well say nothing", () => {
    expect(measure(surfaceWith(false, "#161616"), file, "desk")).toEqual([]);
  });
});
