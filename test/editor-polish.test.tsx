// @vitest-environment jsdom
// Phone and half-width editor polish:
// the review's newer-Version line, the notes sheet's Close, the sidebar locked while a past
// Version is on the board, and Compare giving way to Versions.
import { testFrame } from "@matter/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { Op } from "../src/model/edit.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Arrows, spreadLabels } from "../ui/editor/Arrows.js";
import { showsCompare } from "../ui/editor/board-mode.js";
import { CommentsPanel } from "../ui/editor/comments/CommentsPanel.js";
import type { NotesApi } from "../ui/editor/comments/useNotes.js";
import { ScreenList } from "../ui/editor/ScreenList.js";
import { lockedGroups } from "../ui/editor/screen-acts.js";
import { NewerKept } from "../ui/review/NewerKept.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: Quiet });
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});
function draw(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}
const buttonNamed = (page: HTMLElement, name: string) =>
  [...page.querySelectorAll("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent?.trim()) === name,
  );

const screen = (id: string, name: string): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [] },
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    { id: "a", name: "Mira's plants", screens: [screen("today", "Today")] },
    { id: "b", name: "Tomas", screens: [screen("done", "Done")] },
  ],
};

describe("the review's newer-Version line", () => {
  test("on a phone it is a few words and Show it, on one line", () => {
    const page = draw(
      testFrame({ compact: true }).wrap(
        <NewerKept busy={false} problem={undefined} onShow={() => {}} />,
      ),
    );
    expect(page.textContent).toContain("Newer version kept");
    expect(page.textContent).not.toContain("since this was shared");
    expect(buttonNamed(page, "Show it")).toBeDefined();
  });

  test("at a desk it says what happened and shows the newest", () => {
    let shown = 0;
    const page = draw(
      testFrame({ compact: false }).wrap(
        <NewerKept busy={false} problem={undefined} onShow={() => shown++} />,
      ),
    );
    expect(page.textContent).toContain("A newer version was kept since this was shared.");
    act(() => buttonNamed(page, "Show the newest")?.click());
    expect(shown).toBe(1);
  });
});

describe("the notes sheet on a phone", () => {
  const api = { notes: [], loaded: true } as unknown as NotesApi;

  test("a sheet has a Close that puts it away as its own Escape does", () => {
    const page = draw(
      <CommentsPanel api={api} doc={file} cropUrl={() => ""} empty="No open notes." sheet />,
    );
    const escapes: string[] = [];
    page.addEventListener("keydown", (event) => escapes.push(event.key));
    act(() => buttonNamed(page, "Close notes")?.click());
    expect(escapes).toEqual(["Escape"]);
  });

  test("beside the board the panel has no Close", () => {
    const page = draw(
      <CommentsPanel api={api} doc={file} cropUrl={() => ""} empty="No open notes." />,
    );
    expect(buttonNamed(page, "Close notes")).toBeUndefined();
  });
});

describe("a past Version on the board", () => {
  test("every act of a menu is disabled, saying why; none is without a reason", () => {
    const groups = [[{ label: "Rename…" }, { label: "Delete", danger: true }]];
    expect(lockedGroups(groups, "Go back to now first")).toEqual([
      [
        { label: "Rename…", disabled: "Go back to now first" },
        { label: "Delete", danger: true, disabled: "Go back to now first" },
      ],
    ]);
    expect(lockedGroups(groups, undefined)).toBe(groups);
  });

  test("the sidebar's adds are disabled and nothing it does writes; picking a screen works", () => {
    const applied: (readonly Op[])[] = [];
    const picked: string[] = [];
    const page = draw(
      <ScreenList
        doc={file}
        screen="today"
        tree={undefined}
        selected={new Set()}
        state={undefined}
        onScreen={(item) => picked.push(item.id)}
        onLayer={() => {}}
        onAddScreen={() => applied.push([])}
        onApply={(ops) => {
          applied.push(ops);
          return undefined;
        }}
        onGoTo={() => {}}
        locked="Go back to now first"
      />,
    );
    const addPage = buttonNamed(page, "Add page");
    const addScreen = buttonNamed(page, "Add a screen to Tomas");
    expect(addPage?.disabled).toBe(true);
    expect(addScreen?.disabled).toBe(true);
    act(() => addPage?.click());
    act(() => addScreen?.click());
    expect(applied).toEqual([]);
    act(() => buttonNamed(page, "Done")?.click());
    expect(picked).toEqual(["done"]);
  });

  test("clicking the active screen again collapses its layers, and clicking again expands them", () => {
    const picked: string[] = [];
    const today = file.pages[0]?.screens[0];
    expect(today).toBeDefined();
    if (!today) return;
    const page = draw(
      <ScreenList
        doc={file}
        screen={today.id}
        tree={today.root}
        selected={new Set()}
        state={undefined}
        onScreen={(item) => picked.push(item.id)}
        onLayer={() => {}}
        onAddScreen={() => {}}
        onApply={() => undefined}
        onGoTo={() => {}}
      />,
    );
    const btn = buttonNamed(page, "Today");
    expect(btn?.getAttribute("aria-expanded")).toBe("true");
    expect(page.querySelector('[aria-label="Layers of Today"]')).not.toBeNull();
    act(() => btn?.click());
    expect(btn?.getAttribute("aria-expanded")).toBe("false");
    expect(page.querySelector('[aria-label="Layers of Today"]')).toBeNull();
    expect(picked).toEqual([]);
    act(() => btn?.click());
    expect(btn?.getAttribute("aria-expanded")).toBe("true");
    expect(page.querySelector('[aria-label="Layers of Today"]')).not.toBeNull();
    expect(picked).toEqual(["today"]);
  });

  test("spreadLabels staggers overlapping labels on the same edge without touching other edges", () => {
    const out = spreadLabels(
      [
        { key: "a", d: "", label: "Scanner", lx: 402, ly: 200, align: "start", kind: "press" },
        { key: "b", d: "", label: "Paste", lx: 402, ly: 204, align: "start", kind: "press" },
        { key: "c", d: "", label: "Back", lx: -12, ly: 200, align: "end", kind: "press" },
      ],
      26,
    );
    expect(out[0]?.ly).toBe(200);
    expect(out[1]?.ly).toBe(226);
    expect(out[2]?.ly).toBe(200);
    expect(Arrows).toBeTypeOf("function");
  });

  test("Compare gives way to a Version on the board, and shows only with a proposal", () => {
    expect(showsCompare(true, true, false)).toBe(true);
    expect(showsCompare(true, true, true)).toBe(false);
    expect(showsCompare(true, false, false)).toBe(false);
    expect(showsCompare(false, true, false)).toBe(false);
  });
});
