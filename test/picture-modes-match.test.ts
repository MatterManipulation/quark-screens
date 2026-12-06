// Per-mode picture matching: a picture per mode, opacity and shadow colours from tokens, negative pins,
// `set` on one layer inside a component, and a picture's chosen ID kept for later batches.
import { describe, expect, test } from "vitest";
import { withAssetIds } from "../src/assets.js";
import { printScreen } from "../src/export/screen-file.js";
import { tokensCss } from "../src/export/tokens-dtcg.js";
import { variableResolver } from "../src/export/vars.js";
import { applyOps, screenById } from "../src/model/edit.js";
import type { Op } from "../src/model/op-types.js";
import {
  joinModes,
  pictureIds,
  pictureIn,
  splitByMode,
  withModePicture,
} from "../src/model/picture-modes.js";
import { nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Asset, DesignFile, Node, Screen, Tokens } from "../src/model/types.js";
import { classify, findUses } from "../src/model/uses.js";
import { checkFile } from "../src/model/validate.js";
import { copyLayers } from "../ui/editor/clipboard/clip.js";
import { insideRows } from "../ui/editor/export/inside.js";

const tokens: Tokens = {
  modes: ["light", "dark"],
  set: {
    "color.focus": { type: "color", modes: { light: "#2f6feb", dark: "#7aa2f7" } },
    "color.text": { type: "color", modes: { light: "#111111", dark: "#eeeeee" } },
    "number.mark": { type: "number", modes: { light: 1, dark: 0.4 } },
    "space.ring": { type: "dimension", value: 2 },
    "shadow.ring": { type: "shadow", value: "0 0 0 {space.ring} {color.focus}" },
  },
};

const picture = (name: string): Asset => ({ name, type: "image/png", w: 24, h: 24, bytes: 100 });

function file(root: Node, extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens,
    assets: { "p-light": picture("mark-light.png"), "p-dark": picture("mark-dark.png") },
    pages: [
      {
        id: "main",
        name: "Home",
        screens: [{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0, root }],
      },
    ],
    ...extra,
  } as DesignFile;
}

const root = (...children: Node[]): Node => ({ id: "root", type: "frame", children });
const layer = (doc: DesignFile, id: string) =>
  (screenById(doc, "home")?.root.children ?? []).find((node) => node.id === id);
/** `set` with component in place of screen arrives from an agent as JSON, without a screen. */
const onComponent = (op: Record<string, unknown>) => op as unknown as Op;
const problems = (result: ReturnType<typeof applyOps>) =>
  result.ok ? "" : result.problems.map((p) => p.message).join(" ");

describe("a picture per mode", () => {
  test("draws each mode's picture, and the first mode's where a mode has none", () => {
    const src = { light: "p-light", dark: "p-dark" };
    expect(pictureIn(src, "dark", tokens.modes)).toBe("p-dark");
    expect(pictureIn({ light: "p-light" }, "dark", tokens.modes)).toBe("p-light");
    expect(pictureIn("p-light", "dark", tokens.modes)).toBe("p-light");
    expect(makeResolver(tokens, "dark").picture(src)).toBe("p-dark");
    expect(pictureIds(src)).toEqual(["p-light", "p-dark"]);
  });

  test("is accepted with the file's modes and pictures, and refused otherwise", () => {
    const mark = { id: "mark", type: "image", src: { light: "p-light", dark: "p-dark" } };
    expect(applyOps(file(root()), [{ op: "layer", screen: "home", node: mark }]).ok).toBe(true);
    const dusk = applyOps(file(root()), [
      { op: "layer", screen: "home", node: { ...mark, src: { light: "p-light", dusk: "p-dark" } } },
    ]);
    expect(problems(dusk)).toContain("dusk isn't one of the file's modes (light, dark)");
    const noFirst = applyOps(file(root()), [
      { op: "layer", screen: "home", node: { ...mark, src: { dark: "p-dark" } } },
    ]);
    expect(problems(noFirst)).toContain("give a picture for light, the first mode");
    const missing = applyOps(file(root()), [
      { op: "layer", screen: "home", node: { ...mark, src: { light: "p-light", dark: "p-gone" } } },
    ]);
    expect(problems(missing)).toContain("picture p-gone isn't in the file");
  });
});

