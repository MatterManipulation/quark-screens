import { describe, expect, test } from "vitest";
import { kitAnswer, readScreen } from "../src/answers.js";
import { componentsOutline, readComponent } from "../src/answers-components.js";
import { drawnTree, expandChecked, expandTree, usedComponents } from "../src/model/components.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { linksAt } from "../src/model/routes.js";
import { findNode, stateTree } from "../src/model/states.js";
import type { Component, DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const button: Component = {
  name: "Button",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    gap: 8,
    h: 48,
    pad: [0, 16],
    fill: "#3355ff",
    children: [
      { id: "icon", type: "icon", icon: "plus", size: 16, color: "#ffffff" },
      { id: "label", type: "text", text: "Add", color: "#ffffff" },
    ],
  },
  props: {
    label: { kind: "text", layer: "label", default: "Add" },
    icon: { kind: "toggle", layer: "icon", default: true },
    state: {
      kind: "variant",
      options: ["rest", "pressed", "disabled"],
      default: "rest",
      deltas: {
        pressed: { set: { opacity: 0.82 } },
        disabled: {
          set: { fill: "#dddddd" },
          edit: [{ id: "label", delta: { set: { color: "#888888" } } }],
        },
      },
    },
  },
};

const dock: Component = {
  name: "Dock",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    pad: 12,
    fill: "#f4f4f4",
    children: [
      { id: "home", type: "instance", of: "button", props: { label: "Home" } },
      { id: "extra", type: "frame", dir: "row", children: [] },
    ],
  },
  props: { extra: { kind: "slot", layer: "extra" } },
};

function design(root: Node, components: Record<string, Component> = { button, dock }): DesignFile {
  return {
    format: 2,
    tokens: { modes: ["light", "dark"], set: {} },
    components,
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
            root,
            states: [{ id: "busy", name: "Busy", delta: {} }],
          },
        ],
      },
    ],
  };
}

const screenRoot: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "title", type: "text", text: "Studio desk" },
    {
      id: "dock",
      type: "instance",
      of: "dock",
      w: "fill",
      children: [{ id: "more", type: "text", text: "Mira" }],
    },
  ],
};

function edit(doc: DesignFile, ops: readonly Op[]): DesignFile {
  const done = applyOps(doc, ops);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file;
}

function problemsOf(doc: DesignFile, ops: readonly Op[]) {
  const done = applyOps(doc, ops);
  if (done.ok) throw new Error("expected the batch to be refused");
  return done.problems.map((problem) => `${problem.at}: ${problem.message}`).join("\n");
}

const drawn = (doc: DesignFile, state?: string) =>
  drawnTree(doc, screenById(doc, "home") as never, state);

/** A tree with every ID dropped: what it looks like, not what it's called. */
const look = (node: Node): unknown => {
  const { id: _id, children, ...rest } = node;
  return { ...rest, ...(children && { children: children.map(look) }) };
};

