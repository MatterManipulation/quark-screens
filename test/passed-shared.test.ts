// A part that passed is held to everything it uses as that changes around it: whatever the
// change, the answer is the one a fresh copy of the file gets, however deep the use is.
import { afterAll, describe, expect, test, vi } from "vitest";
import type { DesignFile } from "../src/model/types.js";

type Fields = Readonly<Record<string, unknown>>;
const frame = (id: string, children: readonly object[] = [], fields = {}) => ({
  id,
  type: "frame",
  children,
  ...fields,
});
const text = (id: string, fields = {}) => ({ id, type: "text", text: "Hi", ...fields });
const uses = (id: string, of: string, fields = {}) => ({ id, type: "instance", of, ...fields });
const component = (root: object, props?: object) => ({ name: "C", root, ...(props && { props }) });
const canvas = (motion: string, params: object) => ({
  ...{ id: "c", type: "canvas", w: 9, h: 9 },
  ...{ motion, params },
});
const color = (value: string) => ({ type: "color", value });
const px = (value: unknown) => ({ type: "dimension", value });
const picture = { name: "a.png", type: "image/png", w: 1, h: 1, bytes: 1 };
const font = { name: "a.woff2", type: "font/woff2", family: "A", bytes: 1 };
const motion = (max: number, kind = "number") => ({
  name: "M",
  code: "export default () => ({})",
  params: {
    speed: kind === "number" ? { kind, min: 0, max, default: 1 } : { kind, default: true },
  },
});
const kit = {
  ...{ file: "f", title: "Kit", rev: 1 },
  tokens: { "kit.ink": color("#111111"), "kit.gap": px(4) },
  components: {
    button: component(frame("b", [text("label", { color: "{kit.ink}" })]), {
      Label: { kind: "text", layer: "label", default: "Go" },
    }),
    wide: component(frame("w", [text("x", { at: { desk: { size: 20 } } })])),
  },
  motions: { spin: motion(9) },
};
/** Its components name one another as the file's own do, not as `loop.leaf`. */
const loop = {
  ...{ file: "g", title: "Loop", rev: 1 },
  components: { leaf: component(frame("a", [uses("i", "other")])), other: component(frame("b")) },
};
const label = { Label: { kind: "text", layer: "label", default: "Go" } };
const sized = {
  Size: {
    ...{ kind: "variant", options: ["s", "l"], default: "s" },
    deltas: { l: { edit: [{ id: "in", delta: { set: { of: "other" } } }] } },
  },
};

/** One screen for each way to use something shared, named after it. */
const layers: Readonly<Record<string, object>> = {
  colour: text("x", { color: "{ink}" }),
  gradient: frame("x", [], { fill: "linear-gradient({ink}, {proto})" }),
  shadow: frame("x", [], { shadow: "0 0 {gap} {ink}" }),
  runs: text("x", { text: "ab", runs: ["a", { text: "b", fill: "{ink}" }] }),
  length: frame("x", [], { minCol: "{gap}" }),
  picture: { id: "x", type: "image", src: "pic", w: 9, h: 9 },
  pictures: { id: "x", type: "image", src: { light: "pic", dark: "dim" }, w: 9, h: 9 },
  motion: canvas("orb", { speed: 5 }),
  kitMotion: canvas("kit.spin", { speed: 5 }),
  overMotion: uses("x", "moving", { over: { c: { motion: "alt" } } }),
  nested: uses("x", "top", { over: { "mid/in/deep": { text: "Yo", color: "{ink}" } } }),
  prop: uses("x", "top", { props: { Label: "Now" } }),
  variant: uses("x", "sized", { props: { Size: "l" }, over: { "in/last": { text: "Yo" } } }),
  slot: uses("x", "slotted", { children: [uses("y", "leaf"), text("z", { color: "{ink}" })] }),
  kitButton: uses("x", "kit.button", { props: { Label: "Go" }, over: { label: { text: "a" } } }),
  width: text("x", { at: { desk: { size: 20 } } }),
  rows: frame("x", [text("row", { text: "{data.name}" })], { repeat: "plants" }),
  icon: { id: "x", type: "icon", icon: "star" },
  proto: uses("x", "constructor", { over: { toString: { color: "{valueOf}" } } }),
  protoPicture: { id: "x", type: "image", src: "hasOwnProperty", w: 9, h: 9 },
};
const base = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      ink: color("#111111"),
      proto: color("{ink}"),
      gap: px("{step}"),
      step: { type: "dimension", modes: { light: 4, dark: 8 } },
      valueOf: color("#222222"),
    },
  },
  breakpoints: { desk: 1280 },
  assets: { pic: picture, dim: picture, hasOwnProperty: picture },
  motions: { orb: motion(9), alt: motion(9) },
  data: { plants: { many: [{ name: "Fern" }] } },
  components: {
    leaf: component(frame("l", [text("deep")])),
    middle: component(frame("m", [uses("in", "leaf")])),
    top: component(frame("t", [uses("mid", "middle"), text("label")]), label),
    other: component(frame("o", [text("last", { color: "{ink}" })])),
    sized: component(frame("s", [uses("in", "leaf")]), sized),
    slotted: component(frame("s", [frame("hole")]), { Hole: { kind: "slot", layer: "hole" } }),
    constructor: component(frame("p", [text("toString")])),
    moving: component(frame("v", [canvas("orb", {})]), {
      speed: { kind: "number", layer: "c", min: 0, max: 9, default: 1 },
    }),
  },
  libraries: { kit, loop },
  pages: [
    {
      id: "p",
      name: "P",
      screens: [
        ...Object.entries(layers).map(([id, layer]) => ({ id, root: frame("root", [layer]) })),
        // What only a state's change uses.
        ...(["other", "kit.button"] as const).map((of, n) => ({
          id: `state${n}`,
          root: frame("root", [text("x")]),
          states: [
            {
              id: "s",
              name: "S",
              delta: { add: [uses("late", of), text("y", { color: "{ink}" })] },
            },
          ],
        })),
        { id: "mode", mode: "dark", root: frame("root") },
        { id: "ref", ref: "pic", refs: { "default/dark": "dim" }, root: frame("root") },
      ].map((screen) => ({ name: "S", x: 0, y: 0, w: 390, h: 844, ...screen })),
    },
  ],
} as unknown as DesignFile;

