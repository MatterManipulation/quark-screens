import { describe, expect, test } from "vitest";
import { shownTree, templateOf, withSample } from "../src/model/data.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { linksAt } from "../src/model/routes.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import sample from "../src/sample.json" with { type: "json" };

const sprout = () => structuredClone(sample) as unknown as DesignFile;
const long = "Monstera deliciosa in the big pot by the north-facing hall window";

const plants = {
  none: [],
  one: [{ name: "Fern", when: "Today" }],
  many: [
    { name: "Monstera", when: "Tuesday" },
    { name: "Basil", when: "Thursday" },
    { name: "Tomas's cactus", when: "In 9 days" },
  ],
  long: [{ name: long, when: "In 12 days, if the weather stays this grey" }],
  invalid: [{ name: "", when: "-3 days" }],
};

const list = {
  id: "later-card",
  type: "frame",
  fill: "{color.surface}",
  radius: "{radius.card}",
  repeat: "plants",
  children: [
    {
      id: "later-row",
      type: "frame",
      dir: "row",
      gap: 14,
      pad: [14, 16],
      children: [
        { id: "later-name", type: "text", text: "{data.name}", grow: 1, color: "{color.text}" },
        { id: "later-when", type: "text", text: "Due {data.when}", color: "{color.muted}" },
      ],
    },
  ],
};

const fixtureOps: Op[] = [
  { op: "data", id: "plants", samples: plants },
  { op: "layer", screen: "today", node: list },
  { op: "screen", id: "today", data: { plants: "many" } },
];

function withList(ops: readonly Op[] = []): DesignFile {
  const result = applyOps(sprout(), [...fixtureOps, ...ops]);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
}

const today = (file: DesignFile) => screenById(file, "today") as Screen;
const rows = (tree: Node) => findNode(tree, "later-card")?.children ?? [];
const words = (tree: Node, id: string) => findNode(tree, id)?.text;
const refused = (ops: readonly Op[]) => {
  const result = applyOps(sprout(), ops);
  return result.ok ? "" : result.problems.map((p) => p.message).join(" ");
};

describe("a repeat draws its first layer once per row", () => {
  test("the screen's pick fills the rows and binds their words", () => {
    const tree = shownTree(withList(), today(withList()));
    expect(rows(tree).map((row) => row.id)).toEqual(["later-row", "later-row#2", "later-row#3"]);
    expect(words(tree, "later-name")).toBe("Monstera");
    expect(words(tree, "later-name#3")).toBe("Tomas's cactus");
    expect(words(tree, "later-when#2")).toBe("Due Thursday");
    expect(findNode(tree, "later-card")?.repeat).toBeUndefined();
  });

  test("the stored tree keeps the binding; only what is shown is filled", () => {
    const file = withList();
    const stored = findNode(today(file).root, "later-name");
    expect(stored?.text).toBe("{data.name}");
  });

  test("a state picks its own sample over the screen's", () => {
    const file = withList([
      { op: "state", screen: "today", id: "empty", data: { plants: "none" } },
    ]);
    expect(rows(shownTree(file, today(file), "empty"))).toEqual([]);
    expect(rows(shownTree(file, today(file)))).toHaveLength(3);
  });

  test("a screen that picks nothing shows the set's first sample", () => {
    const file = withList([{ op: "screen", id: "today", data: { plants: null } }]);
    expect(today(file).data).toBeUndefined();
    expect(rows(shownTree(file, today(file)))).toEqual([]);
  });

  test("look's data choice draws every repeat with that sample", () => {
    const file = withSample(withList(), "long");
    const tree = shownTree(file, today(file), "failed");
    expect(rows(tree)).toHaveLength(1);
    expect(words(tree, "later-name")).toBe(long);
  });

  test("a copy's ID leads back to the layer it copies", () => {
    expect(templateOf("later-row#3")).toBe("later-row");
    expect(templateOf("dock/label#2")).toBe("dock/label");
    expect(templateOf("later-row")).toBe("later-row");
  });

  test("a press link on the repeated layer shows only while there is a row to press", () => {
    const file = withList([
      { op: "link", from: { screen: "today", layer: "later-row" }, to: { screen: "plant" } },
      { op: "state", screen: "today", id: "empty", data: { plants: "none" } },
    ]);
    const pressed = (state?: string) =>
      linksAt(file, { screen: "today", ...(state && { state }) }).some(
        (link) => link.from.layer === "later-row",
      );
    expect(pressed()).toBe(true);
    expect(pressed("empty")).toBe(false);
  });
});

