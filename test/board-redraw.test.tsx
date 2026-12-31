// @vitest-environment jsdom
// One edit redraws only what it changed: another screen's edit leaves a board screen as it was,
// while a token, a component or the screen beneath a sheet redraws every screen that shows it.
// The live drag still draws the layer where the hand is, and what is kept is checked whole.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { applyOps } from "../src/model/edit.js";
import type { Op } from "../src/model/op-types.js";
import type { DesignFile, Page, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { type ArtProps, sameArtProps } from "../ui/art/Art.js";
import { Board } from "../ui/editor/Board.js";

// Each time Art draws a screen's layers, by screen. Only Art's own calls count: the board's
// arrows also expand screens (routes' linksAt) to find links, and that draws nothing.
const drawn = vi.hoisted(() => [] as string[]);
vi.mock("../src/model/widths.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/model/widths.js")>();
  return {
    ...real,
    shownAt: (...args: Parameters<typeof real.shownAt>) => {
      if (new Error().stack?.includes("/ui/art/Art.tsx")) drawn.push(args[1].id);
      return real.shownAt(...args);
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Watch {
    observe() {}
    disconnect() {}
  }
  class Quiet {
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { ResizeObserver: Watch, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
  Object.assign(HTMLElement.prototype, { setPointerCapture() {}, releasePointerCapture() {} });
  const sized = (size: number) =>
    function (this: HTMLElement) {
      return this.classList.contains("screens-board") ? size : 0;
    };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { get: sized(1600) });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { get: sized(1000) });
});

const screen = (id: string, x: number, extra: Partial<Screen> = {}): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    fill: "{color.ground}",
    children: [
      { id: "title", type: "text", text: `Hello ${id}` },
      { id: "badge", type: "frame", w: 40, h: 40, left: 10, top: 10 },
    ],
  },
  ...extra,
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: { "color.ground": { type: "color", value: "#ffffff" } } },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [screen("welcome", 0), screen("pairing", 600), screen("done", 1200)],
    },
  ],
};

const edited = (from: DesignFile, ops: readonly Op[]) => {
  const result = applyOps(from, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
};
const pageOf = (doc: DesignFile) => doc.pages[0] as Page;
/** Which screens drew since the board was first drawn. */
const redrawn = () => [...new Set(drawn)].sort();

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  drawn.length = 0;
});

const nothing = () => undefined;
// One picture lookup for the whole run, as the editor keeps it while the pictures stay.
const assetUrl = () => undefined;

function draw(doc: DesignFile, extra: Partial<Parameters<typeof Board>[0]> = {}) {
  const props = {
    page: pageOf(doc),
    mode: "light",
    assetUrl,
    screen: undefined,
    selected: new Set<string>(),
    states: {},
    onScreen: nothing,
    onLayer: nothing,
    onPickAt: nothing,
    onMove: nothing,
    onApply: nothing,
    ...extra,
  };
  const render = (next: DesignFile) =>
    act(() => root?.render(<Board {...props} doc={next} page={pageOf(next)} />));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  render(doc);
  drawn.length = 0;
  return render;
}

