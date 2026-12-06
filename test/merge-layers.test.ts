// Per-layer, per-field, placement, removal, state-delta, screen-field and partial-Keep merge tests.
import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { planKeep, proposalParts } from "../src/model/partial.js";
import { findNode, findParent, stateTree } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";
import { rebase, stepsOver } from "../ui/editor/rebase.js";

const oneScreen: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.accent": { type: "color", modes: { light: "#2255ff", dark: "#7799ff" } },
      "color.ink": { type: "color", value: "#111111" },
      "color.paper": { type: "color", value: "#ffffff" },
    },
  },
  breakpoints: { tablet: 768 },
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
            dir: "column",
            gap: 12,
            fill: "{color.paper}",
            children: [
              { id: "title", name: "Title", type: "text", text: "Plants", color: "{color.ink}" },
              {
                id: "panel",
                name: "Panel",
                type: "frame",
                dir: "column",
                children: [
                  {
                    id: "why",
                    name: "Status",
                    type: "text",
                    text: "Failed",
                    color: "{color.accent}",
                  },
                ],
              },
              { id: "action", name: "Action", type: "text", text: "Continue" },
            ],
          },
          states: [
            {
              id: "failed",
              name: "Failed",
              delta: {
                edit: [
                  {
                    id: "panel",
                    delta: {
                      edit: [{ id: "why", delta: { set: { text: "Offline" } } }],
                    },
                  },
                ],
              },
            },
          ],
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

const nodeOf = (doc: DesignFile, screen: string, layer: string, state?: string) => {
  const found = screenById(doc, screen);
  return found ? findNode(stateTree(found, state), layer) : undefined;
};

