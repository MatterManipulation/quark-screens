import { describe, expect, test } from "vitest";
import { answerPlan, cardsOf } from "../src/model/cards.js";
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

// A single change as cards: Home gains a new Chip, Pairing failed changes only in its Busy
// state, a new Help screen comes with a link to it, a component no screen uses, and a spare
// token no card needs.
const deckBase = edit(base, [{ op: "state", screen: "failed", id: "busy", name: "Busy" }]);
const deck = edit(deckBase, [
  {
    op: "component",
    id: "chip",
    name: "Chip",
    root: { id: "root", type: "frame", children: [{ id: "label", type: "text", text: "New" }] },
  },
  {
    op: "layer",
    screen: "home",
    parent: "root",
    node: { id: "tag", type: "instance", of: "chip" },
  },
  { op: "component", id: "badge", name: "Badge", root: { id: "root", type: "frame" } },
  { op: "tokens", set: { "color.paper": { type: "color", value: "#fafafa" } } },
  { op: "tokens", set: { "color.spare": { type: "color", value: "#123456" } } },
  { op: "set", screen: "failed", state: "busy", layers: ["why"], fields: { text: "Still trying" } },
  { op: "screen", id: "help", name: "Help", root: { id: "root", type: "frame", children: [] } },
  { op: "link", from: { screen: "home", layer: "headline" }, to: { screen: "help" } },
]);

describe("a single change as cards", () => {
  const parts = proposalParts(deckBase, deck);
  const story = [
    { screen: "home", title: "A chip on Home", look: "The chip under the headline." },
  ] as const;
  const cards = cardsOf(deckBase, deck, story, "Warmer home", parts);
  const card = (id: string) => cards.find((item) => item.id === id);

  const link = parts.find((part) => part.kind === "link");

  test("screens, then components no screen needs, then the rest as one card", () => {
    expect(cards.map((item) => item.id)).toEqual([
      "screen:home",
      "screen:failed",
      "screen:help",
      "component:badge",
      "rest",
    ]);
    // The new Chip comes with Home, and the paper Pairing failed is drawn on with it.
    expect(card("screen:home")?.brings).toEqual(["Chip"]);
    expect(card("screen:failed")?.brings).toEqual(["color.paper"]);
    // The link to the new Help screen goes with Help, never with the rest.
    expect(card("screen:help")?.brings).toEqual([link?.name]);
    expect(card("rest")?.parts).toEqual(["token:color.spare"]);
    // One part left over is still named in words; its own name is the row the card draws.
    expect(card("rest")?.title).toBe("One more change");
  });

  test("a rest card of several parts says how many", () => {
    const two = edit(base, [
      {
        op: "tokens",
        set: {
          "color.one": { type: "color", value: "#111111" },
          "color.two": { type: "color", value: "#222222" },
        },
      },
    ]);
    const rest = cardsOf(base, two, [], "Two colours").find((item) => item.kind === "rest");
    expect(rest?.title).toBe("Everything else (2)");
    expect([...(rest?.parts ?? [])].sort()).toEqual(["token:color.one", "token:color.two"]);
  });

  test("the agent's words where it gave them, the part's name and the note where it didn't", () => {
    expect(card("screen:home")).toMatchObject({
      title: "A chip on Home",
      look: "The chip under the headline.",
    });
    expect(card("screen:help")).toMatchObject({ title: "New: Help", look: "Warmer home" });
  });

  test("the picture shows the first state the change shows in", () => {
    expect(card("screen:failed")?.state).toBe("busy");
    expect(card("screen:home")).not.toHaveProperty("state");
  });

  test("a dropped card leaves, but what a kept or almost card needs stays", () => {
    const almost = answerPlan(
      parts,
      cards,
      new Map([
        ["screen:home", "keep"],
        ["screen:help", "drop"],
        ["component:badge", "drop"],
        ["rest", "almost"],
      ] as const),
    );
    expect([...almost.keep].sort()).toEqual(["component:chip", "screen:home"]);
    expect(almost.blocked).toEqual([]);
    expect(almost.stranded).toEqual([]);
    // Pairing failed was not answered, so it waits with the paper it is drawn on.
    expect([...almost.wait].sort()).toEqual(
      ["screen:failed", "token:color.paper", "token:color.spare"].sort(),
    );
  });

  test("a part that needs a card follows that card: dropped with it, kept only with it", () => {
    if (!link) throw new Error("no link part");
    // Not this to Help and Keep to the rest: Help and the link to it both leave.
    const dropped = answerPlan(
      parts,
      cards,
      new Map([
        ["rest", "keep"],
        ["screen:help", "drop"],
      ] as const),
    );
    expect([...dropped.keep]).toEqual(["token:color.spare"]);
    expect(dropped.wait.has("screen:help")).toBe(false);
    expect(dropped.wait.has(link.id)).toBe(false);
    // Keep to Help: the link comes into the file with it.
    const kept = answerPlan(parts, cards, new Map([["screen:help", "keep"]] as const));
    expect(kept.keep.has(link.id)).toBe(true);
    // Almost to Help: the link waits with it.
    const back = answerPlan(parts, cards, new Map([["screen:help", "almost"]] as const));
    expect(back.wait.has(link.id)).toBe(true);
    expect(back.keep.has(link.id)).toBe(false);
  });

  test("a kept card that can't stand without a card the person didn't keep is blocked", () => {
    const sheetBase = edit(base, []);
    const sheet = edit(sheetBase, [
      { op: "screen", id: "menu", name: "Menu", root: { id: "root", type: "frame" } },
      { op: "screen", id: "failed", under: { screen: "menu" } },
    ]);
    const sheetParts = proposalParts(sheetBase, sheet);
    const sheetCards = cardsOf(sheetBase, sheet, [], "A sheet", sheetParts);
    const plan = answerPlan(
      sheetParts,
      sheetCards,
      new Map([
        ["screen:failed", "keep"],
        ["screen:menu", "drop"],
      ] as const),
    );
    expect(plan.blocked.map((item) => [item.card.id, item.needs.id])).toEqual([
      ["screen:failed", "screen:menu"],
    ]);
    // Not this to the menu while its overlay is sent back: the overlay would wait on nothing.
    const back = answerPlan(
      sheetParts,
      sheetCards,
      new Map([
        ["screen:failed", "almost"],
        ["screen:menu", "drop"],
      ] as const),
    );
    expect(back.stranded.map((item) => [item.card.id, item.needs.id])).toEqual([
      ["screen:failed", "screen:menu"],
    ]);
    // Unanswered waits too, so the same holds; dropping both is fine.
    const silent = answerPlan(sheetParts, sheetCards, new Map([["screen:menu", "drop"]] as const));
    expect(silent.stranded).toHaveLength(1);
    const both = answerPlan(
      sheetParts,
      sheetCards,
      new Map([
        ["screen:failed", "drop"],
        ["screen:menu", "drop"],
      ] as const),
    );
    expect(both.stranded).toEqual([]);
    expect(both.blocked).toEqual([]);
  });
});