describe("expansion", () => {
  test("gives inner layers instance/inner IDs and keeps slot content's own", () => {
    const tree = expandTree(screenRoot, { button, dock });
    const ids: string[] = [];
    const walk = (node: Node) => {
      ids.push(node.id);
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
    expect(ids).toEqual([
      "root",
      "title",
      "dock",
      "dock/home",
      "dock/home/icon",
      "dock/home/label",
      "dock/extra",
      "more",
    ]);
    const dockNode = findNode(tree, "dock");
    expect(dockNode?.type).toBe("frame");
    expect(dockNode?.w).toBe("fill");
    expect(dockNode?.fill).toBe("#f4f4f4");
    expect(findNode(tree, "dock/home/label")?.text).toBe("Home");
  });

  test("a layer moved into a still empty slot in one state stays in that state", () => {
    const moved = edit(design(screenRoot), [
      { op: "move", screen: "home", state: "busy", layer: "title", parent: "dock" },
    ] as Op[]);
    expect(findNode(drawn(moved, "busy"), "dock/extra")?.children?.map((c) => c.id)).toContain(
      "title",
    );
  });

  test("a layer or move into an instance with a slot fills its slot, in a state too", () => {
    const doc = design(screenRoot);
    const added = edit(doc, [
      {
        op: "layer",
        screen: "home",
        parent: "dock",
        node: { id: "tag", type: "text", text: "New" },
      },
      { op: "move", screen: "home", layer: "title", parent: "dock", at: 0 },
      {
        op: "layer",
        screen: "home",
        state: "busy",
        parent: "dock",
        node: { id: "spin", type: "text", text: "…" },
      },
    ] as Op[]);
    expect(findNode(drawn(added), "dock/extra")?.children?.map((child) => child.id)).toEqual([
      "title",
      "more",
      "tag",
    ]);
    expect(findNode(drawn(added, "busy"), "dock/extra")?.children?.map((c) => c.id)).toContain(
      "spin",
    );
    // Button has no slot: the refusal says what holds layers.
    const withSave = edit(doc, [
      { op: "layer", screen: "home", node: { id: "save", type: "instance", of: "button" } },
    ] as Op[]);
    expect(
      problemsOf(withSave, [
        { op: "layer", screen: "home", parent: "save", node: { id: "x", type: "text", text: "x" } },
      ] as Op[]),
    ).toContain("parent: save is an instance of a component with no slot");
  });

  test("applies text, toggle and variant props, then overrides", () => {
    const instance: Node = {
      id: "save",
      type: "instance",
      of: "button",
      props: { label: "Save", icon: false, state: "disabled" },
      over: { label: { color: "#ff0000" } },
    };
    const tree = expandTree(instance, { button });
    expect(tree.fill).toBe("#dddddd");
    expect(findNode(tree, "save/icon")?.hidden).toBe(true);
    expect(findNode(tree, "save/label")?.text).toBe("Save");
    expect(findNode(tree, "save/label")?.color).toBe("#ff0000");
  });

  test("an instance's box fields win over the component root's", () => {
    const tree = expandTree(
      { id: "b", type: "instance", of: "button", h: 56, fill: "#000000" },
      {
        button,
      },
    );
    expect(tree.h).toBe(56);
    expect(tree.fill).toBe("#000000");
    expect(tree.pad).toEqual([0, 16]);
  });

  test("a cycle is a problem and draws an empty box, never a hang", () => {
    const loop: Component = {
      name: "Loop",
      root: { id: "root", type: "frame", children: [{ id: "self", type: "instance", of: "loop" }] },
    };
    const result = expandChecked({ id: "l", type: "instance", of: "loop" }, { loop });
    expect(result.problems[0]).toContain("loop → loop uses itself");
    expect(findNode(result.tree, "l/self")?.children).toBeUndefined();
  });

  test("a fan-out of nested instances stops at the drawn-layer cap", () => {
    const wide = (of: string): Node => ({
      id: "root",
      type: "frame",
      children: Array.from({ length: 12 }, (_, n) => ({ id: `i${n}`, type: "instance", of })),
    });
    const components: Record<string, Component> = {
      a: { name: "A", root: wide("b") },
      b: { name: "B", root: wide("c") },
      c: { name: "C", root: wide("d") },
      d: { name: "D", root: wide("e") },
      e: { name: "E", root: { id: "root", type: "frame" } },
    };
    const result = expandChecked({ id: "x", type: "instance", of: "a" }, components);
    expect(result.problems.join()).toContain("more than 8000 layers");
  });

  test("the drawn tree is memoised per tree", () => {
    const doc = design(screenRoot);
    expect(drawn(doc)).toBe(drawn(doc));
  });
});

describe("overrides and props through set", () => {
  const doc = design(screenRoot);

  test("a field bound to a prop writes the prop; others write over", () => {
    const next = edit(doc, [
      { op: "set", screen: "home", layers: ["dock/home/label"], fields: { text: "Start" } },
      { op: "set", screen: "home", layers: ["dock/extra"], fields: { gap: 4 } },
    ]);
    const raw = findNode(screenById(next, "home")?.root as Node, "dock");
    expect(raw?.over).toEqual({ "home/label": { text: "Start" }, extra: { gap: 4 } });
    expect(findNode(drawn(next), "dock/home/label")?.text).toBe("Start");
    expect(findNode(drawn(next), "dock/extra")?.gap).toBe(4);
  });

  test("a direct inner layer's text and hidden go to its props, and null restores", () => {
    const root: Node = {
      id: "root",
      type: "frame",
      children: [{ id: "save", type: "instance", of: "button" }],
    };
    let next = edit(design(root), [
      { op: "set", screen: "home", layers: ["save/label"], fields: { text: "Save" } },
      { op: "set", screen: "home", layers: ["save/icon"], fields: { hidden: true } },
    ]);
    const save = () => findNode(screenById(next, "home")?.root as Node, "save");
    expect(save()?.props).toEqual({ label: "Save", icon: false });
    expect(save()?.over).toBeUndefined();
    next = edit(next, [
      { op: "set", screen: "home", layers: ["save/label"], fields: { text: null } },
    ]);
    expect(save()?.props).toEqual({ icon: false });
  });

  test("props set on the instance merge, and null removes one", () => {
    const next = edit(doc, [
      { op: "set", screen: "home", layers: ["dock"], fields: { over: { extra: { gap: 2 } } } },
      { op: "set", screen: "home", layers: ["dock"], fields: { over: { extra: null } } },
    ]);
    expect(findNode(screenById(next, "home")?.root as Node, "dock")?.over).toBeUndefined();
  });

  test("a field the inner layer can't take is refused, naming the layer", () => {
    expect(
      problemsOf(doc, [
        { op: "set", screen: "home", layers: ["dock/home/label"], fields: { dir: "row" } },
      ]),
    ).toContain("screens/home/dock/home/label: dir doesn't apply to a text.");
    expect(
      problemsOf(doc, [{ op: "set", screen: "home", layers: ["dock/nope"], fields: { gap: 1 } }]),
    ).toContain("nope isn't a layer inside Dock");
  });

  test("remove can't reach inside an instance and says what to do", () => {
    expect(problemsOf(doc, [{ op: "remove", screen: "home", layers: ["dock/extra"] }])).toContain(
      "It's inside instance dock",
    );
  });

  test("a state's change on an instance is a delta on that state only", () => {
    const next = edit(doc, [
      {
        op: "set",
        screen: "home",
        state: "busy",
        layers: ["dock/home/label"],
        fields: { text: "Working" },
      },
    ]);
    expect(findNode(drawn(next), "dock/home/label")?.text).toBe("Home");
    expect(findNode(drawn(next, "busy"), "dock/home/label")?.text).toBe("Working");
    const screen = screenById(next, "home");
    expect(screen?.states?.[0]?.delta.edit?.[0]?.id).toBe("dock");
    expect(findNode(stateTree(screen as never), "dock")?.over).toBeUndefined();
  });

  test("a link may start at an inner layer and plays from it", () => {
    const next = edit(doc, [
      { op: "link", from: { screen: "home", layer: "dock/home" }, to: { screen: "home" } },
    ]);
    expect(linksAt(next, { screen: "home" }).map((link) => link.from.layer)).toEqual(["dock/home"]);
  });
});

describe("component ops", () => {
  const plain: Node = {
    id: "root",
    type: "frame",
    children: [
      {
        id: "bar",
        type: "frame",
        name: "Bar",
        dir: "row",
        margin: [0, 8],
        fill: "#eeeeee",
        children: [
          { id: "hello", type: "text", text: "Hello Tomas" },
          { id: "go", type: "icon", icon: "arrow-right" },
        ],
      },
    ],
  };
  const start = (() => {
    const doc = design(plain, {});
    return edit(doc, [
      { op: "state", screen: "home", id: "late" },
      { op: "set", screen: "home", state: "late", layers: ["hello"], fields: { text: "Bye" } },
      { op: "link", from: { screen: "home", layer: "go" }, to: { screen: "home" } },
    ]);
  })();

  test("make_component keeps the look in Default and every state, and moves links in", () => {
    const made = edit(start, [{ op: "make_component", screen: "home", layer: "bar", id: "bar" }]);
    const raw = screenById(made, "home")?.root as Node;
    expect(findNode(raw, "bar")).toEqual({
      id: "bar",
      type: "instance",
      of: "bar",
      margin: [0, 8],
    });
    expect(made.components?.bar?.name).toBe("Bar");
    expect(look(drawn(made))).toEqual(look(drawn(start)));
    expect(look(drawn(made, "late"))).toEqual(look(drawn(start, "late")));
    expect(made.links?.[0]?.from.layer).toBe("bar/go");
  });

  test("detach after make gives back the same tree, IDs and links", () => {
    const made = edit(start, [{ op: "make_component", screen: "home", layer: "bar", id: "bar" }]);
    const back = edit(made, [{ op: "detach", screen: "home", layer: "bar" }]);
    expect(drawn(back)).toEqual(drawn(start));
    expect(drawn(back, "late")).toEqual(drawn(start, "late"));
    expect(back.links?.[0]?.from.layer).toBe("go");
  });

  test("detach gives fresh IDs that don't clash with the screen's", () => {
    const root: Node = {
      id: "root",
      type: "frame",
      children: [
        { id: "label", type: "text", text: "Mine" },
        { id: "save", type: "instance", of: "button" },
      ],
    };
    const back = edit(design(root, { button }), [{ op: "detach", screen: "home", layer: "save" }]);
    const tree = screenById(back, "home")?.root as Node;
    expect(findNode(tree, "label-2")?.text).toBe("Add");
    expect(findNode(tree, "save")?.type).toBe("frame");
  });

  test("component creates and replaces; remove_component refuses while used, naming a use", () => {
    const doc = design(screenRoot);
    expect(problemsOf(doc, [{ op: "remove_component", id: "dock" }])).toContain(
      "Dock is used on Home (dock)",
    );
    expect(problemsOf(doc, [{ op: "remove_component", id: "button" }])).toContain(
      "Button is used on component Dock",
    );
    const renamed = edit(doc, [{ op: "component", id: "button", name: "Action" }]);
    expect(renamed.components?.button?.name).toBe("Action");
    expect(renamed.components?.button?.root).toEqual(button.root);
    const solo = edit(design({ id: "root", type: "frame" }, { button }), [
      { op: "remove_component", id: "button" },
    ]);
    expect(solo.components).toEqual({});
  });
});

describe("validation", () => {
  const refused = (doc: unknown) => {
    const checked = checkFile(doc);
    if (checked.ok) throw new Error("expected problems");
    return checked.problems.map((problem) => `${problem.at}: ${problem.message}`).join("\n");
  };
  const withInstance = (node: Record<string, unknown>, components = { button, dock }) =>
    design({ id: "root", type: "frame", children: [node as Node] }, components);

  test("names an unknown component, prop and option", () => {
    expect(refused(withInstance({ id: "x", type: "instance", of: "nope" }))).toContain(
      "screens/home/root/x: of: component nope isn't in the file.",
    );
    expect(
      refused(withInstance({ id: "x", type: "instance", of: "button", props: { size: "big" } })),
    ).toContain(
      "screens/home/root/x: props: size isn't a property of Button (label, icon, state).",
    );
    expect(
      refused(withInstance({ id: "x", type: "instance", of: "button", props: { state: "hot" } })),
    ).toContain("props.state: use rest, pressed or disabled.");
  });

  test("names an override of a missing layer, a bad override field, and slot content with no slot", () => {
    const problems = refused(
      withInstance({
        id: "x",
        type: "instance",
        of: "button",
        over: { ghost: { text: "Hi" }, label: { gap: 4 } },
        children: [{ id: "c", type: "text", text: "Tomas" }],
      }),
    );
    expect(problems).toContain("over: ghost isn't a layer inside Button.");
    expect(problems).toContain("screens/home/root/x/over/label: gap doesn't apply to a text.");
    expect(problems).toContain("children: Button has no slot");
  });

  test("names a property bound to a missing layer and a slot that isn't a frame", () => {
    const broken: Component = {
      name: "Broken",
      root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: "x" }] },
      props: {
        title: { kind: "text", layer: "gone", default: "x" },
        body: { kind: "slot", layer: "t" },
      },
    };
    const problems = refused(design({ id: "root", type: "frame" }, { broken }));
    expect(problems).toContain(
      "components/broken/props/title: layer: gone isn't a layer of the component's root.",
    );
    expect(problems).toContain(
      "components/broken/props/body: layer: t is a text; a slot is a frame.",
    );
  });

  test.each([
    ["state", "over"],
    ["props", "on"],
  ])("names a cycle through a variant called %s, option %s", (name, option) => {
    const a: Component = {
      name: "A",
      root: { id: "root", type: "frame" },
      props: {
        [name]: {
          kind: "variant",
          options: ["rest", option],
          default: "rest",
          deltas: { [option]: { add: [{ id: "a", type: "instance", of: "a" }] } },
        },
      },
    };
    expect(refused(design({ id: "root", type: "frame" }, { a }))).toContain(
      "components/a: a → a uses itself; a component can't hold itself.",
    );
  });

  test("values shaped like an instance use no component", () => {
    const params = { type: "instance", of: "a" };
    const words: Node = { id: "w", type: "instance", of: "words", props: params };
    const canvas: Node = { id: "c", type: "canvas", motion: "glow", params };
    const root: Node = { id: "root", type: "frame", children: [words, canvas] };
    const deltas = { on: { edit: [{ id: "w", delta: { set: { props: params } } }] } };
    expect([...usedComponents([root, { state: { kind: "variant", deltas } }])]).toEqual(["words"]);
  });

  test("names a cycle between components", () => {
    const a: Component = {
      name: "A",
      root: { id: "root", type: "frame", children: [{ id: "b", type: "instance", of: "b" }] },
    };
    const b: Component = {
      name: "B",
      root: { id: "root", type: "frame", children: [{ id: "a", type: "instance", of: "a" }] },
    };
    expect(refused(design({ id: "root", type: "frame" }, { a, b }))).toContain(
      "components/a: a → b → a uses itself",
    );
  });

  test("checks a variant's delta as the tree it draws", () => {
    const bad: Component = {
      ...button,
      props: {
        state: {
          kind: "variant",
          options: ["rest", "hot"],
          default: "rest",
          deltas: { hot: { set: { fill: "not a colour" } } },
        },
      },
    };
    expect(refused(design({ id: "root", type: "frame" }, { button: bad }))).toContain(
      "components/button/props/state/hot",
    );
  });

  test("a screen whose instances together draw past the cap is refused", () => {
    const many = (count: number, make: (n: number) => Node): Node => ({
      id: "root",
      type: "frame",
      children: Array.from({ length: count }, (_, n) => make(n)),
    });
    const leaf: Component = {
      name: "Leaf",
      root: many(300, (n) => ({ id: `f${n}`, type: "frame" })),
    };
    const mid: Component = {
      name: "Mid",
      root: many(12, (n) => ({ id: `l${n}`, type: "instance", of: "leaf" })),
    };
    const root = many(3, (n) => ({ id: `m${n}`, type: "instance", of: "mid" }));
    expect(refused(design(root, { leaf, mid }))).toContain(
      "screens/home: Instances draw more than 8000 layers here.",
    );
  });

  test("make_component names the component's root after the layer", () => {
    const doc = design(
      {
        id: "main",
        type: "frame",
        children: [
          { id: "bar", type: "frame", children: [{ id: "root", type: "text", text: "Tomas" }] },
        ],
      },
      {},
    );
    const made = edit(doc, [{ op: "make_component", screen: "home", layer: "bar", id: "bar" }]);
    expect(made.components?.bar?.root.id).toBe("bar");
  });

  test("an edit naming a missing component is refused at its step", () => {
    const doc = design({ id: "root", type: "frame" }, {});
    const done = applyOps(doc, [
      { op: "layer", screen: "home", node: { id: "x", type: "instance", of: "nope" } },
    ]);
    expect(done.ok).toBe(false);
    if (!done.ok) expect(done.step).toBe(1);
  });
});

