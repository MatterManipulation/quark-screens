import { describe, expect, test } from "vitest";
import { drawnTree } from "../src/model/components.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { findNode } from "../src/model/states.js";
import type { Component, DesignFile, Node, Screen } from "../src/model/types.js";
import { pickLayer } from "../ui/editor/hand.js";
import { makeTarget } from "../ui/editor/inspector/target.js";

const doc: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  components: {
    chip: {
      name: "Chip",
      root: {
        id: "root",
        type: "frame",
        dir: "row",
        children: [{ id: "word", type: "text", text: "Studio desk" }],
      },
      props: { word: { kind: "text", layer: "word", default: "Studio desk" } },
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
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "tag", type: "instance", of: "chip", w: 120 }],
          },
        },
      ],
    },
  ],
};
const screen = screenById(doc, "home") as Screen;
const chip = doc.components?.chip as Component;

function targetFor(ids: string[], sent: Op[][]) {
  return makeTarget({
    doc,
    mode: "light",
    screen,
    state: undefined,
    tree: screen.root,
    ids,
    apply: (ops) => {
      sent.push([...ops]);
      return undefined;
    },
  });
}

describe("picking into an instance", () => {
  const tree = drawnTree(doc, screen);

  test("a click takes the instance; a double-click goes inside", () => {
    expect(pickLayer(tree, "tag/word", undefined)).toBe("tag");
    expect(pickLayer(tree, "tag/word", "tag", { deeper: true })).toBe("tag/word");
  });
});

describe("the inspector's target", () => {
  test("a picked instance is the stored instance with its component", () => {
    const t = targetFor(["tag"], []);
    expect(t?.instance?.node.type).toBe("instance");
    expect(t?.instance?.component?.name).toBe("Chip");
    expect(t?.has("w")).toBe(true);
  });

  test("a layer inside an instance shows what it draws, and its edits become the instance's", () => {
    const sent: Op[][] = [];
    const t = targetFor(["tag/word"], sent);
    expect(t?.inside?.component.name).toBe("Chip");
    expect(t?.get("text")).toBe("Studio desk");
    t?.set({ text: "Mira" }, "Change text");
    const done = applyOps(doc, sent[0] ?? []);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const stored = findNode(screenById(done.file, "home")?.root as Node, "tag");
    expect(stored?.props).toEqual({ word: "Mira" });
  });
});

describe("an instance's own fields", () => {
  test("show the component root's values until the instance sets its own", () => {
    const withFill: DesignFile = {
      ...doc,
      components: {
        chip: { ...chip, root: { ...chip.root, fill: "#eeeeee" } },
      },
    };
    const t = makeTarget({
      doc: withFill,
      mode: "light",
      screen,
      state: undefined,
      tree: screen.root,
      ids: ["tag"],
      apply: () => undefined,
    });
    expect(t?.get("fill")).toBe("#eeeeee");
    expect(t?.get("w")).toBe(120);
  });
});
