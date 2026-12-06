import { describe, expect, test } from "vitest";
import { expandData } from "../src/model/data.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import {
  compactRuns,
  joinRuns,
  retext,
  runsOf,
  runsWithin,
  styleRange,
  withoutKey,
} from "../src/model/runs.js";
import { findNode, stateTree } from "../src/model/states.js";
import type { DesignFile, Node, RunValue } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const intro: readonly RunValue[] = [
  { text: "From a template", weight: 600 },
  " starts one from a ",
  { text: ".pptx", family: "{font.mono}", chip: "{color.raised}" },
];
const words = joinRuns(intro);

function file(text: Node): DesignFile {
  return {
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.text": { type: "color", modes: { light: "#161616", dark: "#ededed" } },
        "color.raised": { type: "color", modes: { light: "#f0f0ee", dark: "#2a2a2e" } },
        "color.accent": { type: "color", value: "#3b5bdb" },
        "font.mono": { type: "fontFamily", value: "JetBrains Mono" },
        "space.4": { type: "dimension", value: 16 },
      },
    },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          {
            id: "deck",
            name: "Studio desk",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: { id: "root", type: "frame", children: [text] },
            states: [{ id: "busy", name: "Busy", delta: {} }],
          },
        ],
      },
    ],
  };
}

const base = () => file({ id: "intro", type: "text", text: words, runs: intro });

function edit(doc: DesignFile, ops: readonly Op[]) {
  const done = applyOps(doc, ops);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done;
}

function problems(doc: unknown): string[] {
  const result = checkFile(doc);
  return result.ok ? [] : result.problems.map((p) => p.message);
}

const introOf = (doc: DesignFile, state?: string) =>
  findNode(stateTree(screenById(doc, "deck") as never, state), "intro") as Node;

describe("checks", () => {
  test("a layer whose runs join to its text, with known tokens, is valid", () => {
    expect(problems(base())).toEqual([]);
  });

  test("runs that don't join to the text say what they read", () => {
    const [problem] = problems(file({ id: "intro", type: "text", text: "Other", runs: intro }));
    expect(problem).toContain(`joined they read "${words}" but text is "Other"`);
  });

  test("a token a run names must be in the file and of the run style's kind", () => {
    const unknown = problems(
      file({ id: "i", type: "text", text: "Mira", runs: [{ text: "Mira", fill: "{color.ink}" }] }),
    );
    expect(unknown[0]).toContain("runs (run 1) fill: token {color.ink} isn't in the file");
    const wrong = problems(
      file({ id: "i", type: "text", text: "Mira", runs: [{ text: "Mira", chip: "{space.4}" }] }),
    );
    expect(wrong[0]).toContain("{space.4} is a dimension token; runs (run 1) chip needs color");
  });

  test("a run's style is checked like the layer field of its kind; unknown keys are named", () => {
    const bad = (run: unknown) =>
      problems(file({ id: "i", type: "text", text: "Mira", runs: [run] } as unknown as Node))[0];
    expect(bad({ text: "Mira", weight: 5000 })).toContain("at run 1: weight is 100 to 900");
    expect(bad({ text: "Mira", underline: true })).toContain("underline isn't a run style");
    expect(bad({ text: "" })).toContain("at run 1: give it words");
    expect(bad(7)).toContain("at run 1: is a list of words");
  });

  test("at most 200 runs; none is an empty list", () => {
    const many = Array.from({ length: 201 }, () => "a");
    expect(problems(file({ id: "i", type: "text", text: "a".repeat(201), runs: many }))[0]).toBe(
      "runs holds at most 200 runs.",
    );
    expect(problems(file({ id: "i", type: "text", text: "", runs: [] }))[0]).toContain(
      "null takes them away",
    );
  });

  test("only a text layer takes runs", () => {
    expect(
      problems(file({ id: "i", type: "field", runs: ["Mira"] } as unknown as Node))[0],
    ).toContain("runs doesn't apply to a field");
  });
});

