// @vitest-environment jsdom
// Versions beside the work: the list as the panel and the keys walk it, the line over the
// board, and the panel and bar together: pick, arrows, Escape, Back to now and Restore.
import { testFailure, testWindowPort } from "@matter/testing";
import { useWindowKeys } from "@matter/ui";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { partsOf, patchOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import type { VersionFacts } from "../src/model/versions.js";
import { Library, type VersionWire } from "../src/service.js";
import { stepVersion, versionRows } from "../ui/editor/versions/steps.js";
import { useVersionView } from "../ui/editor/versions/useVersionView.js";
import { VersionBar } from "../ui/editor/versions/VersionBar.js";
import { VersionsPanel } from "../ui/editor/versions/VersionsPanel.js";
import { versionOnBoard } from "../ui/editor/versions/words.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const when = Date.UTC(2026, 11, 5, 12);
const mira = { kind: "quark" as const, name: "Mira" };
const saved: readonly (typeof VersionWire.Type)[] = [
  { rev: 6, at: when, kind: "keep", by: mira, note: "Bolder title" },
  { rev: 4, at: when, kind: "agent", by: mira, note: "Softer ground" },
  { rev: 1, at: when, kind: "create", by: null, note: "" },
];
const doc = (text: string): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text }] },
        },
      ],
    },
  ],
});

describe("the list as the panel and the keys walk it", () => {
  test("the file as it is now leads when no saved Version is it", () => {
    expect(versionRows(7, saved).map((row) => [row.kind, row.rev])).toEqual([
      ["now", 7],
      ["saved", 6],
      ["saved", 4],
      ["saved", 1],
    ]);
    // A Version at the file's revision is the Now row itself: no second row for it.
    expect(versionRows(6, saved).map((row) => row.rev)).toEqual([6, 4, 1]);
  });

  test("the arrows step one row, held at either end", () => {
    const rows = versionRows(7, saved);
    expect(stepVersion(rows, 7, 1)).toBe(6);
    expect(stepVersion(rows, 6, 1)).toBe(4);
    expect(stepVersion(rows, 4, -1)).toBe(6);
    expect(stepVersion(rows, 7, -1)).toBe(7);
    expect(stepVersion(rows, 1, 1)).toBe(1);
    // A pick no longer listed starts again from the top.
    expect(stepVersion(rows, 3, 1)).toBe(7);
    expect(stepVersion([], 7, 1)).toBe(7);
  });

  test("the line over the board says which Version, who made it, and that it is read only", () => {
    expect(versionOnBoard(saved[0] as VersionFacts)).toBe("Version 6 · Kept by you · read only");
    expect(versionOnBoard(saved[1] as VersionFacts)).toBe("Version 4 · Saved by Mira · read only");
    expect(versionOnBoard(saved[2] as VersionFacts)).toBe("Version 1 · Started · read only");
  });
});

/** The design at a revision: 7 is the file as it is. */
const at = (rev: number) => doc(rev === 7 ? "Now" : `Version ${rev}`);
/** Lets the stubbed calls answer and the window draw what they said. */
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done, 0));
  });

