// What an agent's edit may leave a control showing, and the few spellings a link and a variant take.
import { describe, expect, test } from "vitest";
import { kitAnswer } from "../src/answers.js";
import { journeyList } from "../src/journeys.js";
import { drawnTree } from "../src/model/components.js";
import { allScreens, applyOps, type Op } from "../src/model/edit.js";
import { snapshotLibrary } from "../src/model/libraries.js";
import { blankFile } from "../src/model/starters.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";

const text = (id: string, words: string) => ({ id, type: "text", text: words });
const frame = (id: string, children: unknown[] = []) => ({ id, type: "frame", children });
const sent = (from: DesignFile, ops: unknown[], by: "agent" | "person" = "agent") =>
  applyOps(from, ops as Op[], { by });
const made = (from: DesignFile, ops: unknown[], by?: "agent" | "person"): DesignFile => {
  const result = sent(from, ops, by);
  if (!result.ok) throw new Error(result.problems[0]?.message);
  return result.file;
};
const refusal = (from: DesignFile, ops: unknown[]) => {
  const result = sent(from, ops);
  return result.ok ? "taken" : `${result.step}: ${result.problems[0]?.message}`;
};
const controls = [
  { id: "sw", type: "switch" },
  { id: "sg", type: "segmented", labels: ["3 days", "Week"], value: "Week" },
  { id: "pr", type: "progress", h: 4 },
];
const design = made(blankFile("neutral"), [
  { op: "component", id: "c", root: frame("cr", controls) },
  { op: "screen", id: "a", root: frame("root", [frame("f"), ...controls]) },
  { op: "state", screen: "a", id: "s", name: "S" },
  { op: "screen", id: "b", root: frame("root", [{ id: "i", type: "instance", of: "c" }]) },
]);
const set = (layer: string, fields: object, more: object = {}) => [
  { op: "set", screen: "a", layers: [layer], fields, ...more },
];

