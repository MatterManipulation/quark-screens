// @vitest-environment jsdom
// While Try it plays, the board under it is hidden, and only then: from its first frame, on a
// window opened straight at it, until it closes or its file goes. The stage says so itself; a
// `:has()` for the player there restyled the whole page at each letter typed on the board.
import { readFileSync } from "node:fs";
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf } from "../src/model/parts.js";
import { blankFile } from "../src/model/starters.js";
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
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

/** The editor with the player's styles, and whether board and player show after each change. */
async function open(params: { at: string; play?: boolean }) {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Notes.file, { notes: "[]", review: null }, { file: "app" });
  const doc = partsOf(blankFile("neutral"));
  run.set(
    Library.file,
    { id: "app", title: "App", rev: 1, doc, touched: true, proposals: [] },
    { file: "app" },
  );
  const sheet = document.createElement("style");
  sheet.textContent = readFileSync("ui/play/play.css", "utf8");
  const host = document.createElement("div");
  document.body.append(sheet, host);
  const root = createRoot(host);
  const seen: string[] = [];
  const look = () => {
    const board = host.querySelector(".screens-board");
    const player = host.querySelector(".screens-player") ? "player" : "no player";
    const now = `${player}, board ${board ? getComputedStyle(board).visibility : "gone"}`;
    if (seen.at(-1) !== now) seen.push(now);
  };
  const watch = new MutationObserver(look);
  watch.observe(host, { subtree: true, childList: true, attributes: true });
  const win = run.window(
    <Suspense>
      <EditorPlace params={params} client={testClient()} />
    </Suspense>,
    { at: { view: "main", params } },
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    watch.disconnect();
    await act(async () => root.unmount());
    host.remove();
    sheet.remove();
  };
  const press = (label: string) =>
    act(async () => host.querySelector<HTMLElement>(`button[aria-label="${label}"]`)?.click());
  return { run, seen, press, stage: () => host.querySelector<HTMLElement>(".screens-stage") };
}

test("the board is hidden exactly while Try it plays", async () => {
  const { seen, press, stage } = await open({ at: "app" });
  expect(stage()?.dataset.playing).toBeUndefined();
  await press("Try it");
  expect(stage()?.dataset.playing).toBe("true");
  await act(async () =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(stage()?.dataset.playing).toBeUndefined();
  expect(seen.filter((now) => !now.endsWith("gone"))).toEqual([
    "no player, board visible",
    "player, board hidden",
    "no player, board visible",
  ]);
});

test("a window opened at Try it never shows the board, and its file going ends it", async () => {
  const { run, seen, stage } = await open({ at: "app", play: true });
  expect(stage()?.dataset.playing).toBe("true");
  expect(seen).not.toContain("player, board visible");
  await act(async () => run.set(Library.file, null, { file: "app" }));
  expect(stage()?.querySelector(".screens-player")).toBeNull();
  expect(stage()?.dataset.playing).toBeUndefined();
});
