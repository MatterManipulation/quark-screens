// @vitest-environment jsdom
// A line break typed into words lands at the caret, from any keyboard, and non-breaking
// spaces stay as typed.
import { describe, expect, test } from "vitest";
import { typeNewline } from "../ui/editor/newline.js";

const field = (value: string, start: number, end = start) => {
  const area = document.createElement("textarea");
  area.value = value;
  area.setSelectionRange(start, end);
  return area;
};

describe("line breaks", () => {
  test("Shift+Enter breaks the line at the caret and the caret follows it", () => {
    const area = field("Fix it yourself.We’ll lend the wrench.", 16);
    expect(typeNewline(area)).toBe("Fix it yourself.\nWe’ll lend the wrench.");
    expect(area.selectionStart).toBe(17);
  });

  test("a selection is replaced by the break; non-breaking spaces stay", () => {
    const area = field("Fix it yourself. We lend", 16, 17);
    expect(typeNewline(area)).toBe("Fix it yourself.\nWe lend");
  });
});
