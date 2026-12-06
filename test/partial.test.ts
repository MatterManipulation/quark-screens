import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { comesWith, planKeep, proposalParts, takeParts, withNeeds } from "../src/model/partial.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";

// Partial Keep scenario: an agent fixes the failing step (a new Retry button in a new
// token, and the shared accent made darker); meanwhile Mira changes Home's headline and,
// separately, the same accent.
const base: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.accent": { type: "color", modes: { light: "#2255ff", dark: "#7799ff" } },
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
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "headline", type: "text", text: "Welcome" }],
          },
        },
        {
          id: "failed",
          name: "Pairing failed",
          w: 390,
          h: 844,
          x: 500,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            fill: "{color.paper}",
            children: [{ id: "why", type: "text", text: "Failed", color: "{color.accent}" }],
          },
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

const proposed = edit(base, [
  { op: "tokens", set: { "color.retry": { type: "color", value: "#118844" } } },
  {
    op: "tokens",
    set: { "color.accent": { type: "color", modes: { light: "#1144dd", dark: "#5577ee" } } },
  },
  { op: "tokens", set: { "color.paper": { type: "color", value: "#fafafa" } } },
  {
    op: "set",
    screen: "failed",
    layers: ["why"],
    fields: { text: "Studio desk didn't answer" },
  },
  {
    op: "layer",
    screen: "failed",
    parent: "root",
    node: { id: "retry", type: "text", text: "Try again", color: "{color.retry}" },
  },
]);

const mine = edit(base, [
  { op: "set", screen: "home", layers: ["headline"], fields: { text: "Hello Mira" } },
  {
    op: "tokens",
    set: { "color.accent": { type: "color", modes: { light: "#ff3366", dark: "#ff7799" } } },
  },
]);

const text = (doc: DesignFile, screen: string, layer: string) => {
  const found = screenById(doc, screen);
  return found ? findNode(found.root, layer)?.text : undefined;
};

describe("proposal parts", () => {
  test("lists screens first, then tokens, each with what it needs", () => {
    const parts = proposalParts(base, proposed);
    expect(parts.map((part) => part.id)).toEqual([
      "screen:failed",
      "token:color.accent",
      "token:color.paper",
      "token:color.retry",
    ]);
    const screen = parts[0];
    expect(screen?.name).toBe("Pairing failed");
    expect(screen?.change).toBe("changed");
    expect([...(screen?.needs ?? [])].sort()).toEqual([
      "token:color.accent",
      "token:color.paper",
      "token:color.retry",
    ]);
    expect(parts.find((part) => part.id === "token:color.retry")?.change).toBe("added");
  });

  test("a kept screen brings the tokens it uses; an unused change stays behind", () => {
    const tokenOnly = edit(base, [
      { op: "tokens", set: { "color.retry": { type: "color", value: "#118844" } } },
      { op: "tokens", set: { "color.spare": { type: "color", value: "#000000" } } },
      {
        op: "layer",
        screen: "failed",
        parent: "root",
        node: { id: "retry", type: "text", text: "Try again", color: "{color.retry}" },
      },
    ]);
    const parts = proposalParts(base, tokenOnly);
    const chosen = new Set(["screen:failed"]);
    expect(comesWith(parts, chosen).map((part) => part.name)).toEqual(["color.retry"]);
    expect(withNeeds(parts, chosen).has("token:color.spare")).toBe(false);
  });

  test("a link to a screen the proposal adds needs that screen", () => {
    const withScreen = edit(base, [
      {
        op: "screen",
        id: "help",
        name: "Help",
        root: { id: "root", type: "frame", children: [] },
      },
      { op: "link", from: { screen: "failed", layer: "why" }, to: { screen: "help" } },
    ]);
    const parts = proposalParts(base, withScreen);
    const link = parts.find((part) => part.kind === "link");
    expect(link?.name).toBe("Pairing failed: why → Help");
    expect(link?.needs).toEqual(["screen:help"]);
  });

  test("a screen drawn over a new screen needs it", () => {
    const sheet = edit(base, [
      { op: "screen", id: "menu", name: "Menu", root: { id: "root", type: "frame" } },
      { op: "screen", id: "failed", under: { screen: "menu" } },
    ]);
    const parts = proposalParts(base, sheet);
    expect(parts.find((part) => part.id === "screen:failed")?.needs).toContain("screen:menu");
  });

  test("taking a screen away takes the links that point at it", () => {
    const linked = edit(base, [
      { op: "link", from: { screen: "home", layer: "headline" }, to: { screen: "failed" } },
    ]);
    const gone = edit(linked, [{ op: "remove_screen", id: "failed" }]);
    const parts = proposalParts(linked, gone);
    const removal = parts.find((part) => part.id === "screen:failed");
    expect(removal?.change).toBe("removed");
    expect(removal?.needs).toHaveLength(1);
    expect(removal?.needs[0]?.startsWith("link:")).toBe(true);
  });
});