describe("invalid sample data is refused", () => {
  test("a binding outside a repeat", () => {
    expect(
      refused([{ op: "set", screen: "today", layers: ["title"], fields: { text: "{data.name}" } }]),
    ).toContain("outside a repeat");
  });

  test("a repeat over a set the file lacks", () => {
    expect(refused([{ op: "layer", screen: "today", node: list }])).toContain(
      "repeat names data set plants",
    );
  });

  test("rows that aren't flat", () => {
    expect(
      refused([
        {
          op: "data",
          id: "plants",
          samples: { many: [{ name: { first: "Mira" } }] },
        } as unknown as Op,
      ]),
    ).toContain("many[0].name");
  });

  test("a binding no row can fill", () => {
    const typo = structuredClone(list);
    (typo.children[0]?.children[0] as { text: string }).text = "{data.nmae}";
    expect(
      refused([
        { op: "data", id: "plants", samples: plants },
        { op: "layer", screen: "today", node: typo },
      ]),
    ).toContain("no row has nmae");
  });

  test("a pick of a sample the set doesn't have", () => {
    expect(
      refused([
        { op: "data", id: "plants", samples: plants },
        { op: "screen", id: "today", data: { plants: "lots" } },
      ]),
    ).toContain("plants has no sample lots");
  });

  test("a repeat inside a repeat", () => {
    const nested = structuredClone(list);
    (nested.children[0] as Record<string, unknown>).repeat = "plants";
    expect(
      refused([
        { op: "data", id: "plants", samples: plants },
        { op: "layer", screen: "today", node: nested },
      ]),
    ).toContain("inside another repeat");
  });

  test("too many rows", () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ name: `Plant ${i}` }));
    expect(refused([{ op: "data", id: "plants", samples: { many } }])).toContain("up to 200 rows");
  });

  test("removing a set a repeat still uses", () => {
    const result = applyOps(withList(), [{ op: "remove_data", id: "plants" }]);
    expect(result.ok ? "" : result.problems[0]?.message).toContain("isn't in the file");
  });
});

describe("data sets as edits", () => {
  test("replacing a set drops picks of samples it no longer has, and says so", () => {
    const result = applyOps(withList(), [
      { op: "data", id: "plants", samples: { one: plants.one } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(today(result.file).data).toBeUndefined();
    expect(result.notes.join(" ")).toContain("no longer has");
    expect(result.touched.map((item) => item.screen)).toContain("today");
  });

  test("the file with data still passes the whole-file check", () => {
    const checked = checkFile(withList());
    expect(checked.ok ? [] : checked.problems).toEqual([]);
  });

  test("merge takes each data set as one unit: both sides' sets survive", () => {
    const base = withList();
    const ours = applyOps(base, [
      { op: "data", id: "plants", samples: { ...plants, one: [{ name: "Mint", when: "Now" }] } },
    ]);
    const theirs = applyOps(base, [
      { op: "data", id: "people", samples: { one: [{ name: "Mira" }] } },
    ]);
    if (!ours.ok || !theirs.ok) throw new Error("setup");
    const merged = mergeDocs(base, ours.file, theirs.file);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.data?.plants?.one?.[0]?.name).toBe("Mint");
    expect(merged.doc.data?.people?.one?.[0]?.name).toBe("Mira");
  });

  test("both sides changing one set is a clash named by the set", () => {
    const base = withList();
    const a = applyOps(base, [
      { op: "data", id: "plants", samples: { one: [{ name: "A", when: "Now" }] } },
    ]);
    const b = applyOps(base, [
      { op: "data", id: "plants", samples: { one: [{ name: "B", when: "Now" }] } },
    ]);
    if (!a.ok || !b.ok) throw new Error("setup");
    expect(mergeDocs(base, a.file, b.file).clashes).toContain("data plants");
  });
});