describe("a picture per mode, by hand", () => {
  const modes = tokens.modes;
  test("turning per mode on keeps the picture in every mode; off keeps the first mode's", () => {
    expect(splitByMode("p-light", modes)).toEqual({ light: "p-light", dark: "p-light" });
    expect(joinModes({ light: "p-light", dark: "p-dark" }, modes)).toBe("p-light");
  });

  test("picking a mode's picture keeps the file's mode order; clearing falls back or clears", () => {
    expect(withModePicture("p-light", "dark", "p-dark", modes)).toEqual({
      light: "p-light",
      dark: "p-dark",
    });
    expect(withModePicture({ dark: "p-dark", light: "p-light" }, "dark", "", modes)).toEqual({
      light: "p-light",
    });
    expect(withModePicture({ light: "p-light", dark: "p-dark" }, "light", "", modes)).toBeNull();
  });
});

describe("a picture per mode elsewhere in the window", () => {
  const mark: Node = { id: "mark", type: "image", src: { light: "p-light", dark: "p-dark" } };
  const doc = () => file(root(mark));

  test("find names a layer that draws the picture in one mode", () => {
    const uses = findUses(doc(), classify(doc(), "p-dark")).map((use) => use.layer);
    expect(uses).toEqual(["mark"]);
  });

  test("a copy carries both pictures", () => {
    const tree = screenById(doc(), "home")?.root as Node;
    const clip = copyLayers(doc(), "f", "home", tree, ["mark"], "now");
    expect(Object.keys(clip?.assets ?? {}).sort()).toEqual(["p-dark", "p-light"]);
  });

  test("the export panel says the packet holds pictures", () => {
    expect(insideRows(doc()).find((row) => row.name === "assets/")?.holds).toBe(
      "Pictures and fonts",
    );
  });
});

describe("a picture per mode in the code packet", () => {
  test("the screen picks its mode's picture and both files ship", () => {
    const mark: Node = { id: "mark", type: "image", src: { light: "p-light", dark: "p-dark" } };
    const doc = file(root(mark));
    const out = printScreen(doc, screenById(doc, "home") as Screen, {
      component: "Home",
      frame: "sc-home",
    });
    expect([...out.pictures].sort()).toEqual(["p-dark", "p-light"]);
    expect(out.tsx).toContain(
      'src={pictures[({ "light": "p-light", "dark": "p-dark" } as Record<string, string>)[mode] ?? "p-light"]}',
    );
  });
});

describe("opacity from a number token", () => {
  test("is accepted and drawn per mode", () => {
    const mark: Node = { id: "mark", type: "frame", opacity: "{number.mark}" };
    const done = applyOps(file(root()), [{ op: "layer", screen: "home", node: mark }]);
    expect(done.ok).toBe(true);
    const dark = nodeCss(mark, { resolve: makeResolver(tokens, "dark"), parent: "column" });
    expect(dark.opacity).toBe(0.4);
    expect(
      nodeCss(mark, { resolve: makeResolver(tokens, "light"), parent: "column" }).opacity,
    ).toBe(1);
  });

  test("a colour token is still refused", () => {
    const done = applyOps(file(root()), [
      { op: "layer", screen: "home", node: { id: "m", type: "frame", opacity: "{color.text}" } },
    ]);
    expect(problems(done)).toContain("{color.text} is a color token");
  });
});

