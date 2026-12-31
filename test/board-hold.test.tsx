// @vitest-environment jsdom
// The board keeps what it fitted: a picked screen stays in view when the window snaps to
// half width, until the person pans or zooms. On a phone, a drag that starts on the comment
// layer is that layer's: it never swipes to the next screen.
import { readFileSync } from "node:fs";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Board, type BoardHandle } from "../ui/editor/Board.js";
import { anyInView, refitArea } from "../ui/editor/board-view.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const room = { w: 1600, h: 1000 };
const watchers: (() => void)[] = [];
beforeAll(() => {
  class Watch {
    constructor(private readonly said: () => void) {}
    observe() {
      watchers.push(this.said);
    }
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
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
  const sized = (side: "w" | "h") =>
    function (this: HTMLElement) {
      return this.classList.contains("screens-board") ? room[side] : 0;
    };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { get: sized("w") });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { get: sized("h") });
});

const screen = (id: string, x: number): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x,
  y: 0,
  root: { id: "root", type: "frame", children: [] },
});
const page = { id: "p1", name: "Flows", screens: [screen("welcome", 0), screen("done", 2400)] };
const file: DesignFile = { format: 2, tokens: { modes: ["light"], set: {} }, pages: [page] };

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  watchers.length = 0;
  room.w = 1600;
  room.h = 1000;
});

/** A board, or `again`, one drawn before, with other props. */
function draw(
  extra: Partial<Parameters<typeof Board>[0]> = {},
  again?: ReturnType<typeof createRef<BoardHandle>>,
) {
  const ref = again ?? createRef<BoardHandle>();
  if (!again) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const nothing = () => undefined;
  act(() =>
    root?.render(
      <Board
        ref={ref}
        doc={file}
        page={page}
        mode="light"
        assetUrl={nothing}
        screen={undefined}
        selected={new Set()}
        states={{}}
        onScreen={nothing}
        onLayer={nothing}
        onPickAt={nothing}
        onMove={nothing}
        onApply={nothing}
        {...extra}
      />,
    ),
  );
  return ref;
}

