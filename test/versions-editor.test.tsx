// @vitest-environment jsdom
// Versions in the editor itself: the first Version is asked over the file as the backend last
// sent it, and stepping to another leaves the board drawn until that one is read.
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf, patchOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Library, Notes } from "../src/service.js";
import { EditorPlace } from "../ui/editor/Editor.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { ResizeObserver: Quiet, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  Element.prototype.scrollIntoView = () => {};
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

const NOW = 3;
/** The design at a revision, its one text naming it. */
const at = (rev: number): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      ...{ id: "p", name: "Page" },
      screens: [
        {
          ...{ id: "home", name: "Home", w: 390, h: 844, x: 0, y: 0 },
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "t", type: "text", text: `At ${rev}` }],
          },
        },
      ],
    },
  ],
});
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done, 0));
  });
const press = async (find: () => HTMLElement | null | undefined) => {
  const found = find();
  if (!found) throw new Error(`Not there: ${find}`);
  await act(async () => found.click());
  await settle();
};
const row = (rev: number) => () =>
  document.querySelector<HTMLElement>(`.screens-version[data-rev="${rev}"]`);
const board = () => document.querySelector(".screens-stage")?.textContent ?? "";

test("the board stays drawn from one Version to the next, each asked over the one before", async () => {
  const run = testWindowPort();
  const summary = {
    ...{ id: "desk", title: "Desk", rev: NOW, updated: 1 },
    ...{ screens: 1, pages: 1, components: 0, tokens: 0 },
  };
  run.set(Library.files, { files: [summary], assets: "/tmp", trash: [] });
  const open = { id: "desk", title: "Desk", rev: NOW, touched: true, proposals: [] };
  run.set(Library.file, { ...open, doc: partsOf(at(NOW)) }, { file: "desk" });
  run.set(Notes.file, { notes: "[]", review: null }, { file: "desk" });
  const saved = [2, 1].map((rev) => ({ rev, at: 1, by: null, note: "", kind: "agent" as const }));
  run.on(Library.versions, () => ({ versions: saved, more: false }));
  run.on(Library.version, ({ rev, over = NOW }) => ({ parts: patchOf(at(over), at(rev)), over }));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <EditorPlace params={{ at: "desk" }} client={testClient()} />
    </Suspense>,
    { at: { view: "main", params: {} } },
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  await settle();
  await press(() => document.querySelector<HTMLElement>("[aria-label='Actions for Desk']"));
  await press(() =>
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((item) =>
      item.textContent?.startsWith("Versions"),
    ),
  );
  await press(row(2));
  expect(board()).toContain("At 2");

  const release = run.hold(Library.version);
  await press(row(1));
  expect(board()).toContain("At 2");
  expect(board()).toContain("Version 2 ·");
  expect(board()).not.toContain("Opening…");
  await act(async () => release());
  await settle();
  expect(board()).toContain("At 1");
  expect(board()).toContain("Version 1 ·");
  expect(run.callsOf(Library.version)).toEqual([
    { file: "desk", rev: 2, over: NOW },
    { file: "desk", rev: 1, over: 2 },
  ]);
});