describe("an edit redraws what it changed", () => {
  test("a change to one screen leaves the other screens on the board as they were", () => {
    const redraw = draw(file);
    redraw(
      edited(file, [
        { op: "set", screen: "pairing", layers: ["title"], fields: { text: "Pair it" } },
      ]),
    );
    expect(redrawn()).toEqual(["pairing"]);
    expect(host?.textContent).toContain("Pair it");
  });

  test("a token change redraws every screen", () => {
    const redraw = draw(file);
    redraw(
      edited(file, [
        { op: "tokens", set: { "color.ground": { type: "color", value: "#101010" } } },
      ]),
    );
    expect(redrawn()).toEqual(["done", "pairing", "welcome"]);
  });

  test("a component change redraws every screen", () => {
    const redraw = draw(file);
    redraw(
      edited(file, [
        { op: "component", id: "chip", name: "Chip", root: { id: "root", type: "frame" } },
      ]),
    );
    expect(redrawn()).toEqual(["done", "pairing", "welcome"]);
  });

  test("a sheet redraws when the screen beneath it changes", () => {
    const sheet: DesignFile = {
      ...file,
      pages: [
        {
          ...pageOf(file),
          screens: [
            ...pageOf(file).screens,
            screen("menu", 1800, { under: { screen: "welcome" } }),
          ],
        },
      ],
    };
    expect(checkFile(sheet).ok).toBe(true);
    const redraw = draw(sheet);
    redraw(
      edited(sheet, [
        { op: "set", screen: "welcome", layers: ["title"], fields: { text: "Hi again" } },
      ]),
    );
    // Welcome on its own, and the menu with Welcome beneath it.
    expect(redrawn()).toEqual(["menu", "welcome"]);
  });

  test("Art keeps a file whose drawn fields are the same, never another picture lookup", () => {
    const welcome = pageOf(file).screens[0] as Screen;
    const props: ArtProps = { file, screen: welcome, mode: "light", assetUrl };
    const other = edited(file, [
      { op: "set", screen: "done", layers: ["title"], fields: { text: "Done" } },
    ]);
    expect(sameArtProps(props, { ...props, file: other })).toBe(true);
    expect(sameArtProps(props, { ...props, assetUrl: () => undefined })).toBe(false);
    expect(sameArtProps(props, { ...props, file: { ...file, data: {} } })).toBe(false);
    expect(sameArtProps(props, { ...props, state: "busy" })).toBe(false);
  });
});

describe("the live drag", () => {
  test("draws the layer where the hand is, and the drop is applied as one edit", () => {
    const applied: (readonly Op[])[] = [];
    draw(file, {
      screen: "pairing",
      selected: new Set(["badge"]),
      onApply: (ops: readonly Op[]) => {
        applied.push(ops);
        return undefined;
      },
    });
    const badge = host?.querySelector<HTMLElement>('[data-screen="pairing"] [data-layer="badge"]');
    const board = host?.querySelector<HTMLElement>(".screens-board");
    if (!badge || !board) throw new Error("no board");
    const zoom = Number(
      host?.querySelector<HTMLElement>(".screens-world")?.style.transform.match(/-?[\d.]+/g)?.[2] ??
        1,
    );
    const pointer = (type: string, target: HTMLElement, x: number) =>
      act(() => {
        target.dispatchEvent(
          new MouseEvent(type, { bubbles: true, button: 0, buttons: 1, clientX: x, clientY: 100 }),
        );
      });
    pointer("pointerdown", badge, 100);
    pointer("pointermove", board, 100 + 50 * zoom);
    // Only the dragged screen draws on each tick.
    expect(redrawn()).toEqual(["pairing"]);
    const moved = host?.querySelector<HTMLElement>('[data-screen="pairing"] [data-layer="badge"]');
    expect(moved?.style.left).toBe("60px");
    pointer("pointerup", board, 100 + 50 * zoom);
    expect(applied).toEqual([
      [{ op: "set", screen: "pairing", layers: ["badge"], fields: { left: 60, top: 10 } }],
    ]);
  });

  test("the preview skips checking the file; an edit that is kept is still checked", () => {
    const broken: readonly Op[] = [
      { op: "set", screen: "welcome", layers: ["title"], fields: { fill: "{color.missing}" } },
    ];
    expect(applyOps(file, broken).ok).toBe(false);
    const preview = applyOps(file, broken, { validate: false });
    expect(preview.ok).toBe(true);
    // Every other screen keeps its identity, so the board leaves it as it was.
    if (!preview.ok) return;
    expect(pageOf(preview.file).screens[1]).toBe(pageOf(file).screens[1]);
    expect(preview.file.tokens).toBe(file.tokens);
  });
});
