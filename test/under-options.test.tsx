// @vitest-environment jsdom
// The inspector's "Drawn over" menu offers only what the file's own check accepts.
import { expect, test } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { underOptions } from "../ui/editor/inspector/UnderRow.js";

const screen = (id: string, name: string, extra: Partial<Screen> = {}): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [] },
  ...extra,
});

const doc = (screens: readonly Screen[]): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [{ id: "p", name: "Studio desk", screens }],
});

test("same width only, and never a step that would come back beneath itself", () => {
  const settings = screen("settings", "Settings");
  // The sheet's Default is drawn over Settings; Settings over the sheet would be a loop.
  const sheet = screen("sheet", "Sheet", {
    under: { screen: "settings" },
    states: [{ id: "open", name: "Open", delta: {} }],
  });
  const wide = screen("wide", "Wide", { w: 1280 });
  const file = doc([settings, sheet, wide]);
  expect(underOptions(file, settings).map((option) => option.value)).toEqual([]);
  // A state of the sheet inherits its Default's under: Settings is fine, its own Default is
  // fine (drawn over Settings in turn), itself is not.
  expect(underOptions(file, sheet, "open").map((option) => option.label)).toEqual([
    "Settings",
    "Sheet",
  ]);
});
