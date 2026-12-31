// @vitest-environment jsdom
// The card in chat pins a note on the still it shows: Comment, a drag over a region, words.
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { Note } from "../src/model/comments.js";
import { partsOf } from "../src/model/parts.js";
import { stillOf } from "../src/model/still.js";
import type { DesignFile } from "../src/model/types.js";
import { Library, Notes, type OpenFile } from "../src/service.js";
import { HeldDesign } from "../ui/held/Held.js";
import { listing } from "./held-fixture.js";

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
  Object.assign(Element.prototype, { setPointerCapture() {}, releasePointerCapture() {} });
  Object.assign(document, { elementsFromPoint: () => [] });
});

const doc: DesignFile = {
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "pair",
          name: "Pair",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: "Hi" }] },
        },
      ],
    },
  ],
  tokens: { modes: ["light"], set: {} },
};
const open: OpenFile = {
  id: "f1",
  title: "Studio desk",
  rev: 7,
  doc: partsOf(doc),
  touched: true,
  proposals: [],
};
const pinned: Note = {
  n: 1,
  words: "Too quiet",
  by: { kind: "person", name: "You" },
  at: 0,
  where: { screen: "pair", mode: "light", version: 7, from: "board" },
  box: { x: 0, y: 0, w: 10, h: 10 },
  replies: [],
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

const pointer = (target: Element, type: string, x: number, y: number) =>
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
  );

test("Comment, a drag over a region and words pin a note from the card", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(open));
  run.set(Library.still, stillOf(doc, "pair"), { file: "f1", screen: "pair" });
  run.set(Notes.file, { notes: JSON.stringify([pinned]), review: null }, { file: "f1" });
  run.on(Notes.pin, () => ({ n: 2 }));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <HeldDesign
        id="f1/pair"
        place="preview"
        framed
        open={() => undefined}
        client={testClient()}
      />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  const comment = container.querySelector<HTMLButtonElement>('button[aria-label="Comment"]');
  if (!comment) throw new Error("No Comment button");
  await act(async () => comment.click());
  expect(container.querySelector('button[aria-label="Note 1: Too quiet"]')).not.toBeNull();

  const layer = container.querySelector(".screens-pins[data-commenting]");
  if (!layer) throw new Error("Not commenting");
  await act(async () => {
    pointer(layer, "pointerdown", 20, 30);
    pointer(layer, "pointermove", 120, 90);
    pointer(layer, "pointerup", 120, 90);
  });
  expect(container.textContent).toContain("On a region of Pair");

  const field = container.querySelector("textarea");
  if (!field) throw new Error("No note field");
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    set?.call(field, "Leave room for the dock");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const send = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Pin note",
  );
  await act(async () => send?.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  expect(run.callsOf(Notes.pin)).toEqual([
    {
      file: "f1",
      words: "Leave room for the dock",
      screen: "pair",
      mode: "light",
      version: 7,
      from: "card",
      box: { x: 20, y: 30, w: 100, h: 60 },
    },
  ]);
  expect(container.querySelector("textarea")).toBeNull();
});

test("the card offers no Comment while it shows an agent's waiting change", async () => {
  const run = testWindowPort();
  const waiting: OpenFile = {
    ...open,
    proposals: [
      {
        id: "pr1",
        base: 7,
        rev: 1,
        by: { kind: "matter", name: "Tomas" },
        note: "Bolder",
        at: 0,
        options: [{ name: "", patch: open.doc, screens: ["pair"], tokens: 0 }],
      },
    ],
  };
  run.set(Library.files, listing(waiting));
  run.set(Library.file, waiting, { file: "f1" });
  run.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <HeldDesign
        id="f1/pair"
        place="preview"
        framed
        open={() => undefined}
        client={testClient()}
      />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  expect(container.querySelector('button[aria-label="Comment"]')).toBeNull();
});
