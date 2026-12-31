// Styled words in the code packet: each run a span with its own class in the screen's CSS,
// tokens by name, states that change or drop the runs, and spec.json carrying them.
import { transformSync } from "esbuild";
import { describe, expect, test } from "vitest";
import { cascade, decls } from "../src/export/cascade.js";
import { partKey, screenStyles } from "../src/export/screen-css.js";
import { printScreen } from "../src/export/screen-file.js";
import { specJson } from "../src/export/spec.js";
import { modeVariables } from "../src/export/vars.js";
import { screenById } from "../src/model/edit.js";
import { runCss } from "../src/model/run-style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Screen } from "../src/model/types.js";
import { checked } from "./export-fixture.js";

const deck = () =>
  checked({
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
            id: "new",
            name: "New deck",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              children: [
                {
                  id: "intro",
                  type: "text",
                  shows: "intro",
                  runs: [
                    { text: "From a template", weight: 600 },
                    " starts one from a ",
                    { text: ".pptx", family: "{font.mono}", chip: "{color.raised}" },
                  ],
                },
              ],
            },
            states: [
              {
                id: "plain",
                name: "Plain",
                delta: { edit: [{ id: "intro", delta: { set: { text: "Blank", runs: null } } }] },
              },
              {
                id: "short",
                name: "Short",
                delta: {
                  edit: [
                    {
                      id: "intro",
                      delta: { set: { text: "Mira", runs: [{ text: "Mira", italic: true }] } },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  });

const screenOf = () => screenById(deck(), "new") as Screen;

describe("runs in the code packet", () => {
  test("each run's class cascades back to the renderer's run CSS in every state and mode", () => {
    const file = deck();
    const styles = screenStyles(file, screenOf(), "sc-new");
    for (const mode of file.tokens.modes) {
      const resolve = makeResolver(file.tokens, mode);
      const vars = modeVariables(file.tokens, mode);
      const chip = styles.rules.get(partKey("intro", "run2"));
      expect(chip && cascade(chip, "default", mode, vars)).toEqual(
        decls(runCss({ text: ".pptx", family: "JetBrains Mono", chip: "{color.raised}" }, resolve)),
      );
      const italic = styles.rules.get(partKey("intro", "run0"));
      expect(italic && cascade(italic, "short", mode, vars)).toEqual(
        decls(runCss({ text: "Mira", italic: true }, resolve)),
      );
    }
    // Tokens by name: the chip's ground is the token's variable.
    expect(styles.rules.get(partKey("intro", "run2"))?.base.background).toBe("var(--color-raised)");
    expect(styles.shownIn.get(partKey("intro", "run2"))).toEqual(["default"]);
  });

  test("the component prints spans per run, only in the states that have them, and compiles", () => {
    const out = printScreen(deck(), screenOf(), { component: "NewDeck", frame: "sc-new" });
    expect(() => transformSync(out.tsx, { loader: "tsx", jsx: "automatic" })).not.toThrow();
    expect(out.tsx).toContain('{values["intro"] ?? (');
    expect(out.tsx).toContain('{is("plain") && <>{"Blank"}</>}');
    expect(out.tsx).toMatch(
      /<span className="sc-new__intro__run0">\{at\(\{ "short": "Mira" \}, "From a template"\)\}<\/span>/,
    );
    expect(out.tsx).toContain(
      '{is("default") && <span className="sc-new__intro__run2">{".pptx"}</span>}',
    );
    expect(out.css).toMatch(/\.sc-new__intro__run2 \{[^}]*border-radius: 4px/);
    expect(out.families.has("JetBrains Mono")).toBe(true);
  });

  test("spec.json carries each run as an object, tokens by name", () => {
    const spec = JSON.parse(specJson(deck(), { title: "Deck", version: 1, steps: [] }).toString());
    const intro = spec.screens[0].states[0].tree.children[0];
    expect(intro.runs).toEqual([
      { text: "From a template", weight: 600 },
      { text: " starts one from a " },
      { text: ".pptx", family: "{font.mono}", chip: "{color.raised}" },
    ]);
    expect(spec.screens[0].states[1].tree.children[0].runs).toBeUndefined();
  });
});