describe("writing runs", () => {
  test("runs given alone make the text; a run's color is its fill", () => {
    const done = edit(file({ id: "intro", type: "text", text: "Old" }), [
      {
        op: "set",
        screen: "deck",
        layers: ["intro"],
        fields: { runs: [{ text: "Mira", color: "{color.accent}" }, " is here"] },
      },
    ]);
    const node = introOf(done.file);
    expect(node.text).toBe("Mira is here");
    expect(node.runs).toEqual([{ text: "Mira", fill: "{color.accent}" }, " is here"]);
  });

  test("a whole layer written with runs and no text gets its text", () => {
    const done = edit(file({ id: "x", type: "text", text: "x" }), [
      {
        op: "layer",
        screen: "deck",
        parent: "root",
        node: { id: "intro", type: "text", runs: intro } as unknown as Node,
      },
    ]);
    expect(introOf(done.file).text).toBe(words);
  });

  test("new words inside one run stay in that run, silently", () => {
    const done = edit(base(), [
      {
        op: "set",
        screen: "deck",
        layers: ["intro"],
        fields: { text: "From a saved template starts one from a .pptx" },
      },
    ]);
    expect(introOf(done.file).runs).toEqual([
      { text: "From a saved template", weight: 600 },
      " starts one from a ",
      intro[2],
    ]);
    expect(done.notes).toEqual([]);
  });

  test("words replaced across runs take the first run's style, and the edit says so", () => {
    const done = edit(base(), [
      {
        op: "set",
        screen: "deck",
        layers: ["intro"],
        fields: { text: "From a deck made from a .pptx" },
      },
    ]);
    const node = introOf(done.file);
    expect(runsOf(node)).toBeDefined();
    expect(node.runs).toEqual([{ text: "From a deck made", weight: 600 }, " from a ", intro[2]]);
    expect(done.notes).toEqual(["New words take the style of “From a template”."]);
  });

  test("runs: null makes the words plain; text alone on a plain layer is unchanged", () => {
    const done = edit(base(), [
      { op: "set", screen: "deck", layers: ["intro"], fields: { runs: null } },
    ]);
    expect(introOf(done.file).runs).toBeUndefined();
    expect(introOf(done.file).text).toBe(words);
  });

  test("a state may replace the runs; Default keeps its own", () => {
    const done = edit(base(), [
      {
        op: "set",
        screen: "deck",
        state: "busy",
        layers: ["intro"],
        fields: { runs: [{ text: "Working", italic: true }, " on it"] },
      },
    ]);
    const screen = screenById(done.file, "deck");
    const delta = screen?.states?.[0]?.delta;
    expect(delta?.edit?.[0]?.delta.set).toEqual({
      text: "Working on it",
      runs: [{ text: "Working", italic: true }, " on it"],
    });
    expect(introOf(done.file, "busy").text).toBe("Working on it");
    expect(introOf(done.file).runs).toEqual(intro);
    expect(problems(done.file)).toEqual([]);
  });

  test("a state that changes only the words keeps the runs following them", () => {
    const done = edit(base(), [
      {
        op: "set",
        screen: "deck",
        state: "busy",
        layers: ["intro"],
        fields: { text: "From a template starts one from a .key" },
      },
    ]);
    expect(runsOf(introOf(done.file, "busy"))?.at(-1)).toEqual({
      text: ".key",
      family: "{font.mono}",
      chip: "{color.raised}",
    });
  });
});

