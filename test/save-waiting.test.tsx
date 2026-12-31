// @vitest-environment jsdom
// What the editor says while its computer can't be reached and an edit waits to be saved.
import { testClient, testPeers, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { partsOf, withPatch } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { FileChanged, Library, Notes } from "../src/service.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { views } from "../ui/views.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const LINE = "Not saved yet. Keep Matter open.";

const design: DesignFile = {
  format: 2,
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
          root: { id: "root", type: "frame" },
        },
      ],
    },
  ],
  tokens: { modes: ["light"], set: {} },
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A computer with one file, `id`: it stores a save made on its revision, and refuses any other. */
function computerWith(id: string) {
  const port = testWindowPort();
  const now = { rev: 1, doc: design };
  const row = { id, title: "Sprout", pages: 1, screens: 1, components: 0, tokens: 0, updated: 1 };
  const tell = () =>
    port.set(
      Library.file,
      { id, title: "Sprout", rev: now.rev, doc: partsOf(now.doc), touched: true, proposals: [] },
      { file: id },
    );
  port.set(Library.files, { files: [{ ...row, rev: 1 }], assets: "/assets", trash: [] });
  port.set(Notes.file, { notes: "[]", review: null }, { file: id });
  port.on(Library.save, ({ base, patch }) => {
    if (base !== now.rev) throw new FileChanged({ rev: now.rev });
    now.doc = withPatch(now.doc, patch);
    now.rev += 1;
    tell();
    return { rev: now.rev };
  });
  tell();
  return { port, rev: () => now.rev };
}

const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

/** Screens open on the first computer's file. */
async function openOn(peers: ReturnType<typeof testPeers>, id: string) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let open = true;
  const close = async () => {
    if (!open) return;
    open = false;
    await act(async () => root.unmount());
    container.remove();
  };
  cleanups.push(close);
  const client = testClient();
  const at = { view: "main", params: { at: id } } as const;
  const place = (
    <Suspense>
      <EditorPlace params={{ at: id }} client={client} />
    </Suspense>
  );
  await act(async () => root.render(peers.window(place, { at }).element));
  const press = async (name: string) => {
    const button = [...container.querySelectorAll("button")].find((each) =>
      (each.getAttribute("aria-label") ?? each.textContent)?.trim().startsWith(name),
    );
    if (!button) throw new Error(`no "${name}" button`);
    await act(async () => button.click());
  };
  const says = () => container.querySelector(".screens-notice")?.textContent ?? undefined;
  return { press, says, close };
}

function spark(id: string) {
  const { port, rev } = computerWith(id);
  const peers = testPeers([{ name: "Spark", port }], { views });
  const cut = async () => {
    const back = await act(async () => peers.away("Spark"));
    return () => act(async () => back());
  };
  return { port, peers, cut, rev };
}

test("an edit its computer can't be reached for says it isn't saved yet, until it is", async () => {
  const { port, peers, cut, rev } = spark("edit-first");
  const editor = await openOn(peers, "edit-first");
  await editor.press("Neutral palette");
  const back = await cut();
  await wait(1000);
  expect(rev()).toBe(1);
  expect(editor.says()).toBe(LINE);

  // Reached again isn't saved yet: the line stays for as long as the save takes.
  const release = port.hold(Library.save);
  await back();
  await wait(50);
  expect(editor.says()).toBe(LINE);
  await act(async () => release());
  await wait(50);
  expect(rev()).toBe(2);
  expect(editor.says()).toBeUndefined();
});

test("an edit made after its computer went away says so too", async () => {
  const { peers, cut, rev } = spark("cut-first");
  const editor = await openOn(peers, "cut-first");
  await editor.press("Neutral palette");
  await wait(400);
  expect(rev()).toBe(2);

  const back = await cut();
  await wait(1000);
  expect(editor.says()).toBeUndefined();
  await editor.press("Undo");
  await wait(1000);
  expect(editor.says()).toBe(LINE);
  await back();
  await wait(50);
  expect(rev()).toBe(3);
  expect(editor.says()).toBeUndefined();
});

test("a cut of a moment says nothing", async () => {
  const { peers, cut, rev } = spark("moment");
  const editor = await openOn(peers, "moment");
  await editor.press("Neutral palette");
  const back = await cut();
  await wait(350);
  expect(editor.says()).toBeUndefined();
  await back();
  await wait(700);
  expect(editor.says()).toBeUndefined();
  expect(rev()).toBe(2);
});

test("another computer being away says nothing of a design saved here", async () => {
  const { port: mac } = computerWith("here");
  const peers = testPeers(
    [
      { name: "MacBook", port: mac },
      { name: "Spark", port: computerWith("there").port },
    ],
    { views },
  );
  const editor = await openOn(peers, "here");
  await act(async () => void peers.away("Spark"));
  const release = mac.hold(Library.save);
  await editor.press("Neutral palette");
  await wait(1000);
  expect(editor.says()).toBeUndefined();
  await act(async () => release());
});

test("Screens closed while an edit waits says it again when reopened, and saves it once", async () => {
  const { peers, cut, rev } = spark("closed");
  const first = await openOn(peers, "closed");
  await first.press("Neutral palette");
  const back = await cut();
  await wait(1000);
  await first.close();

  const again = await openOn(peers, "closed");
  await wait(1000);
  expect(again.says()).toBe(LINE);
  await back();
  await wait(700);
  expect(again.says()).toBeUndefined();
  expect(rev()).toBe(2);
});