describe("a control's value", () => {
  test.each([
    ["sw", "yes", /^1: value: give "on" or "off"/],
    ["sw", true, /^1: value is words: a switch takes "on" or "off"/],
    ["sg", "Month", /^1: value: give one of its labels: 3 days, Week/],
    ["sg", "1", /one of its labels/],
    ["pr", "half", /"0" to "100"/],
    ["pr", "0.4", /"0" to "100", like "40"/],
    ["pr", " ", /"0" to "100"/],
    ["sw", "a{b", /"on" or "off"/],
    ["sw", "{color.accent}", /"on" or "off"/],
  ])("%s %j is refused, saying what it takes", (layer, value, words) => {
    expect(refusal(design, set(layer, { value }))).toMatch(words);
  });

  test.each([
    ["sw", "on"],
    ["sw", "true"],
    ["sg", "3 days"],
    ["pr", "0"],
    ["pr", "57"],
  ])("%s %j is taken", (layer, value) => {
    expect(refusal(design, set(layer, { value }))).toBe("taken");
  });

  test("is checked in a state, in an instance and when its labels change", () => {
    const labels = ["Day", "Month"];
    expect(refusal(design, set("sw", { value: "yes" }, { state: "s" }))).toMatch(/"on" or "off"/);
    const inside = { op: "set", screen: "b", layers: ["i/sw"], fields: { value: "yes" } };
    expect(refusal(design, [inside])).toMatch(/"on" or "off"/);
    expect(refusal(design, set("sg", { labels }))).toMatch(/labels: Day, Month/);
    expect(refusal(design, set("sg", { labels, value: "Day" }))).toBe("taken");
    // A state's own choice, stranded by new labels on Default.
    const chosen = made(design, set("sg", { value: "3 days" }, { state: "s" }));
    expect(refusal(chosen, set("sg", { labels: ["Week", "Month"] }))).toMatch(/Week, Month/);
  });

  test("inside an instance is judged with its variants on", () => {
    const days = { set: { labels: ["Day", "Week", "Month"] } };
    const range = { kind: "variant", options: ["two", "days"], default: "two" };
    const file = made(design, [
      {
        op: "component",
        id: "pick",
        root: frame("pr", [{ id: "sg", type: "segmented", labels: ["First", "Second"] }]),
        props: { range: { ...range, deltas: { days: { edit: [{ id: "sg", delta: days }] } } } },
      },
    ]);
    const placed = (value: string, props?: object) =>
      refusal(file, [
        {
          op: "layer",
          screen: "a",
          node: { id: "p", type: "instance", of: "pick", props, over: { sg: { value } } },
        },
      ]);
    expect(placed("Week", { range: "days" })).toBe("taken");
    expect(placed("Second", { range: "days" })).toMatch(/labels: Day, Week, Month/);
    expect(placed("Second", { range: "two" })).toBe("taken");
    expect(placed("Week", { range: "two" })).toMatch(/labels: First, Second/);
    // The variant changing under a value that stays strands it too.
    const week = made(file, [
      {
        op: "layer",
        screen: "a",
        node: {
          id: "p",
          type: "instance",
          of: "pick",
          props: { range: "days" },
          over: { sg: { value: "Week" } },
        },
      },
    ]);
    expect(refusal(week, set("p", { props: { range: "two" } }))).toMatch(/labels: First, Second/);
  });

  test("the person's own, and one that was there before, stay", () => {
    const month = made(design, set("sg", { value: "Month" }), "person");
    expect(refusal(month, set("f", { gap: 8 }))).toBe("taken");
    expect(refusal(month, [{ op: "state", screen: "a", id: "t", name: "T" }])).toBe("taken");
    expect(refusal(month, set("sw", { value: "yes" }))).toMatch(/"on" or "off"/);
  });

  test("copied or placed as the design already held it is not the edit's own", () => {
    const month = made(design, set("sg", { value: "Month" }), "person");
    const copies = [
      { op: "screen", id: "copy", from: "a" },
      { op: "duplicate", screen: "a", layers: ["sg"] },
      { op: "state", screen: "a", id: "t", name: "T", from: "s" },
    ];
    for (const op of copies) expect(refusal(month, [op])).toBe("taken");
    // The same word stranded by the edit on another control is the edit's own.
    const other = { id: "o", type: "segmented", labels: ["Day", "Month"], value: "Month" };
    const two = made(month, [{ op: "layer", screen: "b", node: other }]);
    const fields = { labels: ["Day", "Year"] };
    expect(refusal(two, [{ op: "set", screen: "b", layers: ["o"], fields }])).toMatch(/Day, Year/);
    const kept = {
      op: "component",
      id: "old",
      root: frame("or", [{ id: "sw", type: "switch", value: "on" }]),
      props: {
        v: {
          kind: "variant",
          options: ["x", "y"],
          default: "x",
          deltas: { y: { edit: [{ id: "sw", delta: { set: { value: "yes" } } }] } },
        },
      },
    };
    const place = (of: string) => ({
      op: "layer",
      screen: "a",
      node: { id: "p", type: "instance", of, props: { v: "y" } },
    });
    // The variant holds it, drawn on no screen yet.
    const held = made(design, [kept], "person");
    expect(refusal(held, [place("old")])).toBe("taken");
    // Written in the same batch, it is the edit's own.
    expect(refusal(design, [kept, place("old")])).toMatch(/"on" or "off"/);
    // So does a library, linked in the batch that places it.
    const library = snapshotLibrary(held, { file: "kit", title: "Kit", rev: 1 }, "kit");
    const link = { op: "link_library", id: "kit", from: "Kit" };
    const linked = applyOps(design, [link, place("kit.old")] as Op[], {
      by: "agent",
      libraries: new Map([[0, library]]),
    });
    expect(linked.ok ? "taken" : linked.problems[0]?.message).toBe("taken");
  });

  test("in a repeated row comes from the row", () => {
    const row = frame("row", [{ id: "done", type: "progress", h: 4, value: "{data.done}" }]);
    const ops = [
      { op: "data", id: "jobs", samples: { some: [{ done: "40" }] } },
      { op: "layer", screen: "a", node: { ...frame("list", [row]), repeat: "jobs" } },
    ];
    expect(refusal(design, ops)).toBe("taken");
  });
});

test("a link takes the default state by name", () => {
  const from = { screen: "a", state: "default", layer: "f" };
  const linked = made(design, [{ op: "link", from, to: { screen: "b", state: "default" } }]);
  expect(linked.links).toEqual([{ from: { screen: "a", layer: "f" }, to: { screen: "b" } }]);
  expect(made(linked, [{ op: "unlink", from }]).links ?? []).toEqual([]);
  const back = made(design, [{ op: "link", from: { screen: "a", layer: "f" }, to: "back" }]);
  expect(back.links?.[0]?.to).toBe("back");
});

