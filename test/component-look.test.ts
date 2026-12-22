// Rendering a component alone and its variant options side by side.
import { describe, expect, test } from "vitest";
import { lookCases, lookPlan } from "../src/look.js";
import { componentSheet } from "../src/model/component-look.js";
import { stateTree } from "../src/model/states.js";
import type { Component, DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Design } from "../src/service.js";

const button: Component = {
  name: "Button",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    w: 160,
    h: 48,
    fill: "#3355ff",
    children: [
      { id: "icon", type: "icon", icon: "plus", size: 16 },
      { id: "label", type: "text", text: "Add" },
    ],
  },
  props: {
    label: { kind: "text", layer: "label", default: "Add" },
    icon: { kind: "toggle", layer: "icon", default: true },
    state: {
      kind: "variant",
      options: ["rest", "pressed", "Turned off"],
      default: "rest",
      deltas: { pressed: { set: { opacity: 0.82 } }, "Turned off": { set: { fill: "#dddddd" } } },
    },
  },
};

function file(): DesignFile {
  return {
    format: 2,
    tokens: { modes: ["light", "dark"], set: {} },
    components: { button },
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              fill: "#101216",
              children: [{ id: "add", type: "instance", of: "button" }],
            },
          },
        ],
      },
    ],
  } as DesignFile;
}

const instanceOf = (tree: Node) => tree.children?.[0]?.children?.[0];
const sheetOf = (tree: Node) => tree.children?.[0];

describe("componentSheet", () => {
  test("draws the component alone, on the ground a screen uses it on, as wide as it is", () => {
    const sheet = componentSheet(file(), "button");
    if (!sheet) throw new Error("no sheet");
    expect(sheet.screen).toMatchObject({ name: "Button", w: 160 + 32, h: "hug" });
    expect(sheetOf(sheet.screen.root)).toMatchObject({ id: "sheet", pad: 16, fill: "#101216" });
    expect(instanceOf(sheet.screen.root)).toMatchObject({ type: "instance", of: "button" });
  });

  test("gives one labelled state per variant option and toggle, the defaults left out", () => {
    const sheet = componentSheet(file(), "button");
    if (!sheet) throw new Error("no sheet");
    const states = sheet.screen.states ?? [];
    expect(states.map((state) => state.name)).toEqual([
      "state: pressed",
      "state: Turned off",
      "icon: off",
    ]);
    expect(states.map((state) => state.id)).toEqual([
      "state-pressed",
      "state-turned-off",
      "icon-off",
    ]);
    const off = instanceOf(stateTree(sheet.screen, "state-turned-off"));
    expect(off?.props).toEqual({ state: "Turned off" });
    // The sheet is a valid screen of the file it came from.
    const whole = { ...file(), pages: [{ id: "look", name: "look", screens: [sheet.screen] }] };
    expect(checkFile(whole as DesignFile).ok).toBe(true);
  });

  test("finds a case by its option name, and nothing for a component not in the file", () => {
    const sheet = componentSheet(file(), "button");
    expect(sheet?.find("pressed")).toBe("state-pressed");
    expect(sheet?.find("icon-off")).toBe("icon-off");
    expect(sheet?.find("default")).toBe("default");
    expect(sheet?.find("nope")).toBeUndefined();
    expect(componentSheet(file(), "nope")).toBeUndefined();
  });

  test("a component used nowhere stands on no ground, and a fill-wide one takes the width asked", () => {
    const wide: DesignFile = {
      ...file(),
      components: { row: { name: "Row", root: { id: "root", type: "frame", w: "fill" } } },
    };
    const sheet = componentSheet(wide, "row", 300);
    expect(sheet?.screen.w).toBe(300);
    expect(sheet && sheetOf(sheet.screen.root)?.fill).toBeUndefined();
  });
});

describe("look at a component", () => {
  test("state all and mode all draw every variant in both modes, named by the component", () => {
    const plan = lookPlan(file(), { component: "button", state: "all", mode: "all" });
    if (plan.gone) throw new Error(plan.gone);
    expect(plan.cases).toHaveLength(8);
    expect(plan.file.pages[0]?.screens[0]?.name).toBe("Button");
    // The picture hugs the component and its margin; a layer inside it is asked by its own ID.
    expect(plan.layer).toBe("sheet");
    const label = lookPlan(file(), { component: "button", layer: "label" });
    expect(label.gone === undefined && label.layer).toBe("component/label");
    // Its root is the instance the sheet draws: the ID a box list names crops to the whole of it.
    const whole = lookPlan(file(), { component: "button", layer: "root" });
    expect(whole.gone === undefined && whole.layer).toBe("component");
    expect(plan.root).toBe("root");
    expect(plan.cases.map((item) => `${item.state ?? "default"}/${item.mode}`)).toContain(
      "state-pressed/dark",
    );
    const named = lookCases(
      { cases: [{ screen: "component-button", mode: "light", size: "192×80" }] },
      plan.component,
    );
    expect(named).toEqual([{ component: "button", mode: "light" }]);
  });

  test("one option by its name; unknown components and options are refused by name", () => {
    const one = lookPlan(file(), { component: "button", state: "pressed" });
    expect(one.gone === undefined && one.cases).toEqual([
      { screen: "component-button", state: "state-pressed", mode: "light" },
    ]);
    expect(lookPlan(file(), { component: "nope" })).toEqual({ gone: "component", name: "nope" });
    expect(lookPlan(file(), { component: "button", state: "hover" })).toEqual({
      gone: "state",
      name: "hover",
    });
    expect(lookPlan(file(), { screen: "home", state: "hover" })).toEqual({
      gone: "state",
      name: "hover",
    });
  });

  test("the tool says so within Matter's 240-byte description budget", () => {
    const look = Design.look as unknown as {
      spec: { tool: { description: string } };
      input: { fields: Record<string, unknown> };
    };
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    expect(look.spec.tool.description).toContain("component");
    expect(bytes(look.spec.tool.description)).toBeLessThanOrEqual(240);
    expect(Object.keys(look.input.fields)).toContain("component");
  });
});
