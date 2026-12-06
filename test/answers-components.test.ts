import { describe, expect, test } from "vitest";
import { answerBudget, outline, readScreen } from "../src/answers.js";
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
  test("outline pages components with the cursor, every one reached once", () => {
    const components = Object.fromEntries(
      Array.from({ length: 40 }, (_, n) => [`part${n}`, heavy(n)]),
    );
    const file = doc({ id: "root", type: "frame" }, components);
    const seen: string[] = [];
    let cursor: number | undefined = 0;
    let screens = 0;
    for (let guard = 0; cursor !== undefined && guard < 20; guard++) {
      const answer = outline(file, 1, undefined, cursor) as ReturnType<typeof outline> & {
        components?: Record<string, string>;
      };
      expect(bytes(answer)).toBeLessThanOrEqual(answerBudget);
      seen.push(...Object.keys(answer.components ?? {}));
      screens += answer.pages.flatMap((page) => page.screens).length;
      cursor = answer.cursor;
    }
    expect(seen).toEqual(Object.keys(components));
    expect(screens).toBe(1);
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
