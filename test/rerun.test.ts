// A batch run again (an agent's generator) says what it kept and what it dropped.
import { describe, expect, test } from "vitest";
import { lookPlan } from "../src/look.js";
import { applyOps, type EditResult } from "../src/model/edit.js";
import type { DesignFile } from "../src/model/types.js";

const base = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  assets: { pic: { name: "menu.png", type: "image/png", w: 390, h: 844, bytes: 10 } },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "menu",
          name: "Menu",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "title", type: "text", text: "Hi" }],
          },
          states: [{ id: "open", name: "Open", delta: {} }],
          refs: { "open/light": "pic", default: "pic" },
        },
      ],
    },
  ],
} as unknown as DesignFile;

function ok(result: EditResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
}

describe("rerunning a batch", () => {
  test("state on an existing id says it keeps its changes", () => {
    const changed = ok(
      applyOps(base, [
        { op: "set", screen: "menu", state: "open", layers: ["title"], fields: { text: "Open" } },
      ]),
    ).file;
    const again = ok(applyOps(changed, [{ op: "state", screen: "menu", id: "open" }]));
    expect(again.notes.join(" ")).toMatch(/keeps its 1 change; remove_state first/);
  });

  test("remove_state says which pictures it unpinned", () => {
    const result = ok(applyOps(base, [{ op: "remove_state", screen: "menu", id: "open" }]));
    expect(result.notes.join(" ")).toContain("Unpinned 1 reference picture of Open");
    expect(result.file.pages[0]?.screens[0]?.refs).toEqual({ default: "pic" });
  });

  test("what was declared about a state's reference goes with the state", () => {
    const noted = ok(
      applyOps(base, [
        {
          op: "screen",
          id: "menu",
          refNotes: { "open/light": { specks: true }, default: { changing: ["title"] } },
        },
      ]),
    ).file;
    const result = ok(applyOps(noted, [{ op: "remove_state", screen: "menu", id: "open" }]));
    expect(result.file.pages[0]?.screens[0]?.refNotes).toEqual({
      default: { changing: ["title"] },
    });
  });

  test("a layer only a state adds may be declared changing in that state's notes", () => {
    const loading = ok(
      applyOps(base, [
        {
          op: "layer",
          screen: "menu",
          state: "open",
          node: { id: "spinner", type: "frame", w: 16, h: 16 },
        },
      ]),
    ).file;
    const noted = (refNotes: unknown) =>
      applyOps(loading, [{ op: "screen", id: "menu", refNotes } as never]);
    expect(noted({ "open/light": { changing: ["spinner"] } }).ok).toBe(true);
    expect(noted({ default: { changing: ["spinner"] } }).ok).toBe(false);
    // A component's inner layer is named through its instance.
    expect(noted({ default: { changing: ["title/label"] } }).ok).toBe(true);
  });

  test("a pin replaced drops what was declared about the old picture", () => {
    const twoPictures = {
      ...base,
      assets: { ...base.assets, pic2: { ...base.assets?.pic, name: "menu-2.png" } },
    } as DesignFile;
    const noted = ok(
      applyOps(twoPictures, [
        {
          op: "screen",
          id: "menu",
          refNotes: { default: { scale: 2 }, "open/light": { specks: true } },
        },
      ]),
    ).file;
    const result = ok(applyOps(noted, [{ op: "screen", id: "menu", refs: { default: "pic2" } }]));
    expect(result.file.pages[0]?.screens[0]?.refNotes).toEqual({ "open/light": { specks: true } });
    expect(result.notes.join(" ")).toContain(
      "Cleared what was declared about the replaced default",
    );
    // Declared anew in the same op, it is kept.
    const anew = ok(
      applyOps(noted, [
        {
          op: "screen",
          id: "menu",
          refs: { default: "pic2" },
          refNotes: { default: { scale: 3 } },
        },
      ]),
    );
    expect(anew.file.pages[0]?.screens[0]?.refNotes?.default).toEqual({ scale: 3 });
  });

  test("look reads a picture's notes by the key it is pinned by", () => {
    const pinned = ok(
      applyOps(
        {
          ...base,
          assets: { ...base.assets, pic2: { ...base.assets?.pic, name: "menu-2.png" } },
        } as DesignFile,
        [
          {
            op: "screen",
            id: "menu",
            refs: { default: "pic", "default/dark": "pic2" },
            refNotes: { default: { scale: 2 } },
          },
          { op: "tokens", modes: ["light", "dark"] },
        ],
      ),
    ).file;
    const plan = lookPlan(pinned, { screen: "menu", mode: "all", against: true });
    const cases = "cases" in plan ? plan.cases : [];
    expect(cases.find((item) => item.mode === "light")?.declared).toEqual({ scale: 2 });
    // The dark picture is its own pin at 1×: the shared default's scale isn't its.
    expect(cases.find((item) => item.mode === "dark")?.ref).toBe("pic2");
    expect(cases.find((item) => item.mode === "dark")?.declared).toBeUndefined();
  });

  test("declared notes name real layers, areas and scales", () => {
    const tried = (refNotes: unknown) =>
      applyOps(base, [{ op: "screen", id: "menu", refNotes } as never]);
    expect(tried({ default: { changing: ["clock"] } }).ok).toBe(false);
    expect(tried({ default: { ignore: [[0, 0, 0, 10]] } }).ok).toBe(false);
    expect(tried({ default: { scale: 20 } }).ok).toBe(false);
    expect(tried({ "closed/light": { specks: true } }).ok).toBe(false);
    expect(tried({ default: { ignore: [[0, 0, 40, 10]], scale: 2 } }).ok).toBe(true);
  });

  test("a note is about a pinned picture: none pinned by its key, it is refused", () => {
    const tried = (refNotes: unknown) =>
      applyOps(base, [{ op: "screen", id: "menu", refNotes } as never]);
    // Open is a state, but its picture is pinned as open/light, not open.
    const refused = tried({ open: { specks: true } });
    expect(refused.ok).toBe(false);
    expect(JSON.stringify(refused.ok ? [] : refused.problems)).toContain("no picture is pinned");
    // The screen's own ref is Default's pin.
    const legacy = {
      ...base,
      pages: [
        {
          ...base.pages[0],
          screens: [{ ...base.pages[0]?.screens[0], refs: undefined, ref: "pic" }],
        },
      ],
    } as unknown as DesignFile;
    expect(
      applyOps(legacy, [{ op: "screen", id: "menu", refNotes: { default: { scale: 2 } } }]).ok,
    ).toBe(true);
  });

  test("a first pin replaces nothing: what was declared stays", () => {
    const noted = ok(
      applyOps(base, [{ op: "screen", id: "menu", refNotes: { default: { scale: 2 } } }]),
    ).file;
    const result = ok(
      applyOps(noted, [
        {
          op: "screen",
          id: "menu",
          refs: { "default/light": "pic" },
          refNotes: { "default/light": { specks: true } },
        },
      ]),
    );
    expect(result.file.pages[0]?.screens[0]?.refNotes).toEqual({
      default: { scale: 2 },
      "default/light": { specks: true },
    });
    expect(result.notes.join(" ")).not.toContain("Cleared");
  });

  test("unlink of a link already gone is a note, not a refused batch", () => {
    const result = ok(applyOps(base, [{ op: "unlink", from: { screen: "menu", layer: "title" } }]));
    expect(result.notes.join(" ")).toContain("nothing removed");
    expect(result.file).toBe(base);
  });

  test("an event put inside from gets the right shape back", () => {
    const result = applyOps(base, [
      // biome-ignore lint/suspicious/noExplicitAny: the wrong shape an agent sends
      { op: "link", from: { screen: "menu", on: "event", event: "Done" } as any, to: null },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(JSON.stringify(result.problems)).toContain("sit beside from, not in it");
  });
});