describe("a shadow with a colour token", () => {
  test("a layer's shadow names a colour token, drawn in each mode", () => {
    const ring: Node = { id: "ring", type: "frame", shadow: "0 0 0 2 {color.focus}" };
    expect(applyOps(file(root()), [{ op: "layer", screen: "home", node: ring }]).ok).toBe(true);
    const shadow = (mode: string) =>
      nodeCss(ring, { resolve: makeResolver(tokens, mode), parent: undefined }).boxShadow;
    expect(shadow("light")).toBe("0 0 0 2px #2f6feb");
    expect(shadow("dark")).toBe("0 0 0 2px #7aa2f7");
  });

  test("a shadow token holds a colour token, resolved per mode", () => {
    const ring: Node = { id: "ring", type: "frame", shadow: "{shadow.ring}" };
    expect(checkFile(file(root(ring))).ok).toBe(true);
    const shadow = (mode: string) =>
      nodeCss(ring, { resolve: makeResolver(tokens, mode), parent: undefined }).boxShadow;
    expect(shadow("light")).toBe("0 0 0 2px #2f6feb");
    expect(shadow("dark")).toBe("0 0 0 2px #7aa2f7");
  });

  test("the code packet's shadow follows the mode's colour variable", () => {
    const css = tokensCss(tokens);
    expect(css).toContain("--shadow-ring: 0 0 0 2px var(--color-focus);");
    const printed = variableResolver(tokens, "dark").value("0 0 0 2 {color.focus}");
    expect(printed).toBe("0 0 0 2 var(--color-focus)");
  });

  test("a type style inside a shadow is refused, in a layer and in a token", () => {
    const withType: Tokens = {
      ...tokens,
      set: { ...tokens.set, "type.body": { type: "typography", value: { size: 14 } } },
    };
    const doc = { ...file(root()), tokens: withType };
    const layerShadow = applyOps(doc, [
      {
        op: "layer",
        screen: "home",
        node: { id: "r", type: "frame", shadow: "0 1 2 {type.body}" },
      },
    ]);
    expect(problems(layerShadow)).toContain("{type.body} is a typography token");
    const tokenShadow = applyOps(doc, [
      {
        op: "tokens",
        set: { "shadow.bad": { type: "shadow", value: "0 1 2 0 {type.body}" } },
      },
    ]);
    expect(problems(tokenShadow)).toContain("inside a shadow give a colour");
  });
});

describe("negative pins", () => {
  test("a pinned layer may sit outside its parent's box", () => {
    const ring: Node = { id: "ring", type: "frame", top: -3, left: -3, right: -3, bottom: -3 };
    const done = applyOps(file(root()), [{ op: "layer", screen: "home", node: ring }]);
    expect(problems(done)).toBe("");
    if (!done.ok) return;
    expect(layer(done.file, "ring")).toMatchObject({ top: -3, left: -3 });
    const css = nodeCss(ring, { resolve: makeResolver(tokens, "light"), parent: "column" });
    expect(css).toMatchObject({ position: "absolute", top: "-3px", left: "-3px" });
  });
});

describe("negative pins on a layer inside an instance", () => {
  test("an override may pin outside the instance's box", () => {
    const doc = file(root({ id: "bar", type: "instance", of: "chip" } as Node), {
      components: {
        chip: {
          name: "Chip",
          root: { id: "chip", type: "frame", children: [{ id: "ring", type: "frame" }] },
        },
      },
    });
    const done = applyOps(doc, [
      { op: "set", screen: "home", layers: ["bar/ring"], fields: { top: -3, left: -3 } },
    ]);
    expect(problems(done)).toBe("");
    if (done.ok) expect(layer(done.file, "bar")?.over).toEqual({ ring: { top: -3, left: -3 } });
  });
});