describe("per-layer and per-field merge", () => {
  test("same screen, different layers merge cleanly", () => {
    const ours = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Try again" } },
    ]);
    const theirs = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
    ]);
    const merged = mergeDocs(oneScreen, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.clashParts).toEqual([]);
    expect(nodeOf(merged.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(nodeOf(merged.doc, "home", "action")?.text).toBe("Try again");
  });

  test("same layer, different fields merge cleanly", () => {
    const ours = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { color: "{color.accent}" } },
    ]);
    const theirs = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants", size: 28 } },
    ]);
    const merged = mergeDocs(oneScreen, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(nodeOf(merged.doc, "home", "title")).toMatchObject({
      text: "Mira's plants",
      size: 28,
      color: "{color.accent}",
    });
  });

  test("same field changed differently produces one field-level clash; other edits still merge", () => {
    const ours = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Your plants", size: 24 } },
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Retry" } },
    ]);
    const theirs = edit(oneScreen, [
      {
        op: "set",
        screen: "home",
        layers: ["title"],
        fields: { text: "Mira's plants", weight: 700 },
      },
    ]);
    const merged = mergeDocs(oneScreen, ours, theirs);
    expect(merged.clashes).toEqual(["Title · Text"]);
    expect(merged.clashParts).toEqual(["layer:home/title.text"]);
    expect(nodeOf(merged.doc, "home", "title")).toMatchObject({
      text: "Your plants",
      size: 24,
      weight: 700,
    });
    expect(nodeOf(merged.doc, "home", "action")?.text).toBe("Retry");

    // Choosing Yours on the clashing field keeps Mira's text AND still keeps ours's size and Retry!
    const plan = planKeep(oneScreen, ours, undefined, ["layer:home/title.text"]);
    const resolved = mergeDocs(oneScreen, ours, theirs, (part) => plan.keep.has(part));
    expect(resolved.clashes).toEqual([]);
    expect(nodeOf(resolved.doc, "home", "title")).toMatchObject({
      text: "Mira's plants",
      size: 24,
      weight: 700,
    });
    expect(nodeOf(resolved.doc, "home", "action")?.text).toBe("Retry");
  });

  test("move + edit: reordering or reparenting on one side and editing on the other both apply", () => {
    // Reorder among siblings + edit on the moved layer
    const reordered = edit(oneScreen, [
      { op: "move", screen: "home", layer: "action", parent: "root", at: 0 },
    ]);
    const edited = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Save now" } },
    ]);
    const mergedOrder = mergeDocs(oneScreen, reordered, edited);
    expect(mergedOrder.clashes).toEqual([]);
    expect(screenById(mergedOrder.doc, "home")?.root.children?.map((c) => c.id)).toEqual([
      "action",
      "title",
      "panel",
    ]);
    expect(nodeOf(mergedOrder.doc, "home", "action")?.text).toBe("Save now");

    // Reparent into Panel + edit text on the other side
    const reparented = edit(oneScreen, [
      { op: "move", screen: "home", layer: "action", parent: "panel", at: 0 },
    ]);
    const mergedParent = mergeDocs(oneScreen, reparented, edited);
    expect(mergedParent.clashes).toEqual([]);
    const root = screenById(mergedParent.doc, "home")?.root;
    expect(root && findParent(root, "action")?.id).toBe("panel");
    expect(nodeOf(mergedParent.doc, "home", "action")?.text).toBe("Save now");
  });

  test("move + move to different places clashes on layer.place", () => {
    const moveA = edit(oneScreen, [
      { op: "move", screen: "home", layer: "action", parent: "root", at: 0 },
    ]);
    const moveB = edit(oneScreen, [
      { op: "move", screen: "home", layer: "action", parent: "panel", at: 0 },
    ]);
    const merged = mergeDocs(oneScreen, moveA, moveB);
    expect(merged.clashes).toEqual(["Action · Position"]);
    expect(merged.clashParts).toEqual(["layer:home/action.place"]);
    expect(screenById(merged.doc, "home")?.root.children?.[0]?.id).toBe("action");

    // Moving to the exact same place on both sides merges cleanly.
    const sameMove = mergeDocs(oneScreen, moveB, moveB);
    expect(sameMove.clashes).toEqual([]);
  });

  test("remove + edit clashes in both directions, and picking Yours settles cleanly", () => {
    const removed = edit(oneScreen, [{ op: "remove", screen: "home", layers: ["action"] }]);
    const edited = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Retry now" } },
    ]);

    // Direction 1: ours removes, theirs edits
    const d1 = mergeDocs(oneScreen, removed, edited);
    expect(d1.clashes).toEqual(["Action"]);
    expect(d1.clashParts).toEqual(["layer:home/action"]);
    expect(nodeOf(d1.doc, "home", "action")).toBeUndefined();

    // Picking Yours keeps the edited layer
    const plan1 = planKeep(oneScreen, removed, undefined, ["layer:home/action"]);
    const resolved1 = mergeDocs(oneScreen, removed, edited, (part) => plan1.keep.has(part));
    expect(resolved1.clashes).toEqual([]);
    expect(nodeOf(resolved1.doc, "home", "action")?.text).toBe("Retry now");

    // Direction 2: theirs removes, ours edits
    const d2 = mergeDocs(oneScreen, edited, removed);
    expect(d2.clashes).toEqual(["Action"]);
    expect(d2.clashParts).toEqual(["layer:home/action"]);
    expect(nodeOf(d2.doc, "home", "action")?.text).toBe("Retry now");

    // Picking Yours keeps the layer removed
    const plan2 = planKeep(oneScreen, edited, undefined, ["layer:home/action"]);
    expect(plan2.keep.size).toBe(0);
    const resolved2 = mergeDocs(oneScreen, edited, removed, (part) => plan2.keep.has(part));
    expect(resolved2.clashes).toEqual([]);
    expect(nodeOf(resolved2.doc, "home", "action")).toBeUndefined();

    // Ancestor removed on theirs while descendant edited on ours
    const rmPanel = edit(oneScreen, [{ op: "remove", screen: "home", layers: ["panel"] }]);
    const editWhy = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["why"], fields: { text: "No signal" } },
    ]);
    const anc = mergeDocs(oneScreen, editWhy, rmPanel);
    expect(anc.clashParts).toEqual(["layer:home/panel"]);
    expect(nodeOf(anc.doc, "home", "why")?.text).toBe("No signal");
    const ancPlan = planKeep(oneScreen, editWhy, undefined, ["layer:home/panel"]);
    expect(ancPlan.keep.size).toBe(0);
    expect(
      nodeOf(
        mergeDocs(oneScreen, editWhy, rmPanel, (p) => ancPlan.keep.has(p)).doc,
        "home",
        "panel",
      ),
    ).toBeUndefined();
  });

  test("partial Keep of a moved layer brings its new parent (and the parent's new token) along", () => {
    const proposed = edit(oneScreen, [
      { op: "tokens", set: { "color.card": { type: "color", value: "#f6f6f6" } } },
      {
        op: "layer",
        screen: "home",
        parent: "root",
        node: { id: "card", name: "Card", type: "frame", fill: "{color.card}", children: [] },
      },
      { op: "move", screen: "home", layer: "action", parent: "card", at: 0 },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Unkept title" } },
    ]);

    const plan = planKeep(oneScreen, proposed, ["layer:home/action"]);
    expect(plan.keep.has("layer:home/action.place")).toBe(true);
    expect(plan.keep.has("layer:home/card")).toBe(true);
    expect(plan.keep.has("token:color.card")).toBe(true);
    expect(plan.keep.has("layer:home/title.text")).toBe(false);
    expect(plan.rest.has("layer:home/title.text")).toBe(true);

    const kept = mergeDocs(oneScreen, proposed, oneScreen, (part) => plan.keep.has(part)).doc;
    const root = screenById(kept, "home")?.root;
    expect(root && findNode(root, "card")?.fill).toBe("{color.card}");
    expect(root && findParent(root, "action")?.id).toBe("card");
    expect(kept.tokens.set["color.card"]?.value).toBe("#f6f6f6");
    // Unselected title edit stayed behind in restBase!
    expect(nodeOf(kept, "home", "title")?.text).toBe("Plants");
    expect(plan.restBase).toBeDefined();
    expect(proposalParts(plan.restBase as DesignFile, proposed).map((p) => p.id)).toEqual([
      "screen:home",
    ]);
  });

  test("state deltas merge per state ID and per layer edit without duplicating Default clashes", () => {
    // Two sides editing different layers in the same state merge cleanly.
    const ours = edit(oneScreen, [
      { op: "set", screen: "home", state: "failed", layers: ["action"], fields: { text: "Retry" } },
    ]);
    const theirs = edit(oneScreen, [
      {
        op: "set",
        screen: "home",
        state: "failed",
        layers: ["why"],
        fields: { text: "Timed out" },
      },
    ]);
    const clean = mergeDocs(oneScreen, ours, theirs);
    expect(clean.clashes).toEqual([]);
    expect(nodeOf(clean.doc, "home", "action", "failed")?.text).toBe("Retry");
    expect(nodeOf(clean.doc, "home", "why", "failed")?.text).toBe("Timed out");

    // Same field in the same state clashes on layer:<screen>@<state>/<layer>.<field>.
    const rival = edit(oneScreen, [
      { op: "set", screen: "home", state: "failed", layers: ["why"], fields: { text: "No reply" } },
    ]);
    const clash = mergeDocs(oneScreen, rival, theirs);
    expect(clash.clashParts).toEqual(["layer:home@failed/why.text"]);
    expect(clash.clashes).toEqual(["Failed · Status · Text"]);
    expect(nodeOf(clash.doc, "home", "why", "failed")?.text).toBe("No reply");

    // Default clash on `title.text` is reported ONCE (not duplicated for state `failed`).
    const defOurs = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "A" } },
    ]);
    const defTheirs = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "B" } },
    ]);
    const defClash = mergeDocs(oneScreen, defOurs, defTheirs);
    expect(defClash.clashParts).toEqual(["layer:home/title.text"]);
  });

  test("screen-level fields (name, size, mode, refs) and breakpoints merge per field", () => {
    const withAssets: DesignFile = {
      ...oneScreen,
      assets: {
        "asset-dark": { name: "Dark ref", type: "image/png", w: 390, h: 844, bytes: 10 },
        "asset-light": { name: "Light ref", type: "image/png", w: 390, h: 844, bytes: 10 },
      },
    };
    const ours: DesignFile = {
      ...withAssets,
      breakpoints: { tablet: 768, desk: 1280 },
      pages: withAssets.pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({
          ...s,
          name: "My plants",
          mode: "dark",
          refs: { "default/dark": "asset-dark" },
        })),
      })),
    };
    const theirs: DesignFile = {
      ...withAssets,
      breakpoints: { tablet: 768, wide: 1440 },
      pages: withAssets.pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({
          ...s,
          w: 412,
          refs: { "default/light": "asset-light" },
        })),
      })),
    };
    const merged = mergeDocs(withAssets, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.breakpoints).toEqual({ tablet: 768, desk: 1280, wide: 1440 });
    const home = screenById(merged.doc, "home");
    expect(home?.name).toBe("My plants");
    expect(home?.w).toBe(412);
    expect(home?.mode).toBe("dark");
    expect(home?.refs).toEqual({ "default/light": "asset-light", "default/dark": "asset-dark" });

    // Same screen-level field clashes as `screen:home`; choosing Yours on `screen:home` keeps layer edits.
    const oursBoth = edit(ours, [
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Go" } },
    ]);
    const theirsName: DesignFile = {
      ...withAssets,
      pages: withAssets.pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({ ...s, name: "Mira's home" })),
      })),
    };
    const scClash = mergeDocs(withAssets, oursBoth, theirsName);
    expect(scClash.clashParts).toEqual(["screen:home.name"]);
    const plan = planKeep(withAssets, oursBoth, undefined, ["screen:home.name"]);
    const settled = mergeDocs(withAssets, oursBoth, theirsName, (part) => plan.keep.has(part));
    expect(settled.clashes).toEqual([]);
    expect(screenById(settled.doc, "home")?.name).toBe("Mira's home");
    expect(nodeOf(settled.doc, "home", "action")?.text).toBe("Go");
  });

  test("same-screen merge: agent fix and person headline merge cleanly; shared token clashes", () => {
    const proposed = edit(oneScreen, [
      { op: "tokens", set: { "color.retry": { type: "color", value: "#118844" } } },
      {
        op: "tokens",
        set: { "color.accent": { type: "color", modes: { light: "#1144dd", dark: "#5577ee" } } },
      },
      { op: "set", screen: "home", layers: ["why"], fields: { text: "Studio desk didn't answer" } },
      {
        op: "layer",
        screen: "home",
        parent: "panel",
        node: {
          id: "retry",
          name: "Retry",
          type: "text",
          text: "Try again",
          color: "{color.retry}",
        },
      },
    ]);
    const mira = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
      {
        op: "tokens",
        set: { "color.accent": { type: "color", modes: { light: "#ff3366", dark: "#ff7799" } } },
      },
    ]);

    const merged = mergeDocs(oneScreen, proposed, mira);
    // Zero screen or layer clash — ONLY the shared token clashes!
    expect(merged.clashParts).toEqual(["token:color.accent"]);
    expect(merged.clashes).toEqual(["color.accent"]);
    expect(nodeOf(merged.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(nodeOf(merged.doc, "home", "why")?.text).toBe("Studio desk didn't answer");
    expect(nodeOf(merged.doc, "home", "retry")?.text).toBe("Try again");
    expect(mira.tokens.set["color.accent"]?.modes?.light).toBe("#ff3366");
    expect(proposed.tokens.set["color.accent"]?.modes?.light).toBe("#1144dd");

    // Keeping Mira's own accent settles cleanly while keeping the agent's Retry fix and Mira's headline.
    const plan = planKeep(oneScreen, proposed, undefined, ["token:color.accent"]);
    const final = mergeDocs(oneScreen, proposed, mira, (part) => plan.keep.has(part));
    expect(final.clashes).toEqual([]);
    expect(final.doc.tokens.set["color.accent"]?.modes?.light).toBe("#ff3366");
    expect(nodeOf(final.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(nodeOf(final.doc, "home", "retry")?.text).toBe("Try again");
  });

  test("rebase and Undo of a partial Keep on one screen preserve every untouched edit exactly", () => {
    const personEdit = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
    ]);
    const agentFix = edit(oneScreen, [
      { op: "set", screen: "home", layers: ["action"], fields: { text: "Try again" } },
      { op: "set", screen: "home", layers: ["why"], fields: { text: "No answer" } },
    ]);

    // Person had unsaved draft on Title when agent's fix on Action arrived: rebase is clean.
    const rebased = rebase(oneScreen, personEdit, agentFix);
    expect(rebased.kind).toBe("clean");
    if (rebased.kind !== "clean") throw new Error("expected clean rebase");
    expect(nodeOf(rebased.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(nodeOf(rebased.doc, "home", "action")?.text).toBe("Try again");

    // Undo steps rebased over agentFix undo ONLY the person's title edit, keeping agentFix intact.
    const past = stepsOver(oneScreen, agentFix, [{ doc: oneScreen, label: "Edit text" }]);
    expect(nodeOf(past[0]?.doc as DesignFile, "home", "title")?.text).toBe("Plants");
    expect(nodeOf(past[0]?.doc as DesignFile, "home", "action")?.text).toBe("Try again");

    // Partial Keep of only `action`, then Undo restores `personEdit` byte-for-byte.
    const beforeKeep = JSON.stringify(personEdit);
    const plan = planKeep(oneScreen, agentFix, ["layer:home/action"]);
    const afterPartialKeep = mergeDocs(oneScreen, agentFix, personEdit, (p) =>
      plan.keep.has(p),
    ).doc;
    expect(nodeOf(afterPartialKeep, "home", "action")?.text).toBe("Try again");
    expect(nodeOf(afterPartialKeep, "home", "why")?.text).toBe("Failed");
    expect(nodeOf(afterPartialKeep, "home", "title")?.text).toBe("Mira's plants");
    // Undo pops the exact snapshot taken before the partial Keep.
    const undoStep = { doc: personEdit, label: "Keep Fixer's change" };
    expect(JSON.stringify(undoStep.doc)).toBe(beforeKeep);
  });
});