describe("partial Keep", () => {
  test("keeping the fixed screen brings its new token, and Mira's headline survives", () => {
    const plan = planKeep(base, proposed, ["screen:failed"]);
    expect([...plan.keep].sort()).toEqual([
      "screen:failed",
      "token:color.accent",
      "token:color.paper",
      "token:color.retry",
    ]);
    const merged = mergeDocs(base, proposed, mine, (part) => plan.keep.has(part));
    expect(text(merged.doc, "failed", "retry")).toBe("Try again");
    expect(merged.doc.tokens.set["color.retry"]?.value).toBe("#118844");
    expect(text(merged.doc, "home", "headline")).toBe("Hello Mira");
  });

  test("the shared token clashes, by name and by part, so both values can be shown", () => {
    const plan = planKeep(base, proposed, ["screen:failed"]);
    const merged = mergeDocs(base, proposed, mine, (part) => plan.keep.has(part));
    expect(merged.clashes).toEqual(["color.accent"]);
    expect(merged.clashParts).toEqual(["token:color.accent"]);
    // Yours and the proposal's are each side's own value of that part.
    expect(mine.tokens.set["color.accent"]?.modes?.light).toBe("#ff3366");
    expect(proposed.tokens.set["color.accent"]?.modes?.light).toBe("#1144dd");
  });

  test("keeping your own version of a clash settles it: no clash, yours stays, it leaves the rest", () => {
    const plan = planKeep(base, proposed, undefined, ["token:color.accent"]);
    expect(plan.keep.has("token:color.accent")).toBe(false);
    expect(plan.rest.size).toBe(0);
    const merged = mergeDocs(base, proposed, mine, (part) => plan.keep.has(part));
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.tokens.set["color.accent"]?.modes?.light).toBe("#ff3366");
    expect(text(merged.doc, "failed", "retry")).toBe("Try again");
  });

  test("what isn't kept stays a proposal on the new base, still able to clash", () => {
    const parts = proposalParts(base, proposed);
    const tokenOnly = edit(base, [
      { op: "tokens", set: { "color.spare": { type: "color", value: "#000000" } } },
      { op: "set", screen: "home", layers: ["headline"], fields: { text: "Agent words" } },
    ]);
    expect(parts.length).toBeGreaterThan(0);
    const plan = planKeep(base, tokenOnly, ["token:color.spare"]);
    expect([...plan.rest]).toEqual(["screen:home"]);
    const kept = mergeDocs(base, tokenOnly, mine, (part) => plan.keep.has(part)).doc;
    expect(kept.tokens.set["color.spare"]).toBeDefined();
    expect(text(kept, "home", "headline")).toBe("Hello Mira");
    // The rest, kept later against the new file, still sees Mira's headline as a clash.
    const restBase = plan.restBase;
    if (!restBase) throw new Error("no rest");
    expect(proposalParts(restBase, tokenOnly).map((part) => part.id)).toEqual(["screen:home"]);
    const later = mergeDocs(restBase, tokenOnly, kept);
    expect(later.clashParts).toEqual(["layer:home/headline.text"]);
  });

  test("takeParts lays only the chosen parts over the base", () => {
    const taken = takeParts(base, proposed, new Set(["token:color.retry"]));
    expect(taken.tokens.set["color.retry"]).toBeDefined();
    expect(taken.tokens.set["color.paper"]?.value).toBe("#ffffff");
    expect(text(taken, "failed", "why")).toBe("Failed");
  });

  test("an unrelated headline never clashes with a full Keep", () => {
    const merged = mergeDocs(base, proposed, mine);
    expect(merged.clashParts).toEqual(["token:color.accent"]);
    expect(text(merged.doc, "home", "headline")).toBe("Hello Mira");
  });
});