/** `file` with what `path` names replaced, or taken out: a copy, as an edit makes one. */
function put(file: unknown, path: readonly string[], value?: unknown): never {
  const [key = "", ...rest] = path;
  const { [key]: old, ...others } = file as Fields;
  const next = rest.length ? put(old, rest, value) : value;
  return (next === undefined ? others : { ...(file as object), [key]: next }) as never;
}
type Check = typeof import("../src/model/validate.js").checkFile;

/** The check with the suite's switch, which really runs each skipped check, or as shipped. */
async function checking(locks: "1" | "0") {
  vi.stubEnv("SCREENS_LOCK_DESIGNS", locks);
  vi.resetModules();
  const { checkFile }: { checkFile: Check } = await import("../src/model/validate.js");
  const answer = (file: unknown, icon?: (name: string) => boolean) => {
    try {
      return checkFile(file, { icon });
    } catch (error) {
      return String(error);
    }
  };
  const refusedAt = (file: unknown) => {
    const checked = checkFile(file);
    return checked.ok ? [] : checked.problems.map(({ at }) => at.split("/").slice(0, 2).join("/"));
  };
  return { answer, refusedAt };
}
const ways = [
  ["with every skipped check really run", await checking("1")],
  ["as shipped", await checking("0")],
] as const;
afterAll(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The design with one screen alone, holding `layer`. */
const holding = (layer: object) => {
  const [page] = base.pages;
  const only = { ...page?.screens[0], id: "only", root: frame("root", [layer]) };
  return put(base, ["pages"], [{ ...page, screens: [only] }]);
};

/** What changes, and the parts it breaks; every one passed just before. */
const breaks: Readonly<Record<string, readonly [string, unknown, readonly string[]]>> = {
  "a token goes": ["tokens/set/valueOf", undefined, ["screens/proto"]],
  "a colour becomes a length": ["tokens/set/valueOf", px(1), ["screens/proto"]],
  "a length another token points at goes below zero": [
    "tokens/set/step",
    px(-4),
    ["screens/length"],
  ],
  "a length goes below zero in one mode": [
    "tokens/set/step",
    { type: "dimension", modes: { light: 4, dark: -1 } },
    ["screens/length"],
  ],
  "a mode is added that no picture is given for first": [
    "tokens/modes",
    ["dusk", "light", "dark"],
    ["screens/pictures"],
  ],
  "a picture goes": ["assets/dim", undefined, ["screens/pictures", "screens/ref"]],
  "a picture becomes a font": ["assets/hasOwnProperty", font, ["screens/protoPicture"]],
  "a motion goes": ["motions", {}, ["components/moving", "screens/motion"]],
  "a motion only an override names goes": ["motions/alt", undefined, ["screens/overMotion"]],
  "a motion's range narrows": ["motions/orb", motion(2), ["components/moving"]],
  "a motion's setting changes kind": ["motions/orb", motion(9, "toggle"), ["components/moving"]],
  "a component two components down loses a layer": [
    "components/leaf",
    component(frame("l")),
    ["screens/nested"],
  ],
  "a component loses a property": ["components/top/props", undefined, ["screens/prop"]],
  "a component loses a variant's option": [
    "components/sized/props/Size",
    { kind: "variant", options: ["s"], default: "s" },
    ["screens/variant"],
  ],
  "the component a variant swaps in loses a layer": [
    "components/other",
    component(frame("o")),
    ["screens/variant"],
  ],
  "a component loses its slot": ["components/slotted/props", undefined, ["screens/slot"]],
  "a component named like an object's own method goes": [
    "components/constructor",
    undefined,
    ["screens/proto"],
  ],
  "a component inside others goes": [
    "components/leaf",
    undefined,
    ["components/middle", "components/sized", "screens/slot"],
  ],
  "a component comes to hold itself through others": [
    "components/leaf",
    component(frame("l", [uses("back", "top"), text("deep")])),
    ["components/leaf"],
  ],
  "a component only a state uses goes": [
    "components/other",
    undefined,
    ["components/sized", "screens/state0"],
  ],
  "a library is unlinked": [
    "libraries",
    undefined,
    ["screens/kitButton", "screens/kitMotion", "screens/state1"],
  ],
  "a library's update drops a layer": [
    "libraries/kit",
    { ...kit, rev: 2, components: { ...kit.components, button: component(frame("b"), {}) } },
    ["screens/kitButton"],
  ],
  "a library's update drops a token its component uses": [
    "libraries/kit/tokens",
    { "kit.gap": px(4) },
    ["libraries/kit"],
  ],
  "a library's motion narrows": ["libraries/kit/motions/spin", motion(2), ["screens/kitMotion"]],
  "a library's components come to hold one another": [
    "libraries/loop/components/other",
    component(frame("b", [uses("i", "leaf")])),
    ["libraries/loop"],
  ],
  "a breakpoint goes": ["breakpoints", { tablet: 768 }, ["screens/width"]],
  "a data set goes": ["data", undefined, ["screens/rows"]],
  "a data set's rows lose a field": [
    "data/plants",
    { many: [{ other: "Fern" }] },
    ["screens/rows"],
  ],
  "a component starts to draw rows the file doesn't have": [
    "components/leaf",
    component(frame("l", [text("deep")], { repeat: "nowhere" })),
    ["screens/nested", "screens/slot"],
  ],
  "a component starts to bind a row": [
    "components/leaf",
    component(frame("l", [text("deep", { text: "{data.name}" })])),
    ["screens/slot"],
  ],
};

/** Random edits to what a design's parts share, the same on every run. */
function sharedEdits(seed: number) {
  let state = seed;
  const below = (n: number) => {
    state = (state * 48271) % 2147483647;
    return Math.floor((state / 2147483647) * n);
  };
  const pick = <T>(items: readonly T[]): T => items[below(items.length)] as T;
  const values: Readonly<Record<string, () => unknown>> = {
    "tokens/set": () => {
      const name = `{${pick(["ink", "gap", "step", "valueOf", "kit.gap", "toString"])}}`;
      const plain = [color("#333333"), px(12), px(-3), { type: "number", value: 2 }];
      return pick([...plain, color(name), px(name), { type: "fontFamily", value: "Inter" }]);
    },
    assets: () => pick([picture, font]),
    motions: () => pick([motion(9), motion(2), motion(9, "toggle")]),
    "libraries/kit/motions": () => pick([motion(9), motion(2)]),
    "libraries/kit/tokens": () => pick([color("#444444"), px(-1), px(5)]),
    components: () => {
      const of = pick(["leaf", "other", "middle", "kit.button", "constructor", "toString"]);
      const kids = [text("deep"), text("label"), text("last"), uses("in", of), canvas("orb", {})];
      const own = pick([{}, {}, { repeat: pick(["plants", "nowhere"]) }, { fill: "{ink}" }]);
      const root = frame(
        pick(["l", "s"]),
        kids.filter(() => below(3) > 0),
        own,
      );
      return component(root, pick([undefined, label, sized]));
    },
    "libraries/kit/components": () =>
      pick([component(frame("b", [text("label")]), label), component(frame("b"))]),
  };
  const wholes: Readonly<Record<string, readonly unknown[]>> = {
    "tokens/modes": [["light"], ["dark", "light"], ["light", "dark"], ["light", "dark", "dusk"]],
    breakpoints: [{ desk: 1280 }, { desk: 1000, tablet: 768 }, { tablet: 768 }],
    data: [base.data, undefined, { plants: { many: [{ other: 1 }] } }, { plants: { none: [] } }],
    libraries: [undefined, { kit }, { kit: { ...kit, rev: 2 } }, { other: kit }],
  };
  const at = (file: unknown, path: readonly string[]) =>
    path.reduce((of: unknown, key) => {
      const fields = (of ?? {}) as Fields;
      return Object.hasOwn(fields, key) ? fields[key] : undefined;
    }, file);

  return (file: DesignFile, kept: readonly DesignFile[]): DesignFile => {
    if (below(5) === 0) {
      const [part, options] = pick(Object.entries(wholes));
      return put(file, part.split("/"), pick(options));
    }
    if (below(5) === 0) {
      // A screen beside the others: what it uses may never have been read before.
      const [page] = file.pages;
      const screens = page?.screens ?? [];
      const layer = pick(Object.values(layers));
      const fresh = { ...screens[0], id: `new${below(4)}`, root: frame("root", [layer]) };
      const rest = screens.filter(({ id }) => id !== fresh.id && below(12) > 0);
      return put(file, ["pages"], [{ ...page, screens: [...rest, fresh] }]);
    }
    const [part, value] = pick(Object.entries(values));
    const path = part.split("/");
    const set = at(file, path);
    if (!set) return file;
    const name = pick([...Object.keys(set), "toString", "extra"]);
    const other = pick(Object.values(set).length ? Object.values(set) : [undefined]);
    // As an earlier design had it (that very object), gone, another one's, or a new one.
    const next = pick([at(pick(kept), [...path, name]), undefined, other, value(), value()]);
    return put(file, [...path, name], next);
  };
}

describe.each(ways)("what passed is refused once, %s:", (_way, { answer, refusedAt }) => {
  test("nothing changed: it all passes", () => expect(refusedAt(base)).toEqual([]));

  test.each(Object.entries(breaks))("%s", (_what, [path, value, broken]) => {
    expect(refusedAt(base)).toEqual([]);
    const file = put(base, path.split("/"), value);
    expect(answer(file)).toEqual(answer(structuredClone(file)));
    expect(refusedAt(file)).toEqual(expect.arrayContaining([...broken]));
    // Back as it was, all of it holds again.
    expect(refusedAt(base)).toEqual([]);
  });

  test("words that join into a binding where a component is overridden", () => {
    const joined = { over: { deep: { runs: ["{da", { text: "ta.name}", italic: true }] } } };
    const file = holding(uses("x", "leaf", joined));
    expect(refusedAt(file)).toEqual(["screens/only"]);
  });

  test("a wrong use missed while a component is broken is refused once it is mended", () => {
    const wrong = holding(uses("x", "leaf", { props: { No: "1" } }));
    expect(refusedAt(put(wrong, ["components", "top", "root"], frame("t", [{ id: "?" }])))).toEqual(
      ["components/top"],
    );
    expect(refusedAt(wrong)).toEqual(["screens/only"]);
  });

  test("a screen is checked again while what it uses is broken itself", () => {
    const wrong = put(base, ["tokens", "set", "gap"], px("{ink}"));
    expect(refusedAt(wrong)).toEqual(["tokens/gap"]);
    const worse = put(wrong, ["tokens", "set", "ink"], { type: "color", value: -4 });
    expect(answer(worse)).toEqual(answer(structuredClone(worse)));
    expect(refusedAt(worse)).toContain("screens/length");
  });

  test("a component that passed under one ID is refused under a wrong one", () => {
    expect(refusedAt(base)).toEqual([]);
    const file = put(base, ["components", "no good"], base.components?.leaf);
    expect(refusedAt(file)).toEqual(["components/no good"]);
  });
});

test.each(ways)(
  "random edits to what parts share, %s, get the answer a check without memory gives",
  (_way, { answer, refusedAt }) => {
    expect(refusedAt(base)).toEqual([]);
    const icons = [undefined, (name: string) => name === "star", (name: string) => name !== "star"];
    const counts = { passed: 0, refused: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const change = sharedEdits(seed);
      const kept: DesignFile[] = [base];
      for (let step = 0; step < 300; step++) {
        const file = change(kept[step % kept.length] as DesignFile, kept);
        const icon = icons[step % 10 === 9 ? 2 : step % 2];
        const now = answer(file, icon);
        const plain = answer(structuredClone(file), icon);
        expect([now, answer(file, icon)], `seed ${seed}, step ${step}`).toEqual([plain, plain]);
        const ok = typeof now !== "string" && now.ok;
        counts[ok ? "passed" : "refused"]++;
        if (ok) kept.splice(kept.length < 8 ? kept.length : 1 + (step % 7), 1, file);
      }
    }
    expect(Math.min(counts.passed, counts.refused)).toBeGreaterThan(200);
  },
);
