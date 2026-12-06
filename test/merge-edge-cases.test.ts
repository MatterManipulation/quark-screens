// Regression tests for per-layer and per-field three-way merge edge cases.
import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import { clashSummaryLines } from "../src/model/merge-parts.js";
import { planKeep } from "../src/model/partial.js";
import { findNode, findParent, stateTree } from "../src/model/states.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { clashHeading, partSide } from "../ui/editor/keep/values.js";

const base: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", value: "#111111" },
      "color.sunk": { type: "color", value: "#eeeeee" },
    },
  },
  breakpoints: { tablet: 768 },
  components: {
    btnA: {
      name: "Button A",
      root: { id: "croot", type: "frame", children: [{ id: "lbl", type: "text", text: "A" }] },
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
            dir: "column",
            children: [
              { id: "title", name: "Title", type: "text", text: "Hello Mira" },
              {
                id: "panel",
                name: "Panel",
                type: "frame",
                dir: "column",
                children: [{ id: "why", name: "Status", type: "text", text: "Offline" }],
              },
              { id: "action", name: "Action", type: "text", text: "Continue" },
              { id: "cta", name: "CTA", type: "instance", of: "btnA" },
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
                    delta: { edit: [{ id: "why", delta: { set: { text: "Failed" } } }] },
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

describe("per-layer merge edge cases", () => {
  test("1. move-out + delete parent preserves the rescued layer when other side edits another layer", () => {
    const ours = edit(base, [
      { op: "move", screen: "home", layer: "why", parent: "root", at: 1 },
      { op: "remove", screen: "home", layers: ["panel"] },
    ]);
    const theirs = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(nodeOf(merged.doc, "home", "panel")).toBeUndefined();
    expect(nodeOf(merged.doc, "home", "why")?.text).toBe("Offline");
    const mergedRoot = screenById(merged.doc, "home")?.root;
    expect(mergedRoot && findParent(mergedRoot, "why")?.id).toBe("root");
    expect(nodeOf(merged.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(checkFile(merged.doc).ok).toBe(true);
  });

  test("2. opposite sibling moves on Title, Panel, Action emit a position clash instead of garbled order", () => {
    const ours = edit(base, [
      { op: "move", screen: "home", layer: "panel", parent: "root", at: 0 },
    ]);
    const theirs = edit(base, [
      { op: "move", screen: "home", layer: "panel", parent: "root", at: 3 },
    ]);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashParts).toEqual(["layer:home/panel.place"]);
    expect(merged.clashes).toEqual(["Panel · Position"]);
    // Ours wins cleanly (Panel first), never garbled Action, Panel, Title.
    expect(screenById(merged.doc, "home")?.root.children?.map((c) => c.id)).toEqual([
      "panel",
      "title",
      "action",
      "cta",
    ]);

    // Picking Yours resolves cleanly to theirs's order (Panel last).
    const plan = planKeep(base, ours, undefined, ["layer:home/panel.place"]);
    const resolved = mergeDocs(base, ours, theirs, (p) => plan.keep.has(p));
    expect(resolved.clashes).toEqual([]);
    expect(screenById(resolved.doc, "home")?.root.children?.map((c) => c.id)).toEqual([
      "title",
      "action",
      "cta",
      "panel",
    ]);
  });

  test("3. Default delete vs state override clashes in both directions instead of silently dropping state edit", () => {
    const delInDefault = edit(base, [{ op: "remove", screen: "home", layers: ["why"] }]);
    const editInFailed = edit(base, [
      {
        op: "set",
        screen: "home",
        state: "failed",
        layers: ["why"],
        fields: { text: "Timed out" },
      },
    ]);

    // Direction A: ours deletes in Default, theirs edits in Failed.
    const a = mergeDocs(base, delInDefault, editInFailed);
    expect(a.clashParts).toEqual(["layer:home/why"]);
    const aPlan = planKeep(base, delInDefault, undefined, ["layer:home/why"]);
    const aYours = mergeDocs(base, delInDefault, editInFailed, (p) => aPlan.keep.has(p));
    expect(aYours.clashes).toEqual([]);
    expect(nodeOf(aYours.doc, "home", "why", "failed")?.text).toBe("Timed out");

    // Direction B: theirs deletes in Default, ours edits in Failed.
    const b = mergeDocs(base, editInFailed, delInDefault);
    expect(b.clashParts).toEqual(["layer:home/why"]);
    expect(nodeOf(b.doc, "home", "why", "failed")?.text).toBe("Timed out");
    const bPlan = planKeep(base, editInFailed, undefined, ["layer:home/why"]);
    expect(bPlan.keep.size).toBe(0);
    const bYours = mergeDocs(base, editInFailed, delInDefault, (p) => bPlan.keep.has(p));
    expect(bYours.clashes).toEqual([]);
    expect(nodeOf(bYours.doc, "home", "why")).toBeUndefined();
  });

  test("4. screen and state existence clashes govern their descendants accurately", () => {
    // 4a. Person deletes screen; agent edits a layer; person picks Yours -> screen stays deleted.
    const twoScreens = edit(base, [
      {
        op: "screen",
        id: "help",
        name: "Help",
        root: { id: "root", type: "frame", children: [{ id: "h", type: "text", text: "Hi" }] },
      },
    ]);
    const personDelScreen = edit(twoScreens, [{ op: "remove_screen", id: "help" }]);
    const agentEditScreen = edit(twoScreens, [
      { op: "set", screen: "help", layers: ["h"], fields: { text: "Updated" } },
    ]);
    const scClash = mergeDocs(twoScreens, agentEditScreen, personDelScreen);
    expect(scClash.clashParts).toEqual(["screen:help"]);
    const scPlan = planKeep(twoScreens, agentEditScreen, undefined, ["screen:help"]);
    expect(scPlan.keep.size).toBe(0);
    const scYours = mergeDocs(twoScreens, agentEditScreen, personDelScreen, (p) =>
      scPlan.keep.has(p),
    );
    expect(scYours.clashes).toEqual([]);
    expect(screenById(scYours.doc, "help")).toBeUndefined();

    // 4b. Person deletes state `failed` AND edits title; agent edits `failed` AND title;
    // person picks The agent's on `state:home/failed` and Yours on `layer:home/title.text`.
    const personDelState = edit(base, [
      { op: "remove_state", screen: "home", id: "failed" },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's plants" } },
    ]);
    const agentEditBoth = edit(base, [
      {
        op: "set",
        screen: "home",
        state: "failed",
        layers: ["why"],
        fields: { text: "Agent failed" },
      },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Your plants" } },
    ]);
    const stClash = mergeDocs(base, agentEditBoth, personDelState);
    expect(stClash.clashParts).toEqual(["layer:home/title.text", "state:home/failed"]);
    const stPlan = planKeep(base, agentEditBoth, undefined, ["layer:home/title.text"]);
    const stResolved = mergeDocs(base, agentEditBoth, personDelState, (p) => stPlan.keep.has(p));
    expect(nodeOf(stResolved.doc, "home", "title")?.text).toBe("Mira's plants");
    expect(screenById(stResolved.doc, "home")?.states?.some((s) => s.id === "failed")).toBe(true);
    expect(nodeOf(stResolved.doc, "home", "why", "failed")?.text).toBe("Agent failed");
  });

  test("5. state metadata has its own part ID so keeping a state rename cannot re-enable a rejected layer edit", () => {
    const agent: DesignFile = {
      ...edit(base, [
        {
          op: "set",
          screen: "home",
          state: "failed",
          layers: ["why"],
          fields: { text: "Agent err" },
        },
      ]),
      pages: edit(base, [
        {
          op: "set",
          screen: "home",
          state: "failed",
          layers: ["why"],
          fields: { text: "Agent err" },
        },
      ]).pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({
          ...s,
          states: s.states?.map((st) =>
            st.id === "failed" ? { ...st, name: "Disconnected" } : st,
          ),
        })),
      })),
    };
    const person = edit(base, [
      {
        op: "set",
        screen: "home",
        state: "failed",
        layers: ["why"],
        fields: { text: "Person err" },
      },
    ]);

    const clash = mergeDocs(base, agent, person);
    expect(clash.clashParts).toEqual(["layer:home@failed/why.text"]);
    const plan = planKeep(base, agent, undefined, ["layer:home@failed/why.text"]);
    expect(plan.keep.has("state:home/failed.name")).toBe(true);
    expect(plan.keep.has("state:home/failed")).toBe(false);
    const resolved = mergeDocs(base, agent, person, (p) => plan.keep.has(p));
    expect(resolved.clashes).toEqual([]);
    expect(screenById(resolved.doc, "home")?.states?.[0]?.name).toBe("Disconnected");
    expect(nodeOf(resolved.doc, "home", "why", "failed")?.text).toBe("Person err");
  });

  test("6. screen fields and breakpoints clash per field so picking Yours on one keeps the agent's other change", () => {
    const agent: DesignFile = {
      ...base,
      breakpoints: { tablet: 800, desk: 1280 },
      pages: base.pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({ ...s, name: "Agent home", w: 430 })),
      })),
    };
    const person: DesignFile = {
      ...base,
      breakpoints: { tablet: 740 },
      pages: base.pages.map((p) => ({
        ...p,
        screens: p.screens.map((s) => ({ ...s, name: "Mira home" })),
      })),
    };
    const clash = mergeDocs(base, agent, person);
    expect(clash.clashParts).toEqual(["screen:home.name", "breakpoints.tablet"]);
    expect(clash.clashes).toEqual(["Mira home · Name", "Widths · tablet"]);

    const plan = planKeep(base, agent, undefined, ["screen:home.name", "breakpoints.tablet"]);
    const resolved = mergeDocs(base, agent, person, (p) => plan.keep.has(p));
    expect(resolved.clashes).toEqual([]);
    expect(screenById(resolved.doc, "home")?.name).toBe("Mira home");
    expect(screenById(resolved.doc, "home")?.w).toBe(430);
    expect(resolved.doc.breakpoints).toEqual({ tablet: 740, desk: 1280 });
    expect(clashHeading("screen:home.name", person, agent, [])).toBe("Mira home · Name");
    expect(partSide(person, "breakpoints.tablet", "light", agent)).toEqual({
      kind: "words",
      words: "740 px",
    });
  });

  test("7. expanding a screen brings the new component when an instance's `.of` is retargeted", () => {
    const agent = edit(base, [
      {
        op: "component",
        id: "btnB",
        name: "Button B",
        root: { id: "croot", type: "frame", children: [{ id: "lbl", type: "text", text: "B" }] },
      },
      { op: "set", screen: "home", layers: ["cta"], fields: { of: "btnB" } },
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Agent title" } },
    ]);
    const person = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira title" } },
    ]);
    // Selecting screen:home + choosing Yours on Title · Text must STILL bring component:btnB!
    const plan = planKeep(base, agent, ["screen:home"], ["layer:home/title.text"]);
    expect(plan.keep.has("layer:home/cta.of")).toBe(true);
    expect(plan.keep.has("component:btnB")).toBe(true);
    const resolved = mergeDocs(base, agent, person, (p) => plan.keep.has(p));
    expect(resolved.clashes).toEqual([]);
    expect(resolved.doc.components?.btnB).toBeDefined();
    expect(nodeOf(resolved.doc, "home", "cta")?.of).toBe("btnB");
    expect(nodeOf(resolved.doc, "home", "title")?.text).toBe("Mira title");
    expect(checkFile(resolved.doc).ok).toBe(true);
  });

  test("8. breakpoint delete vs responsive `at` override surfaces a clash and validates cleanly on either side", () => {
    const delBp = edit(base, [{ op: "breakpoints", set: { tablet: null } }]);
    const addAt = edit(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { at: { tablet: { size: 28 } } } },
    ]);

    // Direction A: ours deletes tablet, theirs adds at.tablet.
    const a = mergeDocs(base, delBp, addAt);
    expect(a.clashParts).toEqual(["breakpoints.tablet"]);
    expect(checkFile(a.doc).ok).toBe(true); // Agent's choice strips orphaned at.tablet cleanly.
    const aPlan = planKeep(base, delBp, undefined, ["breakpoints.tablet"]);
    const aYours = mergeDocs(base, delBp, addAt, (p) => aPlan.keep.has(p));
    expect(aYours.clashes).toEqual([]);
    expect(aYours.doc.breakpoints?.tablet).toBe(768);
    expect(nodeOf(aYours.doc, "home", "title")?.at).toEqual({ tablet: { size: 28 } });
    expect(checkFile(aYours.doc).ok).toBe(true);

    // Direction B: theirs deletes tablet, ours adds at.tablet.
    const b = mergeDocs(base, addAt, delBp);
    expect(b.clashParts).toEqual(["breakpoints.tablet"]);
    expect(b.doc.breakpoints?.tablet).toBe(768); // Agent's choice resurrects tablet cleanly.
    expect(checkFile(b.doc).ok).toBe(true);
    const bPlan = planKeep(base, addAt, undefined, ["breakpoints.tablet"]);
    const bYours = mergeDocs(base, addAt, delBp, (p) => bPlan.keep.has(p));
    expect(bYours.clashes).toEqual([]);
    expect(bYours.doc.breakpoints).toBeUndefined();
    expect(nodeOf(bYours.doc, "home", "title")?.at).toBeUndefined();
    expect(checkFile(bYours.doc).ok).toBe(true);
  });

  test("9. styled text runs with identical words show visibly distinct formatting in dialog and agent text", () => {
    const yours = edit(base, [
      {
        op: "set",
        screen: "home",
        layers: ["title"],
        fields: { runs: ["Hello ", { text: "Mira", weight: 700 }] },
      },
    ]);
    const agent = edit(base, [
      {
        op: "set",
        screen: "home",
        layers: ["title"],
        fields: { runs: ["Hello ", { text: "Mira", italic: true, chip: "{color.sunk}" }] },
      },
    ]);
    const merged = mergeDocs(base, agent, yours);
    expect(merged.clashParts).toEqual(["layer:home/title.runs"]);

    const yoursSide = partSide(yours, "layer:home/title.runs", "light", agent);
    const agentSide = partSide(agent, "layer:home/title.runs", "light", yours);
    expect(yoursSide).toEqual({ kind: "words", words: "Hello **Mira**" });
    expect(agentSide).toEqual({ kind: "words", words: "Hello *`Mira`* (chip color.sunk)" });
    expect(yoursSide).not.toEqual(agentSide);

    const lines = clashSummaryLines(merged.clashParts, yours, agent);
    expect(lines).toEqual([
      "Title · Styled words: person 'Hello **Mira**', yours 'Hello *`Mira`* (chip color.sunk)'",
    ]);
  });
});