describe("a variant with a layer", () => {
  const root = frame("root", [
    frame("art", [{ id: "leaf", type: "vector", svg: "<path d='M0 0'/>" }]),
    text("label", "Fern"),
  ]);
  const variant = (deltas: unknown, layer = "leaf") => [
    {
      op: "component",
      id: "plant",
      root,
      props: {
        kind: { kind: "variant", options: ["fern", "lily"], default: "fern", layer, deltas },
      },
    },
  ];
  const svg = { set: { svg: "<path d='M1 1'/>" } };
  const kept = (deltas: unknown, layer?: string) =>
    made(design, variant(deltas, layer)).components?.plant?.props?.kind;

  test("its changes are that layer's", () => {
    const art = { set: { fill: "#fe0000" } };
    expect(kept({ lily: art }, "art")).toEqual({
      kind: "variant",
      options: ["fern", "lily"],
      default: "fern",
      deltas: { lily: { edit: [{ id: "art", delta: art }] } },
    });
    expect(JSON.stringify(kept({ lily: svg }))).toContain('"id":"leaf"');
  });

  test("changes that name their layers stay where they are", () => {
    const words = { id: "label", delta: { set: { text: "Lily" } } };
    expect(kept({ lily: { edit: [words] } })).toMatchObject({
      deltas: { lily: { edit: [words] } },
    });
    expect(kept({ lily: { set: { fill: "#fe0000" }, edit: [words] } }, "art")).toMatchObject({
      deltas: { lily: { edit: [{ id: "art" }, words] } },
    });
  });

  test("a replace takes that layer's place, and what stands beside it stays", () => {
    const badge = { replace: { ...frame("art"), fill: "#fe0000" } };
    const file = made(design, variant({ lily: badge }, "art"));
    expect(file.components?.plant?.props?.kind).toMatchObject({
      deltas: { lily: { edit: [{ id: "art", delta: badge }] } },
    });
    const placed = { id: "p", type: "instance", of: "plant", props: { kind: "lily" } };
    const shown = made(file, [{ op: "layer", screen: "a", node: placed }]);
    const screen = allScreens(shown).find((item) => item.id === "a");
    if (!screen) throw new Error("no screen a");
    const drawn = JSON.stringify(findNode(drawnTree(shown, screen), "p"));
    expect(drawn).toContain('"text":"Fern"');
    expect(drawn).toContain("#fe0000");
    expect(drawn).not.toContain("svg");
  });

  test("a layer that isn't there is still refused", () => {
    expect(refusal(design, variant({ lily: svg }, "nope"))).toMatch(/nope isn't a layer/);
  });
});

describe("the kit", () => {
  type Ops = { ops: Record<string, string> | string[]; more?: string; none?: string };
  const ops = (query?: string) => kitAnswer("ops", query) as Ops;

  test("whole, it names the ops it leaves out, and a query brings each", () => {
    const whole = ops();
    const rare = (whole.more ?? "").replace(/^[^:]*: |\.$/g, "").split(", ");
    expect(rare.length).toBeGreaterThan(5);
    for (const name of rare) {
      expect(Object.keys(whole.ops)).not.toContain(name);
      expect(Object.keys(ops(name).ops)).toContain(name);
    }
  });

  test("a query finds ops by whole words, and lists every op when none match", () => {
    expect(Object.keys(ops("set").ops)).toEqual(["set"]);
    expect(Object.keys(ops("link").ops)).toContain("unlink");
    // A word of a format, when no op is called that.
    expect(Object.keys(ops("mode").ops)).toEqual(expect.arrayContaining(["tokens", "screen"]));
    expect(ops("zzz")).toMatchObject({ none: 'No op matches "zzz".' });
    expect(ops("zzz").ops).toContain("layer");
  });

  test("a field query answers with those fields alone", () => {
    const answer = kitAnswer("fields", "value") as { fields: Record<string, string> };
    expect(answer.fields.value).toMatch(/"on"\|"off"/);
    expect(Object.keys(answer.fields).join(", ").split(", ")).not.toContain("radius");
  });

  test("a short query finds fields by whole words, a type says where it is explained", () => {
    type Fields = { fields: object; types?: Record<string, string> };
    const names = (query: string) =>
      Object.keys((kitAnswer("fields", query) as Fields).fields)
        .join(", ")
        .split(", ");
    expect(names("row")).toContain("dir");
    expect(names("col")).toEqual(expect.arrayContaining(["cols", "minCol"]));
    expect(names("min")).toEqual(expect.arrayContaining(["minW", "minH"]));
    expect(names("max")).toContain("maxW");
    expect(names("px")).toContain("w");
    expect(names("w")).toEqual(["w"]);
    expect((kitAnswer("fields", "instance") as Fields).types?.instance).toMatch(/kit components/);
  });

  test("the general limits are said once, with the topics", () => {
    expect(kitAnswer()).toMatchObject({
      limits: expect.stringMatching(/400 screens.*2000 layers/),
    });
  });

  test("an answer that names the journey op says how its format comes", () => {
    expect((journeyList(design) as { add: string }).add).toMatch(/kit ops with query journey/);
    expect(ops("journey").ops).toHaveProperty("journey");
  });

  test("brands come only when an icon isn't found", () => {
    expect(kitAnswer("icons", "house")).not.toHaveProperty("brands");
    expect(kitAnswer("icons", "zzz-nope")).toHaveProperty("brands");
  });
});
