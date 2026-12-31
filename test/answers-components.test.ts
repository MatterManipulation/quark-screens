import { describe, expect, test } from "vitest";
import { answerBudget, componentsList, outline, readScreen } from "../src/answers.js";
import { readComponent } from "../src/answers-components.js";
import type { Component, DesignFile, Node, Screen } from "../src/model/types.js";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

const options = Array.from({ length: 24 }, (_, n) => `option-number-${n}-for-mira`);
const heavy = (n: number): Component => ({
  name: `Studio desk part ${n}`,
  root: { id: "root", type: "frame", children: [{ id: "label", type: "text", text: "Tomas" }] },
  props: Object.fromEntries(
    Array.from({ length: 6 }, (_, p) => [
      `look${p}`,
      { kind: "variant", options, default: options[0] as string },
    ]),
  ),
});

const screen = (root: Node): Screen => ({
  id: "home",
  name: "Home",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
});
const doc = (root: Node, components: Record<string, Component>, links: DesignFile["links"] = []) =>
  ({
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [{ id: "main", name: "Main", screens: [screen(root)] }],
    components,
    links,
  }) as DesignFile;

describe("component answers stay in budget", () => {
  test("outline names many components, and components: true gives their properties", () => {
    const components = Object.fromEntries(
      Array.from({ length: 40 }, (_, n) => [`part${n}`, heavy(n)]),
    );
    const file = doc({ id: "root", type: "frame" }, components);
    const names = Object.keys(components);
    const answer = outline(file, 1) as { components?: Record<string, string>; properties?: string };
    expect(answer.components).toEqual({ "this file": names.join(", ") });
    expect(answer.properties).toContain("components: true and find");
    expect(bytes(answer)).toBeLessThan(4 * 1024);
    expect(componentsList(file, 1)).toMatchObject({
      components: { "this file": names.join(", ") },
      properties: expect.stringContaining("cursor 0"),
    });
    const seen: string[] = [];
    let cursor: number | undefined = 0;
    for (let guard = 0; cursor !== undefined && guard < 20; guard++) {
      const page: { components: object; cursor?: number } = componentsList(file, 1, cursor);
      expect(bytes(page)).toBeLessThanOrEqual(answerBudget);
      seen.push(...Object.keys(page.components));
      cursor = page.cursor;
    }
    expect(seen).toEqual(names);
  });

  test("a few components keep their properties; find narrows them, and says when none match", () => {
    const light = (n: number): Component => ({ ...heavy(n), props: {} });
    const file = doc({ id: "root", type: "frame" }, { one: light(1), two: light(2) });
    const signed = outline(file, 1) as { components?: Record<string, string>; properties?: string };
    expect(signed.components?.one).toBe("Studio desk part 1");
    expect(signed.properties).toBeUndefined();
    expect(Object.keys(componentsList(file, 1, undefined, "TWO").components)).toEqual(["two"]);
    expect(componentsList(file, 1, undefined, "nope")).toMatchObject({
      components: {},
      none: expect.stringContaining("nope"),
    });
  });

  test("more components than an answer names are counted", () => {
    const many = Object.fromEntries(Array.from({ length: 1500 }, (_, n) => [`p${n}`, heavy(n)]));
    const answer = outline(doc({ id: "root", type: "frame" }, many), 1) as {
      components?: Record<string, string>;
    };
    const named = answer.components?.["this file"]?.split(", ") ?? [];
    expect(answer.components?.["not named"]).toBe(
      `${1500 - named.length} more; components: true with cursor 0 lists every one`,
    );
    expect(named.length).toBeGreaterThan(400);
    expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
  });

  test("long names and many screens stay inside the budget together", () => {
    const long = (n: number) => `${"component-".repeat(5)}${n}`;
    const many = Object.fromEntries(Array.from({ length: 400 }, (_, n) => [long(n), heavy(n)]));
    const one = doc({ id: "root", type: "frame" }, many);
    const [page] = one.pages;
    const [screen] = page?.screens ?? [];
    const screens = Array.from({ length: 400 }, (_, n) => ({
      ...screen,
      id: `screen-${n}`,
      name: `A screen with a name that goes on for quite some length, as some do ${n}`,
    }));
    const file = { ...one, pages: [{ ...page, screens }] } as unknown as typeof one;
    const first = outline(file, 1) as { more?: string; components?: object };
    expect(bytes(first.components)).toBeLessThan(9 * 1024);
    expect(bytes(first)).toBeLessThanOrEqual(answerBudget);
    expect(first.more).toMatch(/More screens follow/);
  });

  test("read component pages a wide tree with the cursor", () => {
    const wide: Component = {
      name: "List",
      root: {
        id: "root",
        type: "frame",
        children: Array.from({ length: 900 }, (_, n) => ({
          id: `row${n}`,
          type: "text",
          text: `Mira's studio desk booking number ${n}, kept for Tomas until Friday`,
        })),
      },
    };
    const file = doc({ id: "root", type: "frame" }, { list: wide });
    const ids: string[] = [];
    let cursor: number | undefined = 0;
    for (let guard = 0; cursor !== undefined && guard < 20; guard++) {
      const answer = readComponent(file, 1, "list", undefined, undefined, cursor);
      expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
      const kids = (answer?.tree?.children ?? []) as readonly { id: string }[];
      ids.push(...kids.map((kid) => kid.id));
      cursor = answer?.cursor;
    }
    expect(ids).toHaveLength(900);
    expect(new Set(ids).size).toBe(900);
  });
});

test("a compact read lists links from layers inside its instances", () => {
  const button: Component = {
    name: "Button",
    root: { id: "root", type: "frame", children: [{ id: "label", type: "text", text: "Save" }] },
  };
  const file = doc(
    { id: "root", type: "frame", children: [{ id: "save", type: "instance", of: "button" }] },
    { button },
    [{ from: { screen: "home", layer: "save/label" }, to: null }],
  );
  const answer = readScreen(file, 1, file.pages[0]?.screens[0] as Screen);
  expect(JSON.stringify(answer.tree)).not.toContain("save/label");
  expect(answer.links.map((link) => link.layer)).toEqual(["save/label"]);
});
