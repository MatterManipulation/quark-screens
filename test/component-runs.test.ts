// Styled text runs in states, instances, and bound props: styled words in states and instances, a component's bound
// text, per-mode pictures in a state's packet, finding a picture by its chosen ID, and
// variant deltas on inner layers.
import { describe, expect, test } from "vitest";
import { printScreen } from "../src/export/screen-file.js";
import { drawnTree } from "../src/model/components.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { runsOf } from "../src/model/runs.js";
import { findNode, stateTree } from "../src/model/states.js";
import type { Asset, Component, DesignFile, Node, Screen } from "../src/model/types.js";
import { classify, findUses } from "../src/model/uses.js";

const picture = (name: string): Asset => ({ name, type: "image/png", w: 24, h: 24, bytes: 100 });

function file(root: Node, extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: { "color.text": { type: "color", modes: { light: "#161616", dark: "#ededed" } } },
    },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          {
            id: "desk",
            name: "Studio desk",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root,
            states: [{ id: "error", name: "Error", delta: {} }],
          },
        ],
      },
    ],
    ...extra,
  } as DesignFile;
}

const root = (...children: Node[]): Node => ({ id: "root", type: "frame", children });

function edit(doc: DesignFile, ops: readonly unknown[]) {
  const done = applyOps(doc, ops as Op[]);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done;
}

const problems = (doc: DesignFile, ops: readonly unknown[]) => {
  const done = applyOps(doc, ops as Op[]);
  return done.ok ? "" : done.problems.map((p) => p.message).join(" ");
};

const desk = (doc: DesignFile) => screenById(doc, "desk") as Screen;

describe("runs in Default and a state with its own words", () => {
  const retry = () =>
    edit(file(root({ id: "go", type: "text", text: "OK" })), [
      { op: "set", screen: "desk", state: "error", layers: ["go"], fields: { text: "Retry" } },
    ]).file;

  test("making OK bold in Default is kept; Error draws its own Retry plain", () => {
    const done = edit(retry(), [
      {
        op: "set",
        screen: "desk",
        layers: ["go"],
        fields: { runs: [{ text: "OK", weight: 700 }] },
      },
    ]);
    const shown = (state?: string) => findNode(stateTree(desk(done.file), state), "go") as Node;
    expect(runsOf(shown())).toEqual([{ text: "OK", weight: 700 }]);
    expect(shown("error").text).toBe("Retry");
    expect(runsOf(shown("error"))).toBeUndefined();
  });

  test("runs a state gives itself must still join its words", () => {
    expect(
      problems(retry(), [
        {
          op: "set",
          screen: "desk",
          state: "error",
          layers: ["go"],
          fields: { text: "Retry", runs: [{ text: "Try", weight: 700 }] },
        },
      ]),
    ).toContain("runs: joined they read");
  });
});

const button: Component = {
  name: "Button",
  root: {
    id: "btn",
    type: "frame",
    children: [
      {
        id: "label",
        type: "text",
        text: "Press OK",
        runs: ["Press ", { text: "OK", weight: 700 }],
      },
    ],
  },
  props: { label: { kind: "text", layer: "label", default: "Press OK" } },
};

const withButtons = (...instances: Node[]) => file(root(...instances), { components: { button } });

describe("an instance's styled words", () => {
  test("new words on one instance keep their styles", () => {
    const doc = withButtons({ id: "save", type: "instance", of: "button" });
    const done = edit(doc, [
      { op: "set", screen: "desk", layers: ["save/label"], fields: { text: "Press Go" } },
    ]);
    const label = findNode(drawnTree(done.file, desk(done.file)), "save/label") as Node;
    expect(label.text).toBe("Press Go");
    expect(runsOf(label)).toEqual([{ text: "Press " }, { text: "Go", weight: 700 }]);
  });
});

describe("set on a component's bound text", () => {
  const twoButtons = () =>
    withButtons(
      { id: "save", type: "instance", of: "button" },
      { id: "send", type: "instance", of: "button", props: { label: "Send it" } },
    );
  const label = (doc: DesignFile, id: string) =>
    findNode(drawnTree(doc, desk(doc)), `${id}/label`)?.text;

  test("updates the property's default: untouched instances show it, others keep theirs", () => {
    const done = edit(twoButtons(), [
      { op: "set", component: "button", layers: ["label"], fields: { text: "Press Go" } },
    ]);
    expect(done.file.components?.button?.props?.label).toEqual({
      kind: "text",
      layer: "label",
      default: "Press Go",
    });
    expect(label(done.file, "save")).toBe("Press Go");
    expect(label(done.file, "send")).toBe("Send it");
    expect(done.notes.join(" ")).toContain("1 instance keeps its own label");
  });

  test("the styled words follow the new default", () => {
    const done = edit(twoButtons(), [
      { op: "set", component: "button", layers: ["label"], fields: { text: "Press Go" } },
    ]);
    const shown = findNode(drawnTree(done.file, desk(done.file)), "save/label") as Node;
    expect(runsOf(shown)).toEqual([{ text: "Press " }, { text: "Go", weight: 700 }]);
  });
});