/** The world's camera, read from its transform. */
function camera() {
  const world = host?.querySelector<HTMLElement>(".screens-world");
  const [x, y, zoom] = (world?.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
  return { x: x ?? 0, y: y ?? 0, zoom: zoom ?? 1 };
}
/** Where a screen's middle is drawn in the room, across. */
const middleOf = (item: Screen) => {
  const { x, zoom } = camera();
  return x + (item.x + item.w / 2) * zoom;
};
const resize = (w: number) =>
  act(() => {
    room.w = w;
    for (const said of watchers) said();
  });

describe("the board keeps what it fitted", () => {
  test("old Versions stay where the person put them, unless one has nothing there", () => {
    const [welcome, done] = page.screens as [Screen, Screen];
    const board = draw({ still: true });
    const shows = (...screens: Screen[]) =>
      draw({ still: true, page: { ...page, screens } }, board);
    act(() => board.current?.goTo("done"));
    act(() => board.current?.zoomBy(1.5));
    const moved = camera();

    shows({ ...done, y: 40 }, welcome);
    expect(camera()).toEqual(moved);

    shows(welcome);
    expect(middleOf(welcome)).toBeCloseTo(800, 0);
  });

  /** Moves the view by hand, as a wheel or two fingers do. */
  const pan = (across: number) =>
    act(() => {
      const wheel = new WheelEvent("wheel", { deltaX: across, bubbles: true, cancelable: true });
      host?.querySelector(".screens-board")?.dispatchEvent(wheel);
    });

  test("a Version of the same size is fitted when every screen was panned out of view", () => {
    const board = draw({ still: true });
    const step = () =>
      draw({ still: true, page: { ...page, screens: page.screens.map((s) => ({ ...s })) } }, board);
    const fitted = camera();
    pan(99_999);
    expect(camera()).not.toEqual(fitted);
    step();
    expect(camera()).toEqual(fitted);

    // In view again by hand, the view is the person's: neither a step nor a resize moves it.
    pan(200);
    const moved = camera();
    step();
    resize(700);
    expect(camera()).toEqual(moved);
  });

  test("a screen's extra widths are in view too: a step stays on them", () => {
    const [welcome] = page.screens as [Screen];
    const wide = { ...welcome, widths: [1280] };
    // Zoom 1, the screen's own width off to the left and its extra width across the room.
    const view = { x: -welcome.w - 10, y: 0, zoom: 1 };
    expect(anyInView([wide], view, 800, 600)).toBe(true);
    expect(anyInView([welcome], view, 800, 600)).toBe(false);
  });

  test("a picked screen is fitted again when the window snaps to half width", () => {
    const board = draw();
    const done = page.screens[1] as Screen;
    act(() => board.current?.goTo("done"));
    expect(middleOf(done)).toBeCloseTo(800, 0);
    resize(700);
    expect(middleOf(done)).toBeCloseTo(350, 0);
  });

  test("a person's own zoom ends the hold: the view stays where they put it", () => {
    const board = draw();
    const done = page.screens[1] as Screen;
    act(() => board.current?.goTo("done"));
    act(() => board.current?.zoomBy(1.2));
    const before = camera();
    resize(700);
    expect(camera()).toEqual(before);
    expect(middleOf(done)).not.toBeCloseTo(350, 0);
  });

  test("what to fit again: the page, the held screen, or nothing once it has gone", () => {
    expect(refitArea({ kind: "page" }, page.screens)).toEqual({
      area: { x: 0, y: -30, w: 2790, h: 874 },
      most: 1,
    });
    expect(refitArea({ kind: "screen", id: "done", most: 0.6 }, page.screens)).toEqual({
      area: { x: 2400, y: -30, w: 390, h: 874 },
      most: 0.6,
    });
    expect(refitArea({ kind: "screen", id: "gone", most: 1 }, page.screens)).toBeUndefined();
    expect(refitArea(undefined, page.screens)).toBeUndefined();
  });

  test("replacing a held phone screen with desktop screens refits the page", () => {
    const board = draw();
    act(() => board.current?.goTo("done"));
    const desktop: Screen = {
      id: "stage",
      name: "Stage",
      w: 1440,
      h: 900,
      x: 0,
      y: 0,
      root: { id: "root", type: "frame", children: [] },
    };
    const nextPage = { ...page, screens: [desktop] };
    const nextFile = { ...file, pages: [nextPage] };
    const nothing = () => undefined;
    act(() =>
      root?.render(
        <Board
          ref={board}
          doc={nextFile}
          page={nextPage}
          mode="light"
          assetUrl={nothing}
          screen={undefined}
          selected={new Set()}
          states={{}}
          onScreen={nothing}
          onLayer={nothing}
          onPickAt={nothing}
          onMove={nothing}
          onApply={nothing}
        />,
      ),
    );
    expect(middleOf(desktop)).toBeCloseTo(800, 0);
  });

  test("adding a screen after manual zoom keeps the person's camera", () => {
    const board = draw();
    act(() => board.current?.zoomBy(1.2));
    const before = camera();
    const extra: Screen = {
      id: "third",
      name: "Third",
      w: 1440,
      h: 900,
      x: 3200,
      y: 0,
      root: { id: "root", type: "frame", children: [] },
    };
    const nextPage = { ...page, screens: [...page.screens, extra] };
    const nextFile = { ...file, pages: [nextPage] };
    const nothing = () => undefined;
    act(() =>
      root?.render(
        <Board
          ref={board}
          doc={nextFile}
          page={nextPage}
          mode="light"
          assetUrl={nothing}
          screen={undefined}
          selected={new Set()}
          states={{}}
          onScreen={nothing}
          onLayer={nothing}
          onPickAt={nothing}
          onMove={nothing}
          onApply={nothing}
        />,
      ),
    );
    expect(camera()).toEqual(before);
  });
});

describe("a phone's swipe and the comment layer", () => {
  function gesture(target: Element, from: number, to: number) {
    const fire = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 400, button: 0 });
      Object.defineProperty(event, "isPrimary", { value: true });
      Object.defineProperty(event, "pointerId", { value: 1 });
      target.dispatchEvent(event);
    };
    act(() => {
      fire("pointerdown", from);
      fire("pointerup", to);
    });
  }
  const pins = () => <div className="screens-pins" />;

  test("dragging a region on the comment layer never swipes to the next screen", () => {
    const onSwipe = vi.fn();
    draw({ single: { onSwipe }, commenting: true, pins, screen: "welcome" });
    const layer = host?.querySelector(".screens-pins") as Element;
    gesture(layer, 300, 120);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  test("on a phone, a finger's way across a screen is the swipe's, save where a frame scrolls sideways", () => {
    const sheet = document.createElement("style");
    sheet.textContent = readFileSync("ui/editor/editor.css", "utf8");
    document.head.append(sheet);
    const rules = [...(sheet.sheet?.cssRules ?? [])].filter(
      (rule): rule is CSSStyleRule =>
        "style" in rule &&
        (rule as CSSStyleRule).style.getPropertyValue("touch-action") === "pan-y",
    );
    const upAndDown = () =>
      [...(host?.querySelectorAll(".screens-art [data-layer]") ?? [])]
        .filter((layer) => rules.some((rule) => layer.matches(rule.selectorText)))
        .map((layer) => layer.getAttribute("data-layer"));
    const list: Screen = {
      ...screen("list", 0),
      root: {
        id: "root",
        type: "frame",
        children: [
          { id: "rows", type: "frame", scroll: true, children: [{ id: "one", type: "frame" }] },
          { id: "chips", type: "frame", dir: "row", scroll: true, children: [] },
        ],
      },
    };
    const shown = { ...page, screens: [list] };
    const on = { doc: { ...file, pages: [shown] }, page: shown, screen: "list" };
    draw({ ...on, single: { onSwipe: () => {} } });
    expect(upAndDown()).toEqual(["root", "rows"]);
    act(() => root?.unmount());
    host?.remove();
    draw(on);
    expect(upAndDown()).toEqual([]);
    sheet.remove();
  });

  test("off Comment, the same drag across the screen still swipes", () => {
    const onSwipe = vi.fn();
    draw({ single: { onSwipe }, commenting: false, pins, screen: "welcome" });
    const layer = host?.querySelector(".screens-pins") as Element;
    gesture(layer, 300, 120);
    expect(onSwipe).toHaveBeenCalledWith(1);
  });
});
