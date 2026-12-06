import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import type { DesignFile, Screen } from "../src/model/types.js";

const base: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light"],
    set: {
      "color.ink": { type: "color", value: "#111111" },
      "color.paper": { type: "color", value: "#ffffff" },
    },
  },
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
          root: { id: "root", type: "frame" },
        },
        {
          id: "help",
          name: "Help",
          w: 390,
          h: 844,
          x: 500,
          y: 0,
          root: { id: "root", type: "frame" },
        },
      ],
    },
  ],
};

function edit(doc: DesignFile, ops: Parameters<typeof applyOps>[1]): DesignFile {
  const done = applyOps(doc, ops);
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file;
}

describe("mergeDocs", () => {
  test("a kept screen stays in its place, and one ours added lands after its neighbour", () => {
    const ours0 = edit(base, [{ op: "set", screen: "home", layers: ["root"], fields: { gap: 8 } }]);
    const page = ours0.pages[0];
    if (!page) throw new Error("no page");
    const added = {
      ...page.screens[0],
      id: "about",
      name: "About",
    } as (typeof page.screens)[number];
    const ours: DesignFile = {
      ...ours0,
      pages: [
        {
          ...page,
          screens: [page.screens[0], added, ...page.screens.slice(1)] as typeof page.screens,
        },
      ],
    };
    const theirs = edit(base, [
      { op: "set", screen: "help", layers: ["root"], fields: { pad: 4 } },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.doc.pages[0]?.screens.map((screen) => screen.id)).toEqual([
      "home",
      "about",
      "help",
    ]);
    expect(screenById(merged.doc, "home")?.root.gap).toBe(8);
  });

  test("lays our changes over theirs and keeps their unrelated work", () => {
    const ours = edit(base, [{ op: "set", screen: "home", layers: ["root"], fields: { gap: 8 } }]);
    const theirs = edit(base, [
      { op: "set", screen: "help", layers: ["root"], fields: { pad: 4 } },
      { op: "tokens", set: { "color.ink": { type: "color", value: "#222222" } } },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(screenById(merged.doc, "home")?.root.gap).toBe(8);
    expect(screenById(merged.doc, "help")?.root.pad).toBe(4);
    expect(merged.doc.tokens.set["color.ink"]?.value).toBe("#222222");
  });

  test("names what both sides changed differently, and ours wins it", () => {
    const ours = edit(base, [
      { op: "set", screen: "home", layers: ["root"], fields: { gap: 8 } },
      { op: "tokens", set: { "color.ink": { type: "color", value: "#000000" } } },
    ]);
    const theirs = edit(base, [
      { op: "set", screen: "home", layers: ["root"], fields: { gap: 12 } },
      { op: "tokens", set: { "color.ink": { type: "color", value: "#333333" } } },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual(["Home · Root · Gap", "color.ink"]);
    expect(merged.clashParts).toEqual(["layer:home/root.gap", "token:color.ink"]);
    expect(screenById(merged.doc, "home")?.root.gap).toBe(8);
    expect(merged.doc.tokens.set["color.ink"]?.value).toBe("#000000");
  });

  test("a removal on our side removes; their new token stays", () => {
    const ours = edit(base, [
      { op: "remove_screen", id: "help" },
      { op: "tokens", set: { "color.paper": null } },
    ]);
    const theirs = edit(base, [
      { op: "tokens", set: { "color.line": { type: "color", value: "#cccccc" } } },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(screenById(merged.doc, "help")).toBeUndefined();
    expect(Object.keys(merged.doc.tokens.set).sort()).toEqual(["color.ink", "color.line"]);
  });

  test("a screen ours moved to another page lands there", () => {
    const [main] = base.pages;
    if (!main) throw new Error("no page");
    const [home, help] = main.screens;
    if (!home || !help) throw new Error("no screens");
    const twoPages: DesignFile = {
      ...base,
      pages: [main, { id: "more", name: "More", screens: [] }],
    };
    const ours: DesignFile = {
      ...twoPages,
      pages: [
        { ...main, screens: [home] },
        { id: "more", name: "More", screens: [help] },
      ],
    };
    const theirs = edit(twoPages, [
      { op: "set", screen: "home", layers: ["root"], fields: { pad: 4 } },
    ]);
    const merged = mergeDocs(twoPages, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.pages.map((page) => page.screens.map((screen) => screen.id))).toEqual([
      ["home"],
      ["help"],
    ]);
    expect(screenById(merged.doc, "home")?.root.pad).toBe(4);
  });

  test("a screen both sides moved to different pages is a clash", () => {
    const [main] = base.pages;
    if (!main) throw new Error("no page");
    const [home, help] = main.screens;
    if (!home || !help) throw new Error("no screens");
    const pagesWith = (more: Screen[], other: Screen[]): DesignFile => ({
      ...base,
      pages: [
        { ...main, screens: [home, ...(more.length || other.length ? [] : [help])] },
        { id: "more", name: "More", screens: more },
        { id: "other", name: "Other", screens: other },
      ],
    });
    const start = pagesWith([], []);
    const merged = mergeDocs(start, pagesWith([help], []), pagesWith([], [help]));
    expect(merged.clashes).toEqual(["Help · Page"]);
    expect(merged.clashParts).toEqual(["screen:help.page"]);
    expect(merged.doc.pages.map((page) => page.screens.map((screen) => screen.id))).toEqual([
      ["home"],
      ["help"],
      [],
    ]);
  });
});
