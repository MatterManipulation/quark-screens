// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import type { DesignFile, Node, RunValue } from "../src/model/types.js";
import { Art } from "../ui/art/Art.js";
import { changeRun, describeRun, shownValue, wholeLayer } from "../ui/editor/inspector/runs.js";
import { MIXED } from "../ui/editor/inspector/values.js";
import { typedFields } from "../ui/editor/type-runs.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const runs: readonly RunValue[] = [
  { text: "From a template", weight: 600 },
  " starts one from a ",
  { text: ".pptx", family: "{font.mono}", chip: "{color.raised}" },
];
const intro: Node = {
  id: "intro",
  type: "text",
  text: "From a template starts one from a .pptx",
  runs,
};

const file: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.text": { type: "color", modes: { light: "#161616", dark: "#ededed" } },
      "color.raised": { type: "color", modes: { light: "#f0f0ee", dark: "#2a2a2e" } },
      "font.mono": { type: "fontFamily", value: "JetBrains Mono" },
    },
  },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [
        {
          id: "s",
          name: "Studio desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [intro] },
        },
      ],
    },
  ],
};

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

describe("drawing", () => {
  test("a layer with runs draws one span per run in its style, one paragraph", () => {
    host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const screen = file.pages[0]?.screens[0];
    if (!screen) throw new Error("no screen");
    act(() =>
      root.render(
        <Art file={file} screen={screen} mode="dark" assetUrl={() => undefined} still inert />,
      ),
    );
    const layer = host.querySelector('[data-layer="intro"]') as HTMLElement;
    expect(layer.textContent).toBe(intro.text);
    const spans = [...layer.querySelectorAll("span")];
    expect(spans.map((span) => span.textContent)).toEqual([
      "From a template",
      " starts one from a ",
      ".pptx",
    ]);
    expect(spans[0]?.style.fontWeight).toBe("600");
    expect(spans[2]?.style.fontFamily).toContain("JetBrains Mono");
    expect(spans[2]?.style.background).toMatch(/#2a2a2e|rgb\(42, 42, 46\)/);
    expect(spans[2]?.style.borderRadius).toBe("4px");
    act(() => root.unmount());
  });
});

describe("the inspector", () => {
  test("a field the runs differ in reads Mixed; one they agree in reads their value", () => {
    expect(shownValue([intro], "weight", undefined)).toBe(MIXED);
    expect(shownValue([intro], "size", 15)).toBe(15);
    expect(shownValue([intro], "leading", 1.4)).toBe(1.4);
  });

  test("setting the whole layer's weight takes the runs' own weights away", () => {
    expect(wholeLayer([intro], { weight: 500 })).toEqual({
      weight: 500,
      runs: [" From a template starts one from a ".slice(1), runs[2]],
    });
    expect(wholeLayer([intro], { leading: 1.5 })).toEqual({ leading: 1.5 });
  });

  test("a run's row says what sets it apart; a change to one run leaves the others", () => {
    expect(describeRun({ text: ".pptx", family: "{font.mono}", chip: "{color.raised}" })).toBe(
      "mono · Chip",
    );
    expect(describeRun({ text: "x" })).toBe("As the layer");
    expect(changeRun(runs, 1, { fill: "#3b5bdb" })[1]).toEqual({
      text: " starts one from a ",
      fill: "#3b5bdb",
    });
    expect(changeRun(runs, 0, { weight: null })[0]).toBe("From a template");
  });
});

describe("typing in place", () => {
  test("typing inside one run keeps the runs; set does the rest", () => {
    expect(typedFields(intro, "From a template starts one from a .pptx file")).toEqual({
      fields: { text: "From a template starts one from a .pptx file" },
      label: "Change words",
    });
  });

  test("typing across runs says what it merged", () => {
    expect(typedFields(intro, "From a deck made from a .pptx")?.note).toBe(
      "New words take the style of “From a template”.",
    );
  });

  test("Ctrl+B makes the chosen words semibold, and regular again", () => {
    const plain: Node = { id: "p", type: "text", text: "Mira and Tomas" };
    const made = typedFields(plain, undefined, { from: 9, to: 14 });
    expect(made).toEqual({
      fields: { text: "Mira and Tomas", runs: ["Mira and ", { text: "Tomas", weight: 600 }] },
      label: "Make the words semibold",
    });
    const back = typedFields({ ...plain, runs: made?.fields.runs as RunValue[] }, undefined, {
      from: 9,
      to: 14,
    });
    expect(back?.fields).toEqual({ text: "Mira and Tomas", runs: null });
    expect(back?.label).toBe("Make the words regular");
  });

  test("Ctrl+B on a semibold layer makes the chosen words regular", () => {
    const heavy: Node = { id: "h", type: "text", text: "Mira and Tomas", weight: 700 };
    expect(typedFields(heavy, undefined, { from: 0, to: 4 })?.fields.runs).toEqual([
      { text: "Mira", weight: 400 },
      " and Tomas",
    ]);
  });

  test("words typed and then emboldened land together", () => {
    const plain: Node = { id: "p", type: "text", text: "Mira" };
    expect(typedFields(plain, "Mira and Tomas", { from: 0, to: 4 })?.fields).toEqual({
      text: "Mira and Tomas",
      runs: [{ text: "Mira", weight: 600 }, " and Tomas"],
    });
  });
});
