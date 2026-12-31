import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { kitAnswer, outline, readScreen } from "../src/answers.js";
import { findAnswer } from "../src/answers-find.js";
import { lookPlan, lookWidths } from "../src/look.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { opsWords } from "../src/service.js";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

const home: Screen = {
  id: "home",
  name: "Home",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  widths: [390, 768, 1280],
  root: {
    id: "root",
    type: "frame",
    children: [
      {
        id: "row",
        type: "frame",
        gap: 8,
        at: { desk: { dir: "row", gap: 24 } },
        children: [{ id: "title", type: "text", text: "Book a desk, Mira" }],
      },
      { id: "email", type: "field", placeholder: "Email" },
    ],
  },
  states: [{ id: "typing", name: "Typing", delta: {}, keyboard: "email" }],
};

const many: Node[] = Array.from({ length: 900 }, (_, index) => ({
  id: `row-${index}`,
  type: "text",
  text: `Desk ${index} booked by Tomas for the studio, with a long note to fill bytes`,
}));

const file = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  breakpoints: { tablet: 768, desk: 1280 },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [
        home,
        {
          id: "list",
          name: "List",
          w: 390,
          h: "hug",
          x: 500,
          y: 0,
          root: { id: "root", type: "frame", children: many },
        },
      ],
    },
  ],
} as unknown as DesignFile;

describe("agent answers for widths", () => {
  test("outline names breakpoints, a screen's widths and keyboard states", () => {
    const answer = outline(file, 3);
    expect(answer.breakpoints).toEqual({ tablet: 768, desk: 1280 });
    const screen = answer.pages[0]?.screens[0];
    expect(screen?.widths).toEqual([390, 768, 1280]);
    expect(screen?.states).toEqual(["typing (keyboard)"]);
  });

  test("a size every screen shares is said once, one that differs on its screen", () => {
    const [page] = file.pages;
    const [screen] = page?.screens ?? [];
    const pair = (w: number) =>
      ({
        ...file,
        pages: [{ ...page, screens: [screen, { ...screen, id: "second", w }] }],
      }) as unknown as DesignFile;
    const same = outline(pair(screen?.w ?? 0), 3);
    expect(same).toMatchObject({ size: `every screen ${screen?.w}×${screen?.h}` });
    expect(same.pages[0]?.screens[0]).not.toHaveProperty("size");
    const apart = outline(pair(1440), 3);
    expect(apart).not.toHaveProperty("size");
    expect(apart.pages[0]?.screens[1]?.size).toBe(`1440×${screen?.h}`);
  });

  test("outline finds a page by its name too, and names the pages when none matches", () => {
    const name = file.pages[0]?.name ?? "";
    expect(outline(file, 3, name.toUpperCase()).pages).toHaveLength(1);
    // The whole file's, whichever page is asked for: a file holds 400.
    expect(outline(file, 3, "Nowhere").screens).toBe("2 of 400");
    const none = outline(file, 3, "Nowhere") as { note?: string };
    expect(none.note).toContain(`No page Nowhere; the pages are ${name}`);
  });

  test("read at a width lays that width's changes over each layer", () => {
    const stored = readScreen(file, 3, home);
    expect(findNode(stored.tree as Node, "row")?.at).toBeDefined();
    const wide = readScreen(file, 3, home, undefined, undefined, undefined, 0, false, 1280);
    expect(wide.width).toBe(1280);
    expect(findNode(wide.tree as Node, "row")).toMatchObject({ dir: "row", gap: 24 });
    expect(wide.states?.[0]?.keyboard).toBe("email");
  });

  test("look draws one width, a breakpoint, or all of a screen's widths", () => {
    expect(lookWidths(file, home, undefined)).toEqual([undefined]);
    expect(lookWidths(file, home, 600)).toEqual([600]);
    expect(lookWidths(file, home, "desk")).toEqual([1280]);
    expect(lookWidths(file, home, "all")).toEqual([390, 768, 1280]);
    expect(lookWidths(file, { w: 390 }, "all")).toEqual([390, 768, 1280]);
    expect(lookWidths(file, home, "huge")).toBeUndefined();
  });

  test("look plans each state at each width, against pictures only at the screen's own", () => {
    const plan = lookPlan(file, { screen: "home", state: "all", width: "all", against: true });
    if (plan.gone) throw new Error(plan.gone);
    expect(plan.cases.map((item) => `${item.state ?? "default"}@${item.width ?? ""}`)).toEqual([
      "default@390",
      "default@768",
      "default@1280",
      "typing@390",
      "typing@768",
      "typing@1280",
    ]);
    expect(plan.unmatched).toEqual(["default/light", "typing/light"]);
    expect(lookPlan(file, { screen: "home", width: "huge" })).toEqual({
      gone: "width",
      name: "huge",
    });
  });

  test("find answers names and counts first, then pages every use inside the budget", () => {
    const first = findAnswer(file, "tomas");
    expect(Object.keys(first).slice(0, 4)).toEqual(["find", "kind", "uses", "where"]);
    expect(first.uses).toBe(900);
    expect(first.where).toEqual({ List: 900 });
    const seen: string[] = [];
    let cursor: number | undefined = 0;
    for (let page = 0; cursor !== undefined && page < 20; page++) {
      const answer = findAnswer(file, "tomas", cursor);
      expect(bytes(answer)).toBeLessThanOrEqual(48 * 1024);
      seen.push(...(answer.matches ?? []).map((match) => match.at));
      cursor = answer.cursor;
    }
    expect(new Set(seen).size).toBe(900);
    expect(findAnswer(file, "Nobody").hint).toMatch(/no words match it/);
  });

  test("the kit has one line for each new op", () => {
    const ops = (kitAnswer("ops") as { ops: Record<string, string> }).ops;
    const rare = (kitAnswer("ops", "breakpoints") as { ops: Record<string, string> }).ops;
    expect(rare.breakpoints).toMatch(/"op":"breakpoints"/);
    expect((kitAnswer("ops") as { more: string }).more).toContain("breakpoints");
    expect(ops.replace).toMatch(/"op":"replace"/);
    expect(ops.set).toMatch(/"at"\?:"desk"/);
  });

  test("tool and input descriptions stay within 240 bytes", () => {
    const source = readFileSync(new URL("../src/service.ts", import.meta.url), "utf8");
    const descriptions = [...source.matchAll(/description:\s*\n?\s*"((?:[^"\\]|\\.)*)"/g)].map(
      (match) => match[1] ?? "",
    );
    expect(descriptions.length).toBeGreaterThan(10);
    for (const text of descriptions) expect(bytes(text) - 2).toBeLessThanOrEqual(240);
  });

  // The one longer description: it spares most edits a call to the kit.
  test("edit's list of the usual ops stays within 850 bytes, each op one the kit explains", () => {
    expect(bytes(opsWords)).toBeLessThanOrEqual(850);
    const [, set = "", ...rest] = opsWords.split("\n");
    const named = [set.slice('{"op":"'.length).split('"')[0], ...rest.map((l) => l.split(" ")[0])];
    const { ops } = kitAnswer("ops") as { ops: Record<string, string> };
    for (const name of named) {
      const more = (kitAnswer("ops", name) as { ops: Record<string, string> }).ops;
      expect({ ...ops, ...more }).toHaveProperty([name ?? ""]);
    }
  });
});