describe("widths and modes a change adds", () => {
  test("a layer's new width override needs the new width", () => {
    const wide = edit(base, [
      { op: "breakpoints", set: { desk: 1280 } },
      { op: "set", screen: "home", layers: ["headline"], at: "desk", fields: { maxW: 600 } },
    ]);
    const parts = proposalParts(base, wide);
    expect(parts.find((part) => part.id === "screen:home")?.needs).toContain("breakpoints");
    const cards = cardsOf(base, wide, [], "Wider", parts);
    expect(cards.map((item) => item.id)).toEqual(["screen:home"]);
    // Keep Home and the width comes with it, so the override isn't lost.
    const plan = answerPlan(parts, cards, new Map([["screen:home", "keep"]] as const));
    expect(plan.keep.has("breakpoints")).toBe(true);
  });

  test("a screen shown in a new mode needs the new mode", () => {
    const dim = edit(base, [
      {
        op: "tokens",
        modes: ["light", "dark", "dim"],
        set: {
          "color.accent": {
            type: "color",
            modes: { light: "#2255ff", dark: "#7799ff", dim: "#5566aa" },
          },
        },
      },
      { op: "screen", id: "home", mode: "dim" },
    ]);
    const parts = proposalParts(base, dim);
    expect(parts.find((part) => part.id === "screen:home")?.needs).toContain("modes");
    const cards = cardsOf(base, dim, [], "Dim", parts);
    // Almost Home: the mode waits with it rather than being dropped on its own.
    const plan = answerPlan(parts, cards, new Map([["screen:home", "almost"]] as const));
    expect(plan.wait.has("modes")).toBe(true);
  });
});

describe("cards of what a change takes away", () => {
  test("removing an empty page is a part, so it shows on the rest card", () => {
    const paged = edit(base, [{ op: "page", id: "spare", name: "Spare" }]);
    const gone = edit(paged, [{ op: "remove_page", id: "spare" }]);
    const parts = proposalParts(paged, gone);
    expect(parts.map((part) => [part.id, part.change])).toEqual([["page:spare", "removed"]]);
    expect(cardsOf(paged, gone, [], "Tidy", parts).map((card) => card.id)).toEqual(["rest"]);
  });

  test("a layer hidden only in Busy opens the card on Busy", () => {
    const busy = edit(base, [{ op: "state", screen: "failed", id: "busy", name: "Busy" }]);
    const hidden = edit(busy, [
      { op: "set", screen: "failed", state: "busy", layers: ["why"], fields: { hidden: true } },
    ]);
    const cards = cardsOf(busy, hidden, [], "Quieter");
    expect(cards.find((item) => item.id === "screen:failed")?.state).toBe("busy");
  });
});
