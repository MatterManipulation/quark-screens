// @vitest-environment jsdom
// An agent's first picture places its scrolls once the fonts are in: the browser moves a
// scrolled frame as its words grow, and that must not pass for the person's own scrolling.
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Node, Screen } from "../src/model/types.js";
import { Capture } from "../src/service.js";
import { CaptureController } from "../ui/art/capture.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom lays nothing out: a page 500 px high whose content is as long as its fonts make it.
const view = 500;
const page = { content: 0, field: 0 };
const placed = vi.hoisted(() => ({ at: [] as number[], arrive: () => {} }));

vi.mock("../ui/art/raster.js", async (original) => ({
  ...(await original<typeof import("../ui/art/raster.js")>()),
  // The last thing waited for before a picture is measured: the fonts are in by now.
  settlePictures: async () => placed.arrive(),
  freeze: async (surface: HTMLElement) => {
    placed.at.push(surface.querySelector<HTMLElement>("[data-root]")?.scrollTop ?? -1);
    throw new Error("far enough");
  },
}));

const isRoot = (element: Element) => element.hasAttribute("data-root");
const own = {
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight"),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"),
  offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight"),
  rect: Element.prototype.getBoundingClientRect,
};

beforeEach(() => {
  const height = (read: (element: Element) => number) => ({
    configurable: true,
    get(this: Element) {
      return read(this);
    },
  });
  Object.defineProperties(Element.prototype, {
    scrollHeight: height((element) => (isRoot(element) ? page.content : 0)),
    clientHeight: height((element) => (isRoot(element) ? view : 0)),
  });
  Object.defineProperty(
    HTMLElement.prototype,
    "offsetHeight",
    height((element) => (isRoot(element) ? view : 0)),
  );
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (isRoot(this)) return new DOMRect(0, 0, 390, view);
    const root = this.closest<HTMLElement>("[data-root]");
    if (this.getAttribute("data-layer") === "name" && root)
      return new DOMRect(0, page.field - root.scrollTop, 390, 40);
    return new DOMRect();
  };
  Object.defineProperty(document, "fonts", {
    value: { ready: Promise.resolve() },
    configurable: true,
  });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.DOMRect ??= class {
    constructor(
      readonly x = 0,
      readonly y = 0,
      readonly width = 0,
      readonly height = 0,
    ) {}
    get top() {
      return this.y;
    }
    get bottom() {
      return this.y + this.height;
    }
  } as unknown as typeof DOMRect;
});

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  for (const key of ["scrollHeight", "clientHeight"] as const)
    if (own[key]) Object.defineProperty(Element.prototype, key, own[key]);
  if (own.offsetHeight)
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", own.offsetHeight);
  Element.prototype.getBoundingClientRect = own.rect;
  Reflect.deleteProperty(document, "fonts");
});

/** Where the page is scrolled to in the picture, its fonts arriving after it was drawn. */
async function pictured(root: Partial<Node>, state?: string): Promise<number> {
  const screen: Screen = {
    id: "s",
    name: "S",
    w: 390,
    h: view,
    x: 0,
    y: 0,
    root: { id: "root", type: "frame", children: [{ id: "name", type: "field" }], ...root },
    states: [{ id: "typing", name: "Typing", keyboard: "name", delta: {} }],
  };
  const file = {
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [{ id: "p", name: "P", screens: [screen] }],
  };
  Object.assign(page, { content: 1000, field: 700 });
  placed.at = [];
  const host = document.createElement("div");
  document.body.append(host);
  placed.arrive = () => {
    // Each line above grew: the browser keeps the words in view where they were.
    Object.assign(page, { content: 1400, field: 980 });
    const drawn = host.querySelector<HTMLElement>("[data-root]");
    if (drawn?.scrollTop) drawn.scrollTop += 21;
  };
  const run = testWindowPort();
  run.set(Capture.pending, {
    job: JSON.stringify({
      id: "j",
      file,
      cases: [{ screen: "s", state, mode: "light" }],
      assets: "/a",
    }),
  });
  const window = run.window(
    <Suspense>
      <CaptureController client={testClient({ fileUrl: (path: string) => path })} />
    </Suspense>,
    {} as never,
  );
  const drawing = createRoot(host);
  unmount = () => {
    act(() => drawing.unmount());
    host.remove();
  };
  await act(async () => drawing.render(window.element));
  await vi.waitFor(() => expect(placed.at).toHaveLength(1));
  return placed.at[0] as number;
}

test("a frame shown scrolled is where it asks once the fonts are in", async () => {
  expect(await pictured({ scroll: 100 })).toBe(100);
});

test("a frame shown at its end is at the end its fonts give it", async () => {
  expect(await pictured({ scroll: "end" })).toBe(900);
});

test("the keyboard's field is kept above it where the fonts put it", async () => {
  // The field's lower edge (980 + 40) and 16 px of air, at the bottom of a 500 px page.
  expect(await pictured({ scroll: true }, "typing")).toBe(536);
});
