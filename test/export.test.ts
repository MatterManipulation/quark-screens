import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";
import { cascade, decls, diff, layerRules, rule } from "../src/export/cascade.js";
import { exportTree, modesOf, screenStyles, statesOf } from "../src/export/screen-css.js";
import { printScreen } from "../src/export/screen-file.js";
import { mergedOrder, unite } from "../src/export/union.js";
import { modeVariables, variableResolver } from "../src/export/vars.js";
import { allScreens, screenById } from "../src/model/edit.js";
import { nodeCss, rootCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { insetsOf } from "../src/model/widths.js";
import { sprout, studio } from "./export-fixture.js";

/** The renderer's own CSS for every shown layer of a screen in a state and mode. */
function drawn(file: DesignFile, screen: Screen, state: string, mode: string) {
  const resolve = makeResolver(file.tokens, mode);
  const insets = insetsOf(screen);
  const out = new Map<string, Record<string, string>>();
  const visit = (node: Node, parent: "row" | "column" | undefined, root: boolean) => {
    if (node.hidden === true) return;
    const context = { resolve, parent, insets };
    out.set(node.id, decls(root ? rootCss(node, context, screen.h) : nodeCss(node, context)));
    const inner =
      typeof node.overlay === "string" ? undefined : node.dir === "row" ? "row" : "column";
    for (const child of node.children ?? []) visit(child, inner, false);
  };
  visit(exportTree(file, screen, state), undefined, true);
  return out;
}

describe("printed CSS", () => {
  it("cascades back to what the renderer draws, for every layer, state and mode", () => {
    for (const file of [sprout(), studio()])
      for (const screen of allScreens(file)) {
        const styles = screenStyles(file, screen, "sc");
        for (const mode of modesOf(file, screen)) {
          const vars = modeVariables(file.tokens, mode);
          for (const state of statesOf(screen))
            for (const [id, want] of drawn(file, screen, state, mode)) {
              const rules = styles.rules.get(id);
              expect(rules, `${screen.id}/${id}`).toBeDefined();
              if (rules)
                expect(
                  cascade(rules, state, mode, vars),
                  `${screen.id}/${state}/${mode}/${id}`,
                ).toEqual(want);
            }
        }
      }
  });

  it("prints colours and shadows as token variables, and a size token that differs by mode as a mode rule", () => {
    const file = studio();
    const screen = screenById(file, "desk") as Screen;
    const styles = screenStyles(file, screen, "sc-desk");
    const root = styles.rules.get("root");
    expect(root?.base.background).toBe("var(--color-ground)");
    expect(root?.base.gap).toBe("8px");
    expect(root?.modes.dark?.set.gap).toBe("12px");
    expect(styles.rules.get("row")?.base["box-shadow"]).toBe("var(--shadow-card)");
    expect(modeVariables(file.tokens, "dark")["--shadow-card"]).toBe("0 2px 8px 0 rgba(0,0,0,0.2)");
    // An alias resolves to its end in each mode.
    expect(modeVariables(file.tokens, "dark")["--color-accent"]).toBe("#eeeeea");
  });

  it("puts a state's removed property back before setting the rest", () => {
    const file = studio();
    const styles = screenStyles(file, screenById(file, "desk") as Screen, "sc");
    const saving = styles.rules.get("save")?.states.saving;
    expect(saving?.reset).toContain("background");
    expect(saving?.set.border).toBe("1px solid var(--color-text)");
    const printed = rule(
      ".x",
      diff({ border: "1px solid red", "border-top": "0" }, { "border-top": "2px" }),
    );
    expect(printed.indexOf("revert-layer")).toBeLessThan(printed.indexOf("border-top: 2px"));
  });

  it("matches the renderer's resolver wherever a value isn't a colour", () => {
    const file = studio();
    const shared = variableResolver(file.tokens, "light");
    expect(shared.value("{color.text}")).toBe("var(--color-text)");
    expect(shared.value("{space.md}")).toBe(16);
    expect(shared.value("{color.missing}")).toBeUndefined();
    expect(shared.value("0 0 {space.md} {color.text}")).toBe("0 0 16px var(--color-text)");
  });

  it("leaves nothing for a combined rule when states and modes explain it all", () => {
    const rules = layerRules(
      {
        shared: { default: { color: "var(--c)" }, on: { color: "var(--c)", gap: "4px" } },
        drawn: {
          default: { light: { color: "#000" }, dark: { color: "#fff" } },
          on: { light: { color: "#000", gap: "4px" }, dark: { color: "#fff", gap: "4px" } },
        },
      },
      ["default", "on"],
      ["light", "dark"],
      { light: { "--c": "#000" }, dark: { "--c": "#fff" } },
    );
    expect(rules.both).toEqual([]);
    expect(rules.states.on?.set).toEqual({ gap: "4px" });
  });
});

describe("united tree", () => {
  it("merges child orders every state agrees with, and refuses ones they don't", () => {
    expect(
      mergedOrder([
        ["a", "b", "d"],
        ["a", "c", "d"],
      ]),
    ).toEqual(["a", "b", "c", "d"]);
    expect(
      mergedOrder([
        ["a", "b"],
        ["b", "a"],
      ]),
    ).toBeUndefined();
  });

  it("splits a frame whose children a state reorders into one element per order", () => {
    const file = studio();
    const screen = screenById(file, "desk") as Screen;
    const tree = unite(
      statesOf(screen).map((state) => ({ state, node: exportTree(file, screen, state) })),
    );
    expect(tree.map((item) => item.shown.map((shown) => shown.state))).toEqual([
      ["default"],
      ["saving"],
    ]);
  });
});

describe("printed screen", () => {
  const compiles = (tsx: string) =>
    expect(() => transformSync(tsx, { loader: "tsx", jsx: "automatic" })).not.toThrow();

  it("prints Sprout's screens as components that compile, with real buttons and inputs", () => {
    const file = sprout();
    for (const screen of allScreens(file)) {
      const out = printScreen(file, screen, { component: "S", frame: "sc-s" });
      compiles(out.tsx);
      expect(out.tsx).toContain(`data-screen=${JSON.stringify(screen.id)}`);
      expect(out.tsx).toContain("data-state={state}");
    }
    const welcome = printScreen(file, screenById(file, "welcome") as Screen, {
      component: "Welcome",
      frame: "sc-w",
    });
    expect(welcome.tsx).toMatch(
      /<button className="sc-w__start" data-testid="start" type="button" onClick=\{\(\) => onPress\("start"\)\}/,
    );
    const add = printScreen(file, screenById(file, "add") as Screen, {
      component: "Add",
      frame: "sc-a",
    });
    expect(add.tsx).toMatch(/<input className="sc-a__name" data-testid="name"/);
  });

  it("prints a repeat as a map over the sample each state picks, with row copies' IDs", () => {
    const file = studio();
    const out = printScreen(file, screenById(file, "desk") as Screen, {
      component: "Desk",
      frame: "sc-d",
    });
    compiles(out.tsx);
    expect(out.tsx).toContain('rows("plants", "many").map((row, i) =>');
    expect(out.tsx).toContain('rows("plants", "none").map((row, i) =>');
    expect(out.tsx).toContain('data-testid={copy("row", i)}');
    expect(out.tsx).toContain('fill(row, "Water {data.name}")');
    expect(out.tsx).toContain('values["plant"]');
    expect(out.tsx).toContain('value={values["plant"] ?? ""}');
    // Rows exist in no sample while saving, so the row presses nowhere there.
    expect(out.tsx).toMatch(/onPress\("row"\)\} disabled>/);
    expect(out.css).toContain(".sc-d__busy__dot");
  });
});
