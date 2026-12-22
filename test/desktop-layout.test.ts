import { describe, expect, it } from "vitest";
import { kitAnswer } from "../src/answers.js";
import { expandTree } from "../src/model/components.js";
import { applyOps } from "../src/model/edit.js";
import { isIcon, searchIconGroups } from "../src/model/icons.js";
import { runsOf } from "../src/model/runs.js";
import { blankFile, starters } from "../src/model/starters.js";
import { nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Components, Node } from "../src/model/types.js";
import { shownAt } from "../src/model/widths.js";
import { sheetLayout } from "../ui/art/compare.js";

describe("desktop friction fixes", () => {
  it("keeps maxW-capped fill children centerable inside flex columns", () => {
    const file = blankFile("matter");
    const resolve = makeResolver(file.tokens, "dark");
    const capped = nodeCss(
      { id: "col", type: "frame", w: "fill", maxW: 760 },
      { resolve, parent: "column" },
    );
    expect(capped.width).toBe("100%");
    expect(capped.maxWidth).toBe("760px");
    expect(capped.alignSelf).toBeUndefined();

    const uncapped = nodeCss(
      { id: "row", type: "frame", w: "fill" },
      { resolve, parent: "column" },
    );
    expect(uncapped.alignSelf).toBe("stretch");
    expect(uncapped.width).toBeUndefined();

    const withMargin = nodeCss(
      { id: "col-m", type: "frame", w: "fill", maxW: 760, margin: [0, 24] },
      { resolve, parent: "column" },
    );
    expect(withMargin.width).toBe("calc(100% - 24px - 24px)");
    expect(withMargin.maxWidth).toBe("760px");
    expect(withMargin.alignSelf).toBeUndefined();

    const pinnedBoth = nodeCss(
      { id: "pin", type: "frame", w: "fill", maxW: 760, left: 12, right: 12 },
      { resolve, parent: "column" },
    );
    expect(pinnedBoth.width).toBeUndefined();
    expect(pinnedBoth.alignSelf).toBe("stretch");

    const rowCapped = nodeCss(
      { id: "pane", type: "frame", h: "fill", maxH: 400 },
      { resolve, parent: "row" },
    );
    expect(rowCapped.height).toBe("100%");
    expect(rowCapped.maxHeight).toBe("400px");
    expect(rowCapped.alignSelf).toBeUndefined();
  });

  it("lets over.<layer>.runs win over a component text prop default", () => {
    const components: Components = {
      row: {
        name: "Row",
        props: { label: { kind: "text", layer: "label", default: "Ask Matter" } },
        root: {
          id: "root",
          type: "frame",
          children: [{ id: "label", type: "text", text: "Ask Matter" }],
        },
      },
    };
    const tree: Node = {
      id: "root",
      type: "frame",
      children: [
        {
          id: "sr-open",
          type: "instance",
          of: "row",
          over: {
            label: {
              runs: ["Open ", { text: "Settings", fill: "{color.accent}", weight: 600 }],
            },
          },
        },
      ],
    };
    const expanded = expandTree(tree, components);
    const label = expanded.children?.[0]?.children?.[0];
    expect(label?.text).toBe("Open Settings");
    expect(label && runsOf(label)).toEqual([
      { text: "Open " },
      { text: "Settings", fill: "{color.accent}", weight: 600 },
    ]);
  });

  it("drops stale runs when an instance overrides text alone", () => {
    const components: Components = {
      note: {
        name: "Note",
        root: {
          id: "root",
          type: "frame",
          children: [
            {
              id: "label",
              type: "text",
              text: "Open Settings",
              runs: ["Open ", { text: "Settings", weight: 600 }],
            },
          ],
        },
      },
    };
    const tree: Node = {
      id: "root",
      type: "frame",
      children: [{ id: "n1", type: "instance", of: "note", over: { label: { text: "Plain" } } }],
    };
    const expanded = expandTree(tree, components);
    const label = expanded.children?.[0]?.children?.[0];
    expect(label?.text).toBe("Plain");
    expect(label?.runs).toBeUndefined();
  });

  it("preserves styled runs across breakpoint overrides", () => {
    const file = blankFile("matter");
    const withBp = { ...file, breakpoints: { tablet: 768, desk: 1280 } };
    const baseScreen = withBp.pages[0]?.screens[0];
    if (!baseScreen) throw new Error("missing starter screen");
    const screen = {
      ...baseScreen,
      root: {
        id: "root",
        type: "frame" as const,
        children: [
          {
            id: "title",
            type: "text" as const,
            text: "Open Settings",
            runs: ["Open ", { text: "Settings", weight: 600 }],
            at: {
              tablet: { text: "Settings" },
              desk: { text: "Open Settings" },
            },
          },
        ],
      },
    };
    const atTablet = shownAt(withBp, screen, { width: 800 }).children?.[0];
    expect(atTablet?.text).toBe("Settings");
    expect(atTablet && runsOf(atTablet)).toBeUndefined();
    const atDesk = shownAt(withBp, screen, { width: 1300 }).children?.[0];
    expect(atDesk?.text).toBe("Open Settings");
    expect(atDesk && runsOf(atDesk)).toEqual([
      { text: "Open " },
      { text: "Settings", weight: 600 },
    ]);
  });

  it("stacks landscape compare sheets vertically while keeping portrait 3-up", () => {
    const phone = sheetLayout(390, 844);
    expect(phone.stacked).toBe(false);
    expect(phone.totalW).toBe(390 * 3 + 32);
    expect(phone.panel(1).left).toBe(390 + 16);

    const desktop = sheetLayout(1440, 900);
    expect(desktop.stacked).toBe(true);
    expect(desktop.totalW).toBe(1440);
    expect(desktop.k).toBe(1);
    expect(desktop.panel(0)).toEqual({ left: 0, labelY: 17, top: 26 });
    expect(desktop.panel(1)).toEqual({ left: 0, labelY: 942 + 17, top: 942 + 26 });

    const hd = sheetLayout(1920, 1080);
    expect(hd.stacked).toBe(true);
    expect(Math.round(hd.totalW * hd.k)).toBeLessThanOrEqual(1440);

    const uhd = sheetLayout(3840, 2160);
    expect(uhd.stacked).toBe(true);
    expect(Math.round(uhd.totalW * uhd.k)).toBeLessThanOrEqual(1440);
    expect(Math.round(uhd.totalW * uhd.k) * Math.round(uhd.totalH * uhd.k)).toBeLessThanOrEqual(
      4_150_000,
    );
  });

  it("supports comma-separated batch icon queries and reports omitted terms past 16", () => {
    const grouped = kitAnswer("icons", "search, settings, sparkles") as {
      icons: Record<string, string[]>;
      omitted?: string;
    };
    expect(grouped.icons.search).toContain("search");
    expect(grouped.icons.settings).toContain("settings");
    expect(grouped.icons.sparkles).toContain("sparkles");
    expect(grouped.omitted).toBeUndefined();

    const flat = kitAnswer("icons", "search") as { icons: string[] };
    expect(Array.isArray(flat.icons)).toBe(true);
    expect(flat.icons).toContain("search");

    const parsed = searchIconGroups("search, , search, close");
    expect(Object.keys(parsed.groups)).toEqual(["search", "close"]);
    expect(parsed.omitted).toEqual([]);

    const seventeen = Array.from({ length: 17 }, (_, i) => `t${i + 1}`).join(", ");
    const over = kitAnswer("icons", seventeen) as {
      icons: Record<string, string[]>;
      omitted?: string;
    };
    expect(Object.keys(over.icons)).toHaveLength(16);
    expect(over.omitted).toContain("t17");
  });

  it("searches each word alone when several words match nothing together", () => {
    const each = kitAnswer("icons", "terminal ban chevron-right") as {
      icons: Record<string, string[]>;
      note?: string;
    };
    expect(each.icons.terminal).toContain("terminal");
    expect(each.icons.ban).toContain("ban");
    expect(each.icons["chevron-right"]).toContain("chevron-right");
    expect(each.note).toMatch(/each word alone/);
    // Words that match together stay one search.
    const together = kitAnswer("icons", "arrow up") as { icons: string[] };
    expect(together.icons).toContain("arrow-up");
  });

  it("describes blur as backdrop frosted glass in kit fields", () => {
    const answer = kitAnswer("fields") as unknown as { byType: { frame: Record<string, string> } };
    expect(answer.byType.frame.blur).toMatch(/backdrop blur/i);
  });

  it("ships Catppuccin Latte light tokens in the Matter starter", () => {
    const set = starters.matter.tokens.set;
    expect(set["color.window"]).toEqual({
      type: "color",
      modes: { light: "#eff1f5", dark: "#1a1b26" },
    });
    expect(set["color.backdrop"]).toEqual({
      type: "color",
      modes: { light: "#d7d8dc", dark: "#0e0e14" },
    });
    expect(set["color.accent"]).toEqual({
      type: "color",
      modes: { light: "#3759a8", dark: "#7aa2f7" },
    });
    expect(set["color.text"]).toEqual({
      type: "color",
      modes: { light: "#4c4f69", dark: "#a9b1d6" },
    });
  });

  it("accepts pad on text layers and emits CSS padding", () => {
    const file = blankFile("matter");
    const res = applyOps(file, [
      {
        op: "layer",
        screen: "screen-1",
        node: { id: "sec", type: "text", text: "Section", pad: [8, 10, 3, 10] },
      },
    ]);
    expect(res.ok).toBe(true);
    const resolve = makeResolver(file.tokens, "dark");
    const css = nodeCss(
      { id: "sec", type: "text", text: "Section", pad: [8, 10, 3, 10] },
      { resolve, parent: "column" },
    );
    expect(css.padding).toBe("8px 10px 3px 10px");
  });

  it("attributes a screen layer error to the screen op, not a later link op", () => {
    const file = blankFile("matter");
    const res = applyOps(
      file,
      [
        {
          op: "screen",
          id: "market",
          name: "Market",
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "bad", type: "icon", icon: "not-a-real-icon" },
              { id: "go", type: "frame", children: [] },
            ],
          },
        },
        { op: "link", from: { screen: "market", layer: "go" }, to: { screen: "screen-1" } },
      ],
      { icon: isIcon },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.step).toBe(1);
      expect(res.problems[0]?.at).toContain("screens/market/");
    }
  });
});
