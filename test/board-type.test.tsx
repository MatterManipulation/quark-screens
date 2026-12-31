// @vitest-environment jsdom
// Double-click words on the board to type them in place, whatever was picked before: the
// press that may become a drag must not take the click from the words under it.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { Board } from "../ui/editor/Board.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Who holds the pointer: a browser sends a held pointer's click there, not to what is under it. */
let holder: Element | undefined;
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
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
  // Nothing is laid out here: a dragged layer is always over the screen's own frame.
  Object.assign(document, {
    elementsFromPoint: () => [...document.querySelectorAll('[data-layer="root"]')],
  });
  Object.assign(Element.prototype, {
    setPointerCapture(this: Element) {
      holder = this;
    },
  });
});

const text = (id: string, words: string): Node => ({ id, type: "text", text: words });
const home: Screen = {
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
      text("title", "Good morning"),
      {
        id: "card",
        type: "frame",
        children: [text("line", "Water the fern"), text("when", "Now")],
      },
      { id: "chip", type: "instance", of: "chip" },
    ],
  },
};
const page = { id: "p1", name: "Flows", screens: [home] };
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  components: {
    chip: {
      name: "Chip",
      root: { id: "base", type: "frame", children: [text("label", "Fern"), text("count", "2")] },
    },
  },
  pages: [page],
};

let root: Root | undefined;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  holder = undefined;
});

function draw(extra: Partial<Parameters<typeof Board>[0]> = {}, picked: readonly string[] = []) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const onApply = vi.fn();
  const now = { layers: [] as string[] };
  function Editor() {
    const [screen, setScreen] = useState<string | undefined>("home");
    const [layers, setLayers] = useState<ReadonlySet<string>>(new Set(picked));
    now.layers = [...layers];
    const nothing = () => undefined;
    return (
      <Board
        doc={file}
        page={page}
        mode="light"
        assetUrl={nothing}
        screen={screen}
        selected={layers}
        states={{}}
        onScreen={(id) => {
          setScreen(id);
          setLayers(new Set());
        }}
        onLayer={(id, layer) => {
          setScreen(id);
          setLayers(new Set([layer]));
        }}
        onPickAt={nothing}
        onMove={nothing}
        onApply={onApply}
        {...extra}
      />
    );
  }
  act(() => root?.render(<Editor />));
  return { onApply, picked: () => now.layers };
}

const at = (layer: string) => {
  const found = host.querySelector(`[data-layer="${layer}"]`);
  if (!found) throw new Error(`No layer ${layer}`);
  return found;
};
const send = (target: Element, type: string, x = 0, buttons = type === "pointerup" ? 0 : 1) =>
  act(() => {
    const init = { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: 0 };
    target.dispatchEvent(
      Object.assign(new MouseEvent(type, init), { isPrimary: true, pointerId: 1 }),
    );
  });
/** A press on a layer and its click, moved `by` px meanwhile, as a browser tells it. */
function click(layer: string, by = 0) {
  holder = undefined;
  send(at(layer), "pointerdown");
  if (by) send(holder ?? at(layer), "pointermove", by);
  const target = holder ?? at(layer);
  send(target, "pointerup", by);
  send(target, "click", by);
  return target;
}
function doubleClick(layer: string) {
  click(layer);
  send(click(layer), "dblclick");
}
const typing = () => host.querySelector<HTMLTextAreaElement>(".screens-type-in-place")?.value;

test("double-clicking words that aren't picked types them in place", () => {
  const board = draw();
  doubleClick("title");
  expect(typing()).toBe("Good morning");
  expect(board.picked()).toEqual(["title"]);
});

test("words already picked, or beside a picked layer, open too", () => {
  draw({}, ["title"]);
  doubleClick("title");
  expect(typing()).toBe("Good morning");
  act(() => root?.unmount());
  draw({}, ["card"]);
  doubleClick("title");
  expect(typing()).toBe("Good morning");
});

