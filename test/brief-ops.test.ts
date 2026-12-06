// The Brief section's hand edits: each a brief op the model applies as one step.
import { describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import type { Brief, DesignFile } from "../src/model/types.js";
import { decisionChange, goalChange, toneChange } from "../ui/editor/brief/brief-ops.js";

const brief: Brief = {
  goals: ["Pair a desk", "Calm"],
  tone: "Quiet",
  decisions: [{ text: "Assumed one desk per person", by: "agent", at: 1 }],
};
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "P",
      screens: [
        { id: "s", name: "S", w: 390, h: 844, x: 0, y: 0, root: { id: "r", type: "frame" } },
      ],
    },
  ],
  brief,
};
const applied = (change: ReturnType<typeof goalChange>) => {
  if (!change) throw new Error("no change");
  const done = applyOps(file, change.ops, { now: 7 });
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file.brief ?? { goals: [], decisions: [] };
};

describe("brief hand edits", () => {
  test("goals: edit in place, add at the end, empty removes, unchanged is nothing", () => {
    expect(applied(goalChange(brief, 1, " Calm,  warm ")).goals).toEqual([
      "Pair a desk",
      "Calm, warm",
    ]);
    expect(goalChange(brief, 2, "Fast")?.label).toBe("Add goal");
    expect(applied(goalChange(brief, 2, "Fast")).goals).toEqual(["Pair a desk", "Calm", "Fast"]);
    expect(applied(goalChange(brief, 0, "  ")).goals).toEqual(["Calm"]);
    expect(goalChange(brief, 0, "Pair a desk")).toBeUndefined();
    expect(goalChange(brief, 2, "")).toBeUndefined();
    expect(goalChange(undefined, 0, "First")?.ops).toEqual([{ op: "brief", goals: ["First"] }]);
  });

  test("tone: set, or cleared when emptied", () => {
    expect(applied(toneChange(brief, "Warm")).tone).toBe("Warm");
    expect(applied(toneChange(brief, "")).tone).toBeUndefined();
    expect(toneChange(brief, "Quiet")).toBeUndefined();
  });

  test("decisions: a new line is the person's; editing an agent's line makes it the person's", () => {
    expect(applied(decisionChange(brief, 1, "Picked B", 9)).decisions.at(-1)).toEqual({
      text: "Picked B",
      by: "person",
      at: 7,
    });
    expect(applied(decisionChange(brief, 0, "One desk each", 9)).decisions).toEqual([
      { text: "One desk each", by: "person", at: 9 },
    ]);
    expect(applied(decisionChange(brief, 0, "", 9)).decisions).toEqual([]);
  });
});
