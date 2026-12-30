// @vitest-environment jsdom
// The hand's list of designs: a cover follows its file only while it is near and the list shows,
// until it is drawn; it keeps none of it once left, and asks no other computer for its pictures.
import { testClient, testFrame, testWindowPort } from "@matter/testing";
import { SidebarLayout, useSidebar } from "@matter/ui";
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DesignFile } from "../src/model/types.js";
import { type FileSummary, Library } from "../src/service.js";
import { Cover } from "../ui/phone/Cover.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Says whether the cover is near the page's sight, as the page's own observer would. */
let near: (is: boolean) => Promise<void>;
beforeEach(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal("ResizeObserver", Quiet);
  vi.stubGlobal("FontFace", Quiet);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "IntersectionObserver",
    class extends Quiet {
      constructor(seen: (entries: readonly { isIntersecting: boolean }[]) => void) {
        super();
        near = (isIntersecting) => act(async () => seen([{ isIntersecting }]));
      }
    },
  );
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const summary = (rev: number): FileSummary => ({
  id: "f1",
  title: "Sprout",
  rev,
  pages: 1,
  screens: 1,
  components: 0,
  tokens: 0,
  updated: rev,
});
const doc = (words: string): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  assets: { leaf: { name: "leaf.png", type: "image/png", bytes: 10, w: 10, h: 10 } },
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
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "words", type: "text", text: words },
              { id: "leaf", type: "image", src: "leaf", w: 10, h: 10 },
            ],
          },
        },
      ],
    },
  ],
});

async function list(own = true) {
  const run = testWindowPort();
  const keep = (rev: number, words: string) =>
    run.set(
      Library.file,
      {
        id: "f1",
        title: "Sprout",
        rev,
        doc: JSON.stringify(doc(words)),
        touched: true,
        proposals: [],
      },
      { file: "f1" },
    );
  keep(1, "First words");
  const asked: string[] = [];
  const client = testClient({
    fileUrl: (path: string) => {
      asked.push(path);
      return path;
    },
  });
  const frame = testFrame({ hand: true });
  let toDesign = () => {};
  function Listed({ rev }: { readonly rev: number }) {
    toDesign = useSidebar().picked;
    return (
      <Cover
        file={summary(rev)}
        active={false}
        assets="/assets"
        client={own ? client : undefined}
        groups={undefined}
        onOpen={() => {}}
        onMenu={() => {}}
      />
    );
  }
  const node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  const show = (rev: number) =>
    act(async () =>
      root?.render(
        run.window(
          frame.wrap(
            <Suspense>
              <SidebarLayout sidebar={<Listed rev={rev} />}>
                <div />
              </SidebarLayout>
            </Suspense>,
          ),
        ).element,
      ),
    );
  await show(1);
  return {
    asked,
    show,
    save: (rev: number, words: string) => act(async () => keep(rev, words)),
    open: () => act(async () => toDesign()),
    back: () => act(async () => void frame.back()),
    reads: () => run.follows.filter((each) => each.member === "file").length,
    following: () => run.following(Library.file).length,
    drawn: () => node.querySelector(".screens-cover-picture")?.textContent ?? "",
  };
}

test("a cover near sight is drawn, then follows its file no more until it changes", async () => {
  const { show, save, reads, following, drawn } = await list();
  expect(reads()).toBe(0);
  await near(true);
  await vi.waitFor(() => expect(following()).toBe(0));
  expect([reads(), drawn()]).toEqual([1, "First words"]);
  await save(2, "Second words");
  await show(2);
  await vi.waitFor(() => expect(following()).toBe(0));
  expect([reads(), drawn()]).toEqual([2, "Second words"]);
});

test("behind an open design a cover reads nothing at a save, and shows it on the way back", async () => {
  const { show, save, open, back, reads, drawn } = await list();
  await near(true);
  await open();
  await save(2, "Second words");
  await show(2);
  expect([reads(), drawn()]).toEqual([1, "First words"]);
  await back();
  expect([reads(), drawn()]).toEqual([2, "Second words"]);
});

test("a cover left far behind keeps nothing, and is read again as it comes near", async () => {
  const { reads, drawn } = await list();
  await near(true);
  await near(false);
  expect(drawn()).toBe("");
  await near(true);
  expect([reads(), drawn()]).toEqual([2, "First words"]);
});

test("another computer's design is drawn without asking this one for its pictures", async () => {
  const mine = await list();
  await near(true);
  expect(mine.asked.length).toBeGreaterThan(0);
  await act(async () => root?.unmount());
  const theirs = await list(false);
  await near(true);
  expect([theirs.drawn(), theirs.asked]).toEqual(["First words", []]);
});
