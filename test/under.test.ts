// A sheet or menu over another screen: `under` on a screen or state names the screen drawn
// beneath it. Checked: it exists, same width, no loops; removing the screen beneath clears it.
import { describe, expect, test } from "vitest";
import { lookPlan } from "../src/look.js";
import { applyOps, screenById } from "../src/model/edit.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { underChain, underOf } from "../src/model/under.js";

const page = (id: string, words: string): Node => ({
  id: "root",
  type: "frame",
  children: [{ id: `${id}-title`, type: "text", text: words }],
});

const screen = (id: string, name: string, w = 390): Screen => ({
  id,
  name,
  w,
  h: 844,
  x: 0,
  y: 0,
  root: page(id, name),
});

const base: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  pages: [
    {
      id: "main",
      name: "Studio desk",
      screens: [
        { ...screen("settings", "Settings"), states: [{ id: "busy", name: "Busy", delta: {} }] },
        screen("sheet", "Window sheet"),
        screen("menu", "Menu"),
        screen("wide", "Wide", 1280),
      ],
    },
  ],
};

const find = (file: DesignFile) => (id: string) => screenById(file, id);

describe("under", () => {
  test("a screen draws another beneath it; a state's own wins over the screen's", () => {
    const result = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "settings" } },
      {
        op: "state",
        screen: "sheet",
        id: "busy",
        name: "Busy",
        under: { screen: "settings", state: "busy" },
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sheet = screenById(result.file, "sheet") as Screen;
    expect(underOf(sheet)).toEqual({ screen: "settings" });
    expect(underOf(sheet, "busy")).toEqual({ screen: "settings", state: "busy" });
    expect(underChain(find(result.file), sheet, "busy").map((step) => step.screen.id)).toEqual([
      "settings",
    ]);
  });

  test("null takes it away", () => {
    const set = applyOps(base, [{ op: "screen", id: "sheet", under: { screen: "settings" } }]);
    if (!set.ok) throw new Error("set");
    const cleared = applyOps(set.file, [{ op: "screen", id: "sheet", under: null }]);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(screenById(cleared.file, "sheet")?.under).toBeUndefined();
  });

  test("a screen of another width is refused, in words", () => {
    const result = applyOps(base, [{ op: "screen", id: "sheet", under: { screen: "wide" } }]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems[0]?.message).toContain("same width");
  });

  test("a missing screen or state is refused", () => {
    const screenGone = applyOps(base, [{ op: "screen", id: "sheet", under: { screen: "gone" } }]);
    expect(screenGone.ok).toBe(false);
    const stateGone = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "settings", state: "gone" } },
    ]);
    expect(stateGone.ok).toBe(false);
    if (stateGone.ok) return;
    expect(stateGone.problems[0]?.message).toContain("isn't a state of Settings");
  });

  test("a loop is refused, however long", () => {
    const result = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "menu" } },
      { op: "screen", id: "menu", under: { screen: "settings" } },
      { op: "screen", id: "settings", under: { screen: "sheet" } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems[0]?.message).toContain("beneath itself");
  });

  test("a state may draw over its own screen's Default", () => {
    const result = applyOps(base, [
      {
        op: "state",
        screen: "settings",
        id: "menu-open",
        name: "Menu open",
        under: { screen: "settings" },
      },
    ]);
    expect(result.ok).toBe(true);
  });

  test("removing the screen beneath clears every under that named it", () => {
    const set = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "settings", state: "busy" } },
      { op: "screen", id: "menu", under: { screen: "settings" } },
    ]);
    if (!set.ok) throw new Error("set");
    const gone = applyOps(set.file, [{ op: "remove_state", screen: "settings", id: "busy" }]);
    expect(gone.ok).toBe(true);
    if (!gone.ok) return;
    expect(screenById(gone.file, "sheet")?.under).toBeUndefined();
    expect(screenById(gone.file, "menu")?.under).toEqual({ screen: "settings" });
    expect(gone.notes.join(" ")).toContain("Window sheet no longer drawn over Busy");
    const removed = applyOps(gone.file, [{ op: "remove_screen", id: "settings" }]);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(screenById(removed.file, "menu")?.under).toBeUndefined();
  });

  test("look's file holds the screens drawn beneath, so the picture shows them", () => {
    const set = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "menu" } },
      { op: "screen", id: "menu", under: { screen: "settings" } },
    ]);
    if (!set.ok) throw new Error("set");
    const plan = lookPlan(set.file, { screen: "sheet" });
    if (plan.gone !== undefined) throw new Error("gone");
    expect(plan.file.pages[0]?.screens.map((item) => item.id)).toEqual([
      "sheet",
      "menu",
      "settings",
    ]);
  });

  test("a copy keeps what it is drawn over", () => {
    const set = applyOps(base, [
      { op: "screen", id: "sheet", under: { screen: "settings" } },
      { op: "screen", id: "sheet-2", from: "sheet" },
    ]);
    expect(set.ok).toBe(true);
    if (!set.ok) return;
    expect(screenById(set.file, "sheet-2")?.under).toEqual({ screen: "settings" });
  });
});