describe("merge", () => {
  test("runs merge per screen like any field: ours on one screen, theirs on another", () => {
    const two: DesignFile = (() => {
      const doc = base();
      const page = doc.pages[0];
      const first = page?.screens[0];
      if (!page || !first) throw new Error("no screen");
      return {
        ...doc,
        pages: [{ ...page, screens: [first, { ...first, id: "help", name: "Help", x: 500 }] }],
      };
    })();
    const ours = edit(two, [
      { op: "set", screen: "deck", layers: ["intro"], fields: { runs: ["From a template"] } },
    ]).file;
    const theirs = edit(two, [
      {
        op: "set",
        screen: "help",
        layers: ["intro"],
        fields: { runs: [{ text: "Tomas", weight: 700 }] },
      },
    ]).file;
    const merged = mergeDocs(two, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(findNode(screenById(merged.doc, "deck")?.root as Node, "intro")?.text).toBe(
      "From a template",
    );
    expect(findNode(screenById(merged.doc, "help")?.root as Node, "intro")?.runs).toEqual([
      { text: "Tomas", weight: 700 },
    ]);
  });
});

describe("tokens and words across runs", () => {
  test("renaming a token renames it inside runs", () => {
    const done = edit(base(), [{ op: "rename_token", from: "color.raised", to: "color.chip" }]);
    expect((introOf(done.file).runs as RunValue[])[2]).toEqual({
      text: ".pptx",
      family: "{font.mono}",
      chip: "{color.chip}",
    });
  });

  test("replacing a token reaches runs; replacing words keeps the runs", () => {
    const tokens = edit(base(), [
      { op: "replace", find: "{color.raised}", with: "{color.accent}" },
    ]);
    expect(JSON.stringify(introOf(tokens.file).runs)).toContain("{color.accent}");
    const said = edit(base(), [{ op: "replace", find: "pptx", with: "key" }]);
    expect(introOf(said.file).text).toBe("From a template starts one from a .key");
    expect((introOf(said.file).runs as RunValue[])[2]).toMatchObject({ text: ".key" });
  });

  test("words bound from sample rows bind inside runs", () => {
    const tree: Node = {
      id: "root",
      type: "frame",
      repeat: "people",
      children: [
        {
          id: "hi",
          type: "text",
          text: "Hi {data.name}",
          runs: ["Hi ", { text: "{data.name}", weight: 600 }],
        },
      ],
    };
    const shown = expandData(tree, { data: { people: { one: [{ name: "Mira" }] } } }, {});
    const row = shown.children?.[0] as Node;
    expect(row.text).toBe("Hi Mira");
    expect(runsOf(row)).toEqual([{ text: "Hi " }, { text: "Mira", weight: 600 }]);
  });
});

describe("run helpers", () => {
  test("compactRuns joins neighbours in one style and drops runs when all are plain", () => {
    expect(compactRuns([{ text: "a", weight: 600 }, { text: "b", weight: 600 }, "c", ""])).toEqual([
      { text: "ab", weight: 600 },
      "c",
    ]);
    expect(compactRuns(["a", { text: "b" }])).toBeUndefined();
  });

  test("runsOf draws plain when runs and text disagree (an instance's text prop)", () => {
    expect(runsOf({ id: "i", type: "text", text: "Changed", runs: intro })).toBeUndefined();
    expect(runsOf({ id: "i", type: "text", text: words, runs: intro })?.length).toBe(3);
  });

  test("typing at the end of a run continues it; at the start, the first run", () => {
    expect(retext(intro, words, `${words}x`).runs?.at(-1)).toMatchObject({ text: ".pptxx" });
    expect(retext(intro, words, `Now ${words}`).runs?.[0]).toEqual({
      text: "Now From a template",
      weight: 600,
    });
  });

  test("deleting across runs keeps each side's style and says nothing", () => {
    const done = retext(intro, words, "From a .pptx");
    expect(done.merged).toBeUndefined();
    expect(done.runs).toEqual([{ text: "From a ", weight: 600 }, intro[2]]);
  });

  test("runs that drifted from the text are cleared, and said", () => {
    expect(retext(intro, "Other", "Other!")).toEqual({
      merged: "The styled words no longer matched the text, so the text is plain again.",
    });
  });

  test("styleRange makes a stretch semibold; withoutKey lets the layer's value show", () => {
    const bold = styleRange(undefined, "Mira and Tomas", 9, 14, { weight: 600 });
    expect(bold).toEqual(["Mira and ", { text: "Tomas", weight: 600 }]);
    expect(runsWithin(bold, "Mira and Tomas", 9, 14)).toEqual([{ text: "Tomas", weight: 600 }]);
    expect(styleRange(bold, "Mira and Tomas", 0, 14, { weight: null })).toBeUndefined();
    expect(withoutKey(intro, "weight")).toEqual(["From a template starts one from a ", intro[2]]);
  });
});

describe("read", () => {
  test("a run with only words is kept as its words, so a read shows one short line per run", () => {
    const done = edit(file({ id: "intro", type: "text", text: "x" }), [
      {
        op: "set",
        screen: "deck",
        layers: ["intro"],
        fields: { runs: [{ text: "Mira", weight: 600 }, { text: " and Tomas" }] },
      },
    ]);
    expect(introOf(done.file).runs).toEqual([{ text: "Mira", weight: 600 }, " and Tomas"]);
  });
});
