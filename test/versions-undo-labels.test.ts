// Window Versions and Undo labels: Versions' words, Undo of a Keep and a restore by name,
// the bar naming a shared token, token values with their mode, and the open file's place.
import { describe, expect, test } from "vitest";
import type { DesignFile, Node } from "../src/model/types.js";
import type { FileSummary, OpenFile, OptionWire } from "../src/service.js";
import { actWords, keepLabel, lowerFirst } from "../ui/editor/ActNote.js";
import { fileOrder } from "../ui/editor/file-order.js";
import { changedIn } from "../ui/editor/keep/bar-words.js";
import { sharedTokens } from "../ui/editor/keep/shared-tokens.js";
import { partSide } from "../ui/editor/keep/values.js";
import { incomingStep } from "../ui/editor/useDesign.js";
import { versionLines, versionMeta } from "../ui/editor/versions/words.js";

const at = Date.UTC(2026, 11, 5, 20);

describe("a Version's words in the window", () => {
  test("a kept Version names whose change and that you kept it", () => {
    const kept = {
      rev: 7,
      at,
      kind: "keep" as const,
      by: { name: "Fixer agent" },
      note: "Retry goes home",
    };
    expect(versionLines(kept)).toEqual({
      title: "Kept, Fixer agent's change",
      note: "Retry goes home",
    });
    expect(versionMeta(kept, "3 min ago")).toBe("Version 7 · Kept by you · 3 min ago");
  });
  test("saved, restored and started Versions say who and when", () => {
    expect(
      versionMeta({ rev: 4, at, kind: "agent", by: { name: "Mira" }, note: "Bolder title" }, "now"),
    ).toBe("Version 4 · Saved by Mira · now");
    expect(
      versionMeta(
        { rev: 9, at, kind: "restore", by: { name: "You" }, note: "Restored Version 4" },
        "now",
      ),
    ).toBe("Version 9 · Restored by you · now");
    expect(versionMeta({ rev: 1, at, kind: "create", by: null, note: "" }, "yesterday")).toBe(
      "Version 1 · Started · yesterday",
    );
    expect(
      versionLines({ rev: 4, at, kind: "agent", by: { name: "Mira" }, note: "Bolder title" }),
    ).toEqual({ title: "Bolder title" });
  });
});

describe("Undo names a Keep and a restore", () => {
  const open = (last?: OpenFile["last"], rev = 8): OpenFile => ({
    id: "f",
    title: "Studio desk",
    rev,
    doc: "{}",
    touched: true,
    proposals: [],
    ...(last && { last }),
  });
  test("a Keep is named by whose change, and carries its proposal for the notes", () => {
    expect(incomingStep(open({ rev: 8, kind: "keep", by: "Fixer agent", proposal: "p1" }))).toEqual(
      { label: "Keep Fixer agent's change", kept: "p1" },
    );
    expect(incomingStep(open({ rev: 8, kind: "restore", by: "You", version: 4 }))).toEqual({
      label: "Restore Version 4",
    });
  });
  test("a later change from elsewhere is no Keep", () => {
    expect(incomingStep(open({ rev: 7, kind: "keep", by: "Fixer agent" }))).toEqual({
      label: "Change from elsewhere",
    });
    expect(incomingStep(open())).toEqual({ label: "Change from elsewhere" });
  });
  test("Undo's words keep names and say where the agent's change went", () => {
    const label = keepLabel("Fixer agent");
    expect(`Undo ${lowerFirst(label)}`).toBe("Undo keep Fixer agent's change");
    expect(actWords("undo", label)).toBe("Undid the Keep; the change is in Versions");
    expect(actWords("redo", label)).toBe("Redid keep Fixer agent's change");
    expect(actWords("undo", "Rename screen")).toBe("Undid rename screen");
  });
});

const text = (id: string, color: string): Node => ({ id, type: "text", text: id, color }) as Node;
const screen = (id: string, name: string, children: Node[]) => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame" as const, children },
});
const design = (accent: string): DesignFile =>
  ({
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.accent": { type: "color", modes: { light: accent, dark: "#7aa2f7" } },
        "color.ink": { type: "color", value: "#1e1e2e" },
      },
    },
    pages: [
      {
        id: "p1",
        name: "Flows",
        screens: [
          screen("welcome", "Welcome", [text("hi", "{color.accent}")]),
          screen("home", "Home", [text("title", "{color.accent}")]),
          screen("pair", "Pair", [text("scan", "{color.accent}"), text("hint", "{color.ink}")]),
        ],
      },
    ],
  }) as unknown as DesignFile;

describe("the bar names a shared token", () => {
  const option = (screens: string[]): OptionWire => ({ name: "", doc: "{}", screens, tokens: 1 });
  test("a changed token says how many screens use it", () => {
    const now = design("#2f5fd0");
    const next = design("#d02f5f");
    expect(sharedTokens(now, next)).toEqual([{ name: "color.accent", screens: 3 }]);
    expect(changedIn(option(["welcome"]), now, next)).toBe(
      "Welcome and color.accent (used on 3 screens)",
    );
    expect(changedIn(option([]), now, next)).toBe("color.accent (used on 3 screens)");
  });
  test("a change that moves no token reads as before", () => {
    const now = design("#2f5fd0");
    expect(changedIn(option(["welcome", "home"]), now, now)).toBe("Welcome and Home");
  });
});

describe("a token's value names its mode when modes differ", () => {
  test("light 2F5FD0 for a token that differs by mode; plain for one that doesn't", () => {
    const doc = design("#2f5fd0");
    expect(partSide(doc, "token:color.accent", "light")).toMatchObject({
      kind: "color",
      words: "light 2F5FD0",
    });
    expect(partSide(doc, "token:color.ink", "dark")).toMatchObject({ words: "1E1E2E" });
  });
});

describe("the open file keeps its place", () => {
  const file = (id: string, updated: number): FileSummary => ({
    id,
    title: id,
    updated,
    screens: 1,
    pages: 1,
    components: 0,
    tokens: 0,
    rev: 1,
  });
  test("editing the open file doesn't move it; others still sort around it", () => {
    const before = ["b", "a", "c"];
    const edited = [file("a", 3), file("b", 9), file("c", 50)];
    expect(fileOrder(edited, before, false, "c")).toEqual(["b", "a", "c"]);
    const others = [file("a", 60), file("b", 9), file("c", 50)];
    expect(fileOrder(others, before, false, "c")).toEqual(["a", "b", "c"]);
  });
  test("opening another file sorts again", () => {
    const edited = [file("a", 3), file("b", 9), file("c", 50)];
    expect(fileOrder(edited, ["b", "a", "c"], false, undefined)).toEqual(["c", "b", "a"]);
  });
});
