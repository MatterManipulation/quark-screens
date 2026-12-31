// @vitest-environment jsdom
// In the hand a design with a change waiting, whole: one bar at the foot at a time, the one the
// person just opened, and in the review the acts on the whole change stay in the page's "…".
import { testClient, testFrame, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { type CardWire, Library, Notes } from "../src/service.js";
import { clearDeck } from "../ui/deck/store.js";
import { EditorPlace } from "../ui/editor/Editor.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  for (const name of ["ResizeObserver", "IntersectionObserver", "FontFace"])
    vi.stubGlobal(name, Quiet);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  clearDeck("f1");
});

const doc: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "a", type: "text", text: "Hi" }] },
        },
      ],
    },
  ],
};
const card: CardWire = {
  id: "screen:home",
  kind: "screen",
  change: "changed",
  title: "Home is warmer",
  look: "",
  screen: "home",
  brings: [],
  parts: [],
};

/** The design's page on a phone, its change waiting: judged card by card, or whole. */
async function changed(cards?: readonly CardWire[]) {
  const run = testWindowPort();
  run.set(Library.files, {
    files: [
      {
        id: "f1",
        title: "Sprout",
        rev: 1,
        pages: 1,
        screens: 1,
        components: 0,
        tokens: 0,
        updated: 0,
      },
    ],
    assets: "/assets",
    trash: [],
  });
  run.set(
    Library.file,
    {
      id: "f1",
      title: "Sprout",
      rev: 1,
      doc: partsOf(doc),
      touched: true,
      proposals: [
        {
          id: "pr1",
          base: 1,
          rev: 2,
          by: { kind: "matter", name: "Tomas" },
          note: "Warmer",
          at: 0,
          options: [{ name: "", patch: {}, screens: [], tokens: 0, ...(cards && { cards }) }],
        },
      ],
    },
    { file: "f1" },
  );
  run.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  const frame = testFrame({ hand: true });
  const node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  const page = <EditorPlace params={{ at: "f1" }} client={testClient()} />;
  await act(async () => root?.render(run.window(frame.wrap(<Suspense>{page}</Suspense>)).element));
  const open = [...node.querySelectorAll("button")].find((each) =>
    each.textContent?.includes("Sprout"),
  );
  await act(async () => open?.click());
  return frame;
}
const named = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );
const press = (name: string) =>
  act(async () => {
    const found = named(name);
    if (!found) throw new Error(`No button is named ${name}`);
    found.click();
  });

test("the review of a change offers Keep everything and Discard in its menu", async () => {
  const frame = await changed([card]);
  await press("Review");
  const more = frame.actions().more.flat();
  expect(more.map((each) => each.label)).toEqual(["Keep everything", "Discard"]);
  await act(async () => void frame.back());
  expect(frame.actions().lead?.label).toBe("Try it");
  expect(frame.actions().dock?.label).toBe("Review");
});

test.each([
  ["Review", [card]],
  ["Keep", undefined],
] as const)("Comment and Try it take the bar from %s, and give it back", async (act1, cards) => {
  const frame = await changed(cards);
  const comment = () => {
    const found = frame.actions().actions.find((each) => each.label === "Comment");
    if (!found || !("onSelect" in found)) throw new Error("Comment isn't in the head");
    return act(async () => found.onSelect());
  };
  expect(named(act1)).toBeDefined();
  await comment();
  expect(named("Done")).toBeDefined();
  expect(named(act1)).toBeUndefined();
  await press("Done");
  expect(named(act1)).toBeDefined();
  await act(async () => frame.actions().lead?.onSelect());
  expect(frame.actions().dock?.label).toBe("Stop trying it");
  expect(named(act1)).toBeUndefined();
  await act(async () => void frame.back());
  expect(named(act1)).toBeDefined();
});