describe("merge", () => {
  test("components merge like tokens: unrelated changes both land; the same one clashes", () => {
    const base = design(screenRoot);
    const ours = edit(base, [{ op: "component", id: "button", name: "Ours" }]);
    const theirs = edit(base, [{ op: "component", id: "dock", name: "Their dock" }]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.components?.button?.name).toBe("Ours");
    expect(merged.doc.components?.dock?.name).toBe("Their dock");
    const rival = edit(base, [{ op: "component", id: "button", name: "Theirs" }]);
    const clash = mergeDocs(base, ours, rival);
    expect(clash.clashes).toEqual(["Ours"]);
    expect(clash.doc.components?.button?.name).toBe("Ours");
  });
});

describe("what agents read", () => {
  const doc = design(screenRoot);

  test("read shows instances compactly unless asked to expand", () => {
    const screen = screenById(doc, "home") as never;
    const compact = readScreen(doc, 1, screen);
    expect(JSON.stringify(compact.tree)).not.toContain("dock/home");
    const full = readScreen(doc, 1, screen, undefined, undefined, undefined, 0, true);
    expect(JSON.stringify(full.tree)).toContain("dock/home/label");
    const inner = readScreen(doc, 1, screen, undefined, "dock/home/label");
    expect(inner.tree?.id).toBe("dock/home/label");
  });

  test("outline signs each component in one line; read component gives its tree", () => {
    expect(componentsOutline(doc.components)).toEqual({
      components: {
        button: "Button: label text, icon toggle, state rest|pressed|disabled",
        dock: "Dock: extra slot",
      },
    });
    expect(componentsOutline(undefined)).toEqual({});
    expect(readComponent(doc, 1, "dock", undefined, 1)?.tree?.children).toBe(2);
    expect(readComponent(doc, 1, "nope")).toBeUndefined();
  });

  test("the kit names the components topic in one line and its example is valid", () => {
    const topics = (kitAnswer() as { topics: Record<string, string> }).topics;
    expect(topics.components?.length).toBeLessThan(80);
    const kit = kitAnswer("components") as { example: Op[] };
    const doc0 = design({ id: "root", type: "frame" }, {});
    const tokens = {
      "radius.sm": { type: "dimension", value: 4 },
      "color.accent": { type: "color", value: "#3355ff" },
      "color.on-accent": { type: "color", value: "#ffffff" },
      "color.raised": { type: "color", value: "#eeeeee" },
      "color.text-faint": { type: "color", value: "#999999" },
      "type.button": { type: "typography", value: { size: 15, weight: 600 } },
    } as const;
    const done = applyOps({ ...doc0, tokens: { modes: ["light"], set: tokens } }, kit.example);
    expect(done.ok ? "" : JSON.stringify(done.problems)).toBe("");
    if (done.ok)
      expect(
        findNode(drawnTree(done.file, screenById(done.file, "home") as never), "save/label")?.text,
      ).toBe("Save draft");
  });
});