describe("the panel and the bar", () => {
  let cleanup: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  async function mount() {
    const run = testWindowPort();
    run.on(Library.versions, () => ({ versions: [...saved], more: false }));
    run.on(Library.version, ({ rev, over }) =>
      over === undefined
        ? { parts: partsOf(at(rev)) }
        : { parts: patchOf(at(over), at(rev)), over },
    );
    run.on(Library.restore, () => ({ rev: 8 }));
    const now = { rev: 7, doc: at(7), saved: { rev: 7, doc: partsOf(at(7)) } };
    const seen: { view?: ReturnType<typeof useVersionView> } = {};
    function Harness() {
      const view = useVersionView("f1", now);
      seen.view = view;
      useWindowKeys((event) => view.onKey(event));
      return (
        <>
          {view.open && <VersionsPanel view={view} sheet={false} />}
          <VersionBar file="f1" view={view} onRestored={() => undefined} />
        </>
      );
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const win = run.window(
      <Suspense>
        <Harness />
      </Suspense>,
    );
    await act(async () => root.render(win.element));
    cleanup = async () => {
      await act(async () => root.unmount());
      container.remove();
    };
    const view = () => seen.view as ReturnType<typeof useVersionView>;
    await act(async () => view().openFor("f1"));
    await settle();
    return { run, container, view };
  }
  const rows = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLButtonElement>(".screens-version")].map((row) =>
      row.textContent?.trim(),
    );
  const button = (container: HTMLElement, name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (item) => item.textContent?.trim() === name || item.getAttribute("aria-label") === name,
    );
  const press = async (target: EventTarget, key: string) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    await settle();
  };

  test("a heading, the file now on top, each saved Version newest first, and Close", async () => {
    const { container } = await mount();
    expect(container.querySelector("h2")?.textContent).toBe("Versions");
    expect(rows(container)[0]).toContain("As it is now");
    expect(rows(container)[1]).toContain("Bolder title");
    expect(rows(container)[3]).toContain("Started");
    expect(container.querySelector(".screens-version-bar")).toBeNull();
    await act(async () => button(container, "Close Versions")?.click());
    expect(container.querySelector(".screens-versions")).toBeNull();
  });

  test("picking a Version puts it on the board with its line, and Back to now leaves it", async () => {
    const { container, view } = await mount();
    const row = container.querySelectorAll<HTMLButtonElement>(".screens-version")[2];
    await act(async () => row?.click());
    await settle();
    expect(view().showing).toBe(4);
    expect(container.querySelector(".screens-version-bar-line")?.textContent).toBe(
      "Version 4 · Saved by Mira · read only",
    );
    expect(view().doc.kind).toBe("ready");
    await act(async () => button(container, "Back to now")?.click());
    expect(view().showing).toBeUndefined();
    expect(container.querySelector(".screens-version-bar")).toBeNull();
    // The panel stays open, the mark back on now.
    expect(container.querySelector("[aria-current='true']")?.textContent).toContain("As it is now");
  });

  test("the arrows walk the list; other keys don't reach the file; Escape closes", async () => {
    const { container, view } = await mount();
    const first = container.querySelector<HTMLButtonElement>(".screens-version");
    first?.focus();
    await press(first as HTMLElement, "ArrowDown");
    expect(view().showing).toBe(6);
    await press(document.body, "ArrowDown");
    expect(view().showing).toBe(4);
    await press(document.body, "ArrowUp");
    expect(view().showing).toBe(6);
    // The focus follows the mark in the list.
    expect(document.activeElement?.getAttribute("data-rev")).toBe("6");
    // A Version on the board takes every other key, so Delete never reaches the file.
    const deleted = new KeyboardEvent("keydown", { key: "Delete", bubbles: true });
    expect(view().onKey(deleted)).toBe(true);
    await press(document.body, "Escape");
    expect(view().open).toBe(false);
    expect(view().showing).toBeUndefined();
  });

  test("Restore this version restores it on the file as it is now, then shows now", async () => {
    const { container, view, run } = await mount();
    await act(async () => view().choose(4));
    await settle();
    await act(async () => button(container, "Restore this version")?.click());
    await settle();
    expect(run.callsOf(Library.restore)).toEqual([{ file: "f1", rev: 4, base: 7 }]);
    expect(view().showing).toBeUndefined();
  });

  const line = (container: HTMLElement) =>
    container.querySelector(".screens-version-bar-line")?.textContent;
  const shows = (view: () => ReturnType<typeof useVersionView>) => {
    const { board } = view();
    return board && [board.rev, board.doc.pages[0]?.screens[0]?.root.children?.[0]?.text];
  };

  test("each Version is asked over the one read before it, the first over the file", async () => {
    const { run, view } = await mount();
    for (const rev of [6, 4, 6]) {
      await act(async () => view().choose(rev));
      await settle();
      expect(shows(view)).toEqual([rev, `Version ${rev}`]);
    }
    await act(async () => view().back());
    await act(async () => view().choose(1));
    await settle();
    expect(shows(view)).toEqual([1, "Version 1"]);
    expect(run.callsOf(Library.version)).toEqual([
      { file: "f1", rev: 6, over: 7 },
      { file: "f1", rev: 4, over: 6 },
      { file: "f1", rev: 6, over: 4 },
      { file: "f1", rev: 1, over: 7 },
    ]);
  });

  test("steps passed over while one is read are never read themselves", async () => {
    const { run, container, view } = await mount();
    const release = run.hold(Library.version);
    const first = container.querySelector(".screens-version") as HTMLElement;
    for (let step = 0; step < 3; step++) await press(step ? document.body : first, "ArrowDown");
    expect(view().showing).toBe(1);
    await act(async () => release());
    await settle();
    expect(shows(view)).toEqual([1, "Version 1"]);
    expect(run.callsOf(Library.version).map(({ rev }) => rev)).toEqual([6, 1]);
  });

  test("the board keeps its Version, named as itself, until the next is read", async () => {
    const { run, container, view } = await mount();
    await act(async () => view().choose(6));
    await settle();
    const release = run.hold(Library.version);
    await act(async () => view().choose(4));
    await settle();
    expect(view().current).toBe(4);
    expect(shows(view)).toEqual([6, "Version 6"]);
    expect(line(container)).toBe("Version 6 · Kept by you · read only");
    // What Restore would bring isn't on the board yet.
    expect(button(container, "Restore this version")?.disabled).toBe(true);
    await act(async () => release());
    await settle();
    expect(shows(view)).toEqual([4, "Version 4"]);
    expect(line(container)).toBe("Version 4 · Saved by Mira · read only");
    expect(button(container, "Restore this version")?.disabled).toBe(false);
  });

  test("back to now while a Version is read leaves nothing of it for the next", async () => {
    const { run, view } = await mount();
    await act(async () => view().choose(6));
    await settle();
    const release = run.hold(Library.version);
    await act(async () => view().choose(4));
    await act(async () => view().back());
    expect(shows(view)).toBeUndefined();
    await act(async () => view().choose(1));
    expect(shows(view)).toBeUndefined();
    await act(async () => release());
    await settle();
    expect(shows(view)).toEqual([1, "Version 1"]);
  });

  test("a Version gone says so, and the next one still shows", async () => {
    const { run, view } = await mount();
    run.fail(Library.version, testFailure({ code: "SCREENS_VERSION_GONE", message: "Gone." }));
    await act(async () => view().choose(6));
    await settle();
    expect(view().doc.kind).toBe("gone");
    run.on(Library.version, ({ rev }) => ({ parts: partsOf(at(rev)) }));
    await act(async () => view().choose(4));
    await settle();
    expect(shows(view)).toEqual([4, "Version 4"]);
  });

  test("one that came as the plain design shows, and the next is asked over it", async () => {
    const { run, view } = await mount();
    run.on(Library.version, ({ rev, over }) =>
      rev === 6 ? JSON.parse(JSON.stringify(at(6))) : { parts: patchOf(at(6), at(rev)), over },
    );
    for (const rev of [6, 4]) {
      await act(async () => view().choose(rev));
      await settle();
      expect(shows(view)).toEqual([rev, `Version ${rev}`]);
    }
    expect(run.callsOf(Library.version).at(-1)).toEqual({ file: "f1", rev: 4, over: 6 });
  });
});