describe("a per-mode picture that differs in a state, in the packet", () => {
  test("each state prints its own picture's address", () => {
    const mark: Node = { id: "mark", type: "image", src: { light: "ok-l", dark: "ok-d" } };
    const doc = edit(
      file(root(mark), {
        assets: {
          "ok-l": picture("ok-light.png"),
          "ok-d": picture("ok-dark.png"),
          "err-l": picture("err-light.png"),
          "err-d": picture("err-dark.png"),
        },
      }),
      [
        {
          op: "set",
          screen: "desk",
          state: "error",
          layers: ["mark"],
          fields: { src: { light: "err-l", dark: "err-d" } },
        },
      ],
    ).file;
    const out = printScreen(doc, desk(doc), { component: "Desk", frame: "sc-desk" });
    expect(out.tsx).toContain(
      'src={at({ "error": pictures[({ "light": "err-l", "dark": "err-d" } as Record<string, string>)[mode] ?? "err-l"] }, pictures[({ "light": "ok-l", "dark": "ok-d" } as Record<string, string>)[mode] ?? "ok-l"])}',
    );
  });

  test("a screen drawn in one mode prints that mode's picture", () => {
    const mark: Node = { id: "mark", type: "image", src: { light: "ok-l", dark: "ok-d" } };
    const base = file(root(mark), {
      assets: { "ok-l": picture("ok-light.png"), "ok-d": picture("ok-dark.png") },
    });
    const doc = edit(base, [{ op: "screen", id: "desk", mode: "dark" }]).file;
    const out = printScreen(doc, desk(doc), { component: "Desk", frame: "sc-desk" });
    expect(out.tsx).toContain('src={pictures["ok-d"]}');
  });
});

describe("outline find by a picture's chosen ID", () => {
  test("finds the layer that shows it", () => {
    const doc = file(root({ id: "mark", type: "image", src: "a1b2c3" }), {
      assets: { a1b2c3: { ...picture("logo.png"), alias: "logo" } },
    });
    expect(classify(doc, "logo")).toEqual({ kind: "picture", key: "a1b2c3" });
    expect(findUses(doc, classify(doc, "logo")).map((use) => use.layer)).toEqual(["mark"]);
  });
});

describe("a variant delta naming a layer below the component's top level", () => {
  const titleRow = (deltas: unknown) => ({
    op: "component",
    id: "title-row",
    name: "Title row",
    root: {
      id: "row",
      type: "frame",
      children: [
        {
          id: "mark",
          type: "frame",
          children: [{ id: "mark-icon", type: "icon", icon: "star", size: 32 }],
        },
      ],
    },
    props: {
      size: { kind: "variant", options: ["big", "small"], default: "big", deltas },
    },
  });

  test("applies as an edit on that inner layer", () => {
    const done = edit(file(root()), [
      titleRow({ small: { edit: [{ id: "mark-icon", delta: { set: { size: 24 } } }] } }),
      {
        op: "layer",
        screen: "desk",
        node: { id: "top", type: "instance", of: "title-row", props: { size: "small" } },
      },
    ]);
    const icon = findNode(drawnTree(done.file, desk(done.file)), "top/mark-icon");
    expect(icon?.size).toBe(24);
  });

  test("a name that isn't a layer is refused, naming it and how to reach it", () => {
    const said = problems(file(root()), [
      titleRow({ small: { edit: [{ id: "mark/mark-icon", delta: { set: { size: 24 } } }] } }),
    ]);
    expect(said).toContain("props.size (small): mark/mark-icon isn't a layer of Title row");
    expect(said).toContain("Name the layer by its own ID");
  });
});

describe("a variant delta naming one layer twice", () => {
  test("is refused rather than losing one edit", () => {
    const said = problems(file(root()), [
      {
        op: "component",
        id: "pill",
        name: "Pill",
        root: {
          id: "pill",
          type: "frame",
          children: [{ id: "box", type: "frame", children: [{ id: "dot", type: "frame" }] }],
        },
        props: {
          size: {
            kind: "variant",
            options: ["big", "small"],
            default: "big",
            deltas: {
              small: {
                edit: [
                  { id: "dot", delta: { set: { w: 4 } } },
                  { id: "box", delta: { edit: [{ id: "dot", delta: { set: { h: 4 } } }] } },
                ],
              },
            },
          },
        },
      },
    ]);
    expect(said).toContain("props.size (small): dot is edited twice");
  });
});

describe("resending a component without its props", () => {
  test("says the props stay and how to remove them", () => {
    const doc = file(root(), { components: { button } });
    const done = edit(doc, [{ op: "component", id: "button", root: button.root }]);
    expect(done.file.components?.button?.props).toEqual(button.props);
    expect(done.notes.join(" ")).toContain(
      "Button keeps its props label: send props without one to remove it, or props: null for none.",
    );
  });

  test("props sent without one drop it", () => {
    const doc = file(root(), { components: { button } });
    const done = edit(doc, [{ op: "component", id: "button", root: button.root, props: {} }]);
    expect(done.file.components?.button?.props?.label).toBeUndefined();
  });
});
