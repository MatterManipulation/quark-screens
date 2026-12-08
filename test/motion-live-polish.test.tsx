// @vitest-environment jsdom
// Live Motion polish: canvas layers take their box from layout (fill, stretch, pins), a canvas
// with a press link presses in Try it, the pool plays ten at once and hands a freed slot back to
// an evicted canvas, the board rests behind Try it, and Restart arrives afresh on the start screen.
import { act, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { DesignFile, Motion, Node } from "../src/model/types.js";
import { Art, type Play } from "../ui/art/Art.js";
import { MotionCanvas } from "../ui/art/MotionCanvas.js";
import { MAX_LIVE_MOTIONS, MotionPool } from "../ui/art/motion-pool.js";
import { Board } from "../ui/editor/Board.js";
import { useArrivalKey } from "../ui/play/arrival.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    unobserve() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, {
    ResizeObserver: Quiet,
    IntersectionObserver: Quiet,
    FontFace: Quiet,
  });
  Object.defineProperty(document, "fonts", {
    value: { add() {}, ready: Promise.resolve() },
    configurable: true,
  });
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
});

const glow: Motion = {
  name: "Glow",
  code: "export default function mount() { return { frame() {} }; }",
  tokens: [],
  params: {},
};

function fileWith(children: Node[]): DesignFile {
  return {
    format: 2,
    tokens: { modes: ["light"], set: {} },
    motions: { glow },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          {
            id: "s",
            name: "Start",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: { id: "root", type: "frame", children },
          },
        ],
      },
    ],
  };
}

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function draw(element: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

const nothing = () => undefined;
const liveFrames = (el: HTMLElement) => el.querySelectorAll("canvas[data-motion-live]").length;

function drawArt(file: DesignFile, play?: Play) {
  const el = draw(
    <Art
      file={file}
      screen={file.pages[0]?.screens[0] as never}
      mode="light"
      assetUrl={nothing}
      {...(play && { play })}
    />,
  );
  return (id: string) => el.querySelector(`[data-layer="${id}"]`) as HTMLElement;
}

describe("a canvas layer takes its box from layout", () => {
  test("fill stretches across and grows along; no 160×160 is stamped over it", () => {
    const layer = drawArt(
      fileWith([{ id: "hero", type: "canvas", motion: "glow", w: "fill", h: "fill" }]),
    )("hero");
    expect(layer.style.width).toBe("");
    expect(layer.style.height).toBe("");
    expect(layer.style.alignSelf).toBe("stretch");
    expect(layer.style.flexGrow).toBe("1");
  });

  test("pinned to every edge it spans the screen", () => {
    const layer = drawArt(
      fileWith([
        { id: "bleed", type: "canvas", motion: "glow", left: 0, right: 0, top: 0, bottom: 0 },
      ]),
    )("bleed");
    expect(layer.style.position).toBe("absolute");
    expect(layer.style.width).toBe("");
    expect(layer.style.height).toBe("");
    expect(layer.style.left).toBe("0px");
    expect(layer.style.right).toBe("0px");
  });

  test("a set size or none keeps its pixels", () => {
    const layer = drawArt(
      fileWith([
        { id: "sized", type: "canvas", motion: "glow", w: 200, h: 120 },
        { id: "plain", type: "canvas", motion: "glow" },
      ]),
    );
    expect([layer("sized").style.width, layer("sized").style.height]).toEqual(["200px", "120px"]);
    expect([layer("plain").style.width, layer("plain").style.height]).toEqual(["160px", "160px"]);
  });
});

test("a canvas with a press link presses in Try it, by click and by key", () => {
  const pressed: string[] = [];
  const layer = drawArt(
    fileWith([{ id: "nucleus", type: "canvas", motion: "glow", name: "Nucleus" }]),
    {
      pressable: new Set(["nucleus"]),
      onPress: (id) => pressed.push(id),
      values: {},
      onType: nothing,
    },
  )("nucleus");
  expect(layer.getAttribute("role")).toBe("button");
  expect(layer.getAttribute("aria-label")).toBe("Nucleus");
  expect(layer.tabIndex).toBe(0);
  expect(layer.hasAttribute("data-pressable")).toBe(true);
  expect(layer.style.cursor).toBe("pointer");
  act(() => layer.click());
  act(() => {
    layer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(pressed).toEqual(["nucleus", "nucleus"]);
});

describe("the live motion pool", () => {
  test("plays ten at once: four motions in both modes fit", () => {
    expect(MAX_LIVE_MOTIONS).toBe(10);
    const pool = new MotionPool();
    for (let i = 0; i < 8; i++) pool.acquire(`card-${i}`, nothing);
    expect(pool.activeCount).toBe(8);
    pool.dispose();
  });

  test("a freed slot goes back to the most recently evicted canvas still waiting", () => {
    const pool = new MotionPool({ maxLive: 2 });
    const log: string[] = [];
    const slot = (id: string) =>
      pool.acquire(
        id,
        () => log.push(`evict ${id}`),
        () => log.push(`promote ${id}`),
      );
    slot("a");
    slot("b");
    slot("c");
    slot("d");
    expect(log).toEqual(["evict a", "evict b"]);
    pool.release("d");
    expect(log.at(-1)).toBe("promote b");
    expect(pool.activeIds()).toEqual(["c", "b"]);
    // A waiting canvas that goes away is not promoted later.
    pool.release("a");
    pool.release("c");
    expect(log.at(-1)).toBe("promote b");
    expect(pool.activeIds()).toEqual(["b"]);
    pool.dispose();
  });

  test("a slot taken without a promotion callback is not brought back", () => {
    const pool = new MotionPool({ maxLive: 1 });
    pool.acquire("a", nothing);
    pool.acquire("b", nothing);
    pool.release("b");
    expect(pool.activeCount).toBe(0);
    pool.dispose();
  });

  test("an evicted canvas plays again once another stops", () => {
    const pool = new MotionPool({ maxLive: 1 });
    const canvas = (id: string, active: boolean) => (
      <MotionCanvas
        key={id}
        motionId={id}
        motion={glow}
        width={80}
        height={80}
        mode="light"
        light
        tokens={{}}
        params={{}}
        active={active}
        pool={pool}
      />
    );
    const el = draw(<div>{[canvas("one", true)]}</div>);
    expect(liveFrames(el)).toBe(1);
    act(() => root?.render(<div>{[canvas("one", true), canvas("two", true)]}</div>));
    expect(liveFrames(el)).toBe(1);
    expect(el.querySelector('[data-motion-id="two"] canvas[data-motion-live]')).not.toBeNull();
    act(() => root?.render(<div>{[canvas("one", true), canvas("two", false)]}</div>));
    expect(liveFrames(el)).toBe(1);
    expect(el.querySelector('[data-motion-id="one"] canvas[data-motion-live]')).not.toBeNull();
    pool.dispose();
  });
});

test("the board behind Try it holds no live motion workers", () => {
  const doc = fileWith([{ id: "hero", type: "canvas", motion: "glow" }]);
  const board = (paused: boolean) => (
    <Board
      ref={createRef()}
      doc={doc}
      page={doc.pages[0] as DesignFile["pages"][number]}
      mode="light"
      assetUrl={nothing}
      screen="s"
      selected={new Set()}
      states={{}}
      onScreen={nothing}
      onLayer={nothing}
      onPickAt={nothing}
      onMove={nothing}
      onApply={nothing}
      paused={paused}
    />
  );
  const el = draw(board(false));
  expect(liveFrames(el)).toBe(1);
  act(() => root?.render(board(true)));
  expect(liveFrames(el)).toBe(0);
});

test("Restart on the start screen arrives afresh; a state change on it does not", () => {
  const keys: (string | undefined)[] = [];
  function Probe(props: { readonly step: string; readonly restarts: number }) {
    keys.push(useArrivalKey("start", props.step, props.restarts));
    return null;
  }
  draw(<Probe step="start#1" restarts={0} />);
  act(() => root?.render(<Probe step="start:open#2" restarts={0} />));
  act(() => root?.render(<Probe step="start#3" restarts={1} />));
  expect(keys).toEqual(["start#1", "start#1", "start#3"]);
});