describe("set on a layer inside a component", () => {
  const dock = {
    name: "Dock",
    root: {
      id: "dock",
      type: "frame",
      children: [
        { id: "field", type: "frame", fill: "#ffffff" },
        { id: "send", type: "icon", icon: "arrow-up" },
      ],
    },
  } as const;
  const withDock = () =>
    file(root({ id: "bar", type: "instance", of: "dock" } as Node), {
      components: { dock: dock as never },
    });

  test("changes that layer only, and the note says what and where", () => {
    const done = applyOps(withDock(), [
      onComponent({
        op: "set",
        component: "dock",
        layers: ["field"],
        fields: { shadow: "0 0 0 2 {color.focus}", fill: null },
      }),
    ]);
    expect(problems(done)).toBe("");
    if (!done.ok) return;
    const after = done.file.components?.dock?.root.children ?? [];
    expect(after[0]).toEqual({ id: "field", type: "frame", shadow: "0 0 0 2 {color.focus}" });
    expect(after[1]).toEqual(dock.root.children[1]);
    expect(done.notes.join(" ")).toContain(
      "Set shadow, fill on field in component Dock. It draws on Home.",
    );
  });

  test("names the component's layers when one is wrong, and refuses a field the layer can't take", () => {
    const wrong = applyOps(withDock(), [
      onComponent({ op: "set", component: "dock", layers: ["feild"], fields: { fill: "#000000" } }),
    ]);
    expect(problems(wrong)).toContain("feild isn't a layer of Dock (dock, field, send)");
    const field = applyOps(withDock(), [
      onComponent({ op: "set", component: "dock", layers: ["send"], fields: { gap: 4 } }),
    ]);
    expect(problems(field)).toContain("gap doesn't apply to a icon");
    const none = applyOps(withDock(), [
      onComponent({ op: "set", component: "nope", layers: ["field"], fields: { fill: "#000000" } }),
    ]);
    expect(problems(none)).toContain("component: nope isn't in the file");
  });

  test("takes screen or component, not both, and needs one", () => {
    const both = applyOps(withDock(), [
      { op: "set", screen: "home", component: "dock", layers: ["field"], fields: {} },
    ]);
    expect(problems(both)).toContain("give screen or component, not both");
    const neither = applyOps(withDock(), [
      onComponent({ op: "set", layers: ["field"], fields: {} }),
    ]);
    expect(problems(neither)).toContain("name the screen, or component");
  });
});

describe("a picture's chosen ID", () => {
  const asset = (id: string, alias?: string) => ({
    op: "asset" as const,
    id,
    ...picture("galaxy.png"),
    ...(alias && { alias }),
  });

  test("stays with the picture, so a later batch's src may name it", () => {
    const first = applyOps(file(root()), [asset("p-99f1", "galaxy-light")]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.file.assets?.["p-99f1"]?.alias).toBe("galaxy-light");
    const later = applyOps(first.file, [
      { op: "layer", screen: "home", node: { id: "mark", type: "image", src: "galaxy-light" } },
      {
        op: "set",
        screen: "home",
        layers: ["mark"],
        fields: { src: { light: "galaxy-light", dark: "p-dark" } },
      },
    ]);
    expect(problems(later)).toBe("");
    if (!later.ok) return;
    expect(layer(later.file, "mark")?.src).toEqual({ light: "p-99f1", dark: "p-dark" });
  });

  test("a new picture with the same name takes it, and the note says the old one stays drawn", () => {
    const first = applyOps(file(root()), [asset("p-old", "galaxy")]);
    if (!first.ok) throw new Error("first batch");
    const second = applyOps(first.file, [asset("p-new", "galaxy")]);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.file.assets?.["p-new"]?.alias).toBe("galaxy");
    expect(second.file.assets?.["p-old"]?.alias).toBeUndefined();
    expect(second.notes.join(" ")).toContain("galaxy now names the new picture");
  });

  test("a name that is another picture's stored ID is refused", () => {
    const done = applyOps(file(root()), [asset("p-99f1", "p-light")]);
    expect(problems(done)).toContain("p-light is another picture's stored ID");
  });

  test("a name that isn't an ID is refused", () => {
    const done = applyOps(file(root()), [asset("p-99f1", "galaxy light")]);
    expect(problems(done)).toContain("id: use 1 to 64 letters");
  });

  test("the batch swap reaches a picture per mode", () => {
    const ops = [{ op: "layer", node: { id: "m", type: "image", src: { light: "a", dark: "b" } } }];
    expect(withAssetIds(ops, new Map([["a", "p-a"]]))).toEqual([
      { op: "layer", node: { id: "m", type: "image", src: { light: "p-a", dark: "b" } } },
    ]);
  });
});