test("a click on the picked layer keeps it picked", () => {
  const board = draw({}, ["title"]);
  click("title");
  expect(board.picked()).toEqual(["title"]);
});

test("words in a group or a component's instance: one double-click goes in and types", () => {
  const board = draw();
  doubleClick("line");
  expect(board.picked()).toEqual(["line"]);
  expect(typing()).toBe("Water the fern");
  act(() => root?.unmount());
  const other = draw();
  doubleClick("chip/label");
  expect(other.picked()).toEqual(["chip/label"]);
  expect(typing()).toBe("Fern");
});

test("a drag still ends without picking, and the next click picks", () => {
  const board = draw({}, ["card"]);
  click("line", 40);
  expect(board.picked()).toEqual(["card"]);
  expect(typing()).toBeUndefined();
  click("title");
  expect(board.picked()).toEqual(["title"]);
});

test("a drop that redraws the layer, so no click follows, leaves the next click alone", () => {
  const board = draw({}, ["card"]);
  send(at("line"), "pointerdown");
  send(at("line"), "pointermove", 40);
  send(at("line"), "pointerup", 40);
  click("title");
  expect(board.picked()).toEqual(["title"]);
});

/** An agent takes a pressed layer away: a browser lets go of a pointer its element held. */
function takeAway(layer: string) {
  const gone = at(layer);
  gone.remove();
  if (holder === gone) holder = undefined;
}
const board = () => host.querySelector(".screens-board") as Element;
const dragLine = () => host.querySelector(".screens-drop-line");

test("a drag whose pressed words an agent takes away still ends where it is let go", () => {
  const drawn = draw({}, ["card"]);
  send(at("line"), "pointerdown");
  send(at("line"), "pointermove", 40);
  takeAway("line");
  // Let go outside the board: only what holds the pointer hears of it.
  send(holder ?? document.body, "pointerup", 900);
  drawn.onApply.mockClear();
  send(at("title"), "pointermove", 80, 0);
  expect(dragLine()).toBeNull();
  click("title");
  expect(drawn.onApply).not.toHaveBeenCalled();
  expect(drawn.picked()).toEqual(["title"]);
});

test("a press whose words go before it becomes a drag is over once let go", () => {
  const drawn = draw({}, ["card"]);
  send(at("line"), "pointerdown");
  takeAway("line");
  send(holder ?? document.body, "pointerup", 900);
  send(at("title"), "pointermove", 80, 0);
  expect(holder).toBeUndefined();
  expect(dragLine()).toBeNull();
  click("title");
  expect(drawn.onApply).not.toHaveBeenCalled();
  expect(drawn.picked()).toEqual(["title"]);
});

test("a press let go unheard is no part of the next touch", () => {
  const drawn = draw({}, ["card"]);
  send(at("line"), "pointerdown");
  takeAway("line");
  send(holder ?? document.body, "pointerup", 900);
  // A finger never hovers: its next event is a press, here a pan on the bare board.
  send(board(), "pointerdown", 500);
  send(holder ?? board(), "pointermove", 560);
  expect(dragLine()).toBeNull();
  send(holder ?? board(), "pointerup", 560);
  expect(drawn.onApply).not.toHaveBeenCalled();
});

test("Inspect picks the words and types nothing; a saved Version does neither", () => {
  const board = draw({ inspect: true });
  doubleClick("title");
  expect(board.picked()).toEqual(["title"]);
  expect(typing()).toBeUndefined();
  act(() => root?.unmount());
  const still = draw({ still: true });
  doubleClick("title");
  expect(still.picked()).toEqual([]);
  expect(typing()).toBeUndefined();
});

test("on a phone's board a double tap types, and a swipe steps without picking", () => {
  const onSwipe = vi.fn();
  const board = draw({ single: { onSwipe } });
  click("title", -80);
  expect(onSwipe).toHaveBeenCalledWith(1);
  expect(board.picked()).toEqual([]);
  doubleClick("title");
  expect(typing()).toBe("Good morning");
});
