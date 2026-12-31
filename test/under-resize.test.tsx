// @vitest-environment jsdom
// A screen drawn over another keeps its width, so the inspector's size changes both in one step:
// before, the person's change of either was refused because of the other.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { allScreens, applyOps, type Op } from "../src/model/edit.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import type { Pictures } from "../ui/editor/inspector/ReferenceSection.js";
import { ScreenPanel } from "../ui/editor/inspector/ScreenPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const screen = (id: string, extra: Partial<Screen> = {}): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [] },
  ...extra,
});

/** Two sheets over Home, one of them on another page; a state of Tour over the sheet. */
const doc: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [
        screen("home", { widths: [430, 768] }),
        screen("sheet", { under: { screen: "home" } }),
        screen("alone"),
      ],
    },
    {
      id: "q",
      name: "More",
      screens: [
        screen("menu", { h: 600, under: { screen: "home" } }),
        screen("tour", {
          states: [{ id: "ask", name: "Ask", delta: {}, under: { screen: "sheet" } }],
        }),
      ],
    },
  ],
};

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

/** The panel of screen `id`; every edit it makes lands on the design it was drawn with. */
function panel(id: string) {
  const steps: { label: string; ops: readonly Op[]; sizes: Record<string, string> }[] = [];
  const refused: string[] = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <ScreenPanel
        doc={doc}
        screen={allScreens(doc).find((item) => item.id === id) as Screen}
        state={undefined}
        apply={(ops, label) => {
          const result = applyOps(doc, ops);
          if (!result.ok) {
            refused.push(result.problems[0]?.message ?? "");
            return refused.at(-1);
          }
          const sizes = allScreens(result.file).map((item) => [item.id, `${item.w}×${item.h}`]);
          steps.push({ label, ops, sizes: Object.fromEntries(sizes) });
          return undefined;
        }}
        pictures={{} as Pictures}
        onState={() => {}}
      />,
    ),
  );
  const type = (label: string, value: string) => {
    const input = host?.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
  };
  const choose = (field: string, option: string) => {
    act(() => host?.querySelector<HTMLElement>(`button[aria-label^="${field}"]`)?.click());
    const items = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    const picked = items.find((item) => item.textContent?.startsWith(option));
    if (!picked) throw new Error(`${field} has no ${option}`);
    act(() => picked.click());
  };
  return { steps, refused, type, choose };
}

describe("a screen with another drawn over it is resized by hand", () => {
  test.each(["home", "sheet", "menu", "tour"])(
    "a new width of %s takes every screen drawn with it along, in one step",
    (id) => {
      const { steps, refused, type } = panel(id);
      type("Screen width", "430");
      expect(refused).toEqual([]);
      expect(steps).toHaveLength(1);
      expect(steps[0]?.label).toBe("Change width of 4 screens");
      // Heights stay, and a screen drawn with none of them is left alone.
      expect(steps[0]?.sizes).toEqual({
        home: "430×844",
        sheet: "430×844",
        menu: "430×600",
        tour: "430×844",
        alone: "390×844",
      });
    },
  );

  test("a new device gives its height to those as tall as the screen was", () => {
    const { steps, refused, choose } = panel("home");
    choose("Device", "Tablet");
    expect(refused).toEqual([]);
    expect(steps.map((step) => step.label)).toEqual(["Change device of 4 screens"]);
    expect(steps[0]?.sizes).toEqual({
      home: "834×1194",
      sheet: "834×1194",
      menu: "834×600",
      tour: "834×1194",
      alone: "390×844",
    });
  });

  test("a height, and the size of a screen drawn with no other, change that screen alone", () => {
    const over = panel("home");
    over.type("Screen height", "900");
    expect(over.steps[0]?.ops).toEqual([{ op: "screen", id: "home", h: 900 }]);
    act(() => root?.unmount());
    host?.remove();
    const alone = panel("alone");
    alone.type("Screen width", "430");
    expect(alone.steps[0]).toMatchObject({
      label: "Change screen width",
      ops: [{ op: "screen", id: "alone", w: 430 }],
    });
  });

  test("an agent that sends only one of them is still told why not", () => {
    const one = applyOps(doc, [{ op: "screen", id: "home", w: 430 }], { by: "agent" });
    expect(one.ok ? "" : one.problems[0]?.message).toContain(
      "draw over a screen of the same width",
    );
  });
});
