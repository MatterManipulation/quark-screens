// @vitest-environment jsdom
// Board marks and arrows: selection handles and outlines follow a layer moving inside a
// fixed-size screen without re-measuring on pan/zoom, and arrows follow screen drags,
// state changes and zoom while measuring source layers once without zoom.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { Arrows, useArrowPaths } from "../ui/editor/Arrows.js";
import { Board } from "../ui/editor/Board.js";
import { Outline, SelectionHandles } from "../ui/editor/FrameMarks.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let roCreated = 0;
beforeAll(() => {
  class CountingRO {
    constructor(_cb: ResizeObserverCallback) {
      roCreated++;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: CountingRO });
  if (typeof globalThis.CSS === "undefined" || typeof globalThis.CSS.escape !== "function") {
    Object.assign(globalThis, {
      CSS: { escape: (value: string) => value.replace(/([^\w-])/g, "\\$1") },
    });
  }
  if (typeof globalThis.matchMedia !== "function") {
    Object.assign(globalThis, {
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    });
  }
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function rectOf(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON() {
      return {};
    },
  };
}

function makeFrame(
  width: number,
  height: number,
  layers: Record<string, () => DOMRect>,
  onRead?: () => void,
): HTMLDivElement {
  const frame = document.createElement("div");
  const art = document.createElement("div");
  art.className = "screens-art";
  Object.defineProperty(art, "offsetWidth", { value: width, configurable: true });
  art.getBoundingClientRect = () => {
    onRead?.();
    return rectOf(0, 0, width, height);
  };
  for (const [id, read] of Object.entries(layers)) {
    const el = document.createElement("div");
    el.setAttribute("data-layer", id);
    el.getBoundingClientRect = () => {
      onRead?.();
      return read();
    };
    art.append(el);
  }
  frame.append(art);
  return frame;
}

describe("board marks", () => {
  test("selection handles and outline follow a layer that moves inside a fixed-size screen without churning on unchanged renders", () => {
    let reads = 0;
    let cardRect = rectOf(20, 40, 100, 50);
    const frame = makeFrame(1440, 900, { card: () => cardRect }, () => {
      reads++;
    });

    const tree1: Node = { id: "root", type: "frame", children: [{ id: "card", type: "frame" }] };
    const tree2: Node = {
      id: "root",
      type: "frame",
      children: [{ id: "card", type: "frame", w: 160, h: 70 }],
    };

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    const draw = (tree: Node, _tick: number) =>
      act(() =>
        root?.render(
          <>
            <SelectionHandles frame={frame} layer="card" version={tree} onStart={() => {}} />
            <Outline frame={frame} layer="card" version={tree} kind="selected" />
          </>,
        ),
      );

    roCreated = 0;
    draw(tree1, 0);
    const outline = host.querySelector<HTMLElement>(".screens-outline.selected");
    const se = host.querySelector<HTMLElement>('.screens-handle[data-handle="se"]');
    expect(outline?.style.left).toBe("20px");
    expect(outline?.style.top).toBe("40px");
    expect(outline?.style.width).toBe("100px");
    expect(outline?.style.height).toBe("50px");
    expect(se?.style.left).toBe("120px");
    expect(se?.style.top).toBe("90px");
    expect(roCreated).toBe(2);

    // Unrelated re-render (pan/zoom) with the same tree: zero observer churn, zero reflows.
    roCreated = 0;
    reads = 0;
    draw(tree1, 1);
    expect(roCreated).toBe(0);
    expect(reads).toBe(0);

    // Layer moves inside the same fixed-size screen (no ResizeObserver fires on frame).
    cardRect = rectOf(140, 180, 160, 70);
    draw(tree2, 2);
    expect(roCreated).toBe(0);
    expect(outline?.style.left).toBe("140px");
    expect(outline?.style.top).toBe("180px");
    expect(outline?.style.width).toBe("160px");
    expect(outline?.style.height).toBe("70px");
    expect(se?.style.left).toBe("300px");
    expect(se?.style.top).toBe("250px");
  });

  test("a selected layer whose size comes from a token follows a change to that token", () => {
    const pages: DesignFile["pages"] = [
      {
        id: "p1",
        name: "Page",
        screens: [
          {
            id: "s1",
            name: "Home",
            w: 400,
            h: 800,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              children: [{ id: "card", type: "frame", w: "{size.card}", h: 48 }],
            },
          },
        ],
      },
    ];
    const page = pages[0];
    if (!page) throw new Error("missing page");
    const docAt = (cardWidth: number): DesignFile => ({
      format: 2,
      tokens: {
        modes: ["light"],
        set: { "size.card": { type: "dimension", value: cardWidth } },
      },
      pages,
    });

    const origGBCR = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (this instanceof HTMLElement && this.getAttribute("data-layer") === "card") {
        return rectOf(0, 0, Number.parseFloat(this.style.width) || 0, 48);
      }
      return rectOf(0, 0, 0, 0);
    };

    try {
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);

      const states = {};
      const assetUrl = () => undefined;
      const draw = (doc: DesignFile, selected: ReadonlySet<string>) =>
        act(() =>
          root?.render(
            <Board
              doc={doc}
              page={page}
              mode="light"
              assetUrl={assetUrl}
              screen="s1"
              selected={selected}
              states={states}
              onScreen={() => {}}
              onLayer={() => {}}
              onPickAt={() => {}}
              onMove={() => {}}
              onApply={() => undefined}
              paused
            />,
          ),
        );

      const doc1 = docAt(120);
      draw(doc1, new Set());
      draw(doc1, new Set(["card"]));

      const outline = () => host?.querySelector<HTMLElement>(".screens-outline.selected");
      const se = () => host?.querySelector<HTMLElement>('.screens-handle[data-handle="se"]');
      expect(outline()?.style.width).toBe("120px");
      expect(se()?.style.left).toBe("120px");

      // Only the token changes; pages and the screen's tree keep the exact same object identity.
      const doc2 = docAt(240);
      draw(doc2, new Set(["card"]));
      expect(outline()?.style.width).toBe("240px");
      expect(se()?.style.left).toBe("240px");
    } finally {
      Element.prototype.getBoundingClientRect = origGBCR;
    }
  });

  test("a selected layer whose size changes with preview mode follows switching mode", () => {
    const page = {
      id: "p1",
      name: "Page",
      screens: [
        {
          id: "s1",
          name: "Home",
          w: 400,
          h: 800,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame" as const,
            children: [{ id: "card", type: "frame" as const, w: "{size.card}", h: 48 }],
          },
        },
      ],
    };
    const doc: DesignFile = {
      format: 2,
      tokens: {
        modes: ["light", "dark"],
        set: { "size.card": { type: "dimension", modes: { light: 250, dark: 300 } } },
      },
      pages: [page],
    };

    const origGBCR = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (this instanceof HTMLElement && this.getAttribute("data-layer") === "card") {
        return rectOf(0, 0, Number.parseFloat(this.style.width) || 0, 48);
      }
      return rectOf(0, 0, 0, 0);
    };

    try {
      host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);

      const states = {};
      const assetUrl = () => undefined;
      const draw = (mode: string, selected: ReadonlySet<string>) =>
        act(() =>
          root?.render(
            <Board
              doc={doc}
              page={page}
              mode={mode}
              assetUrl={assetUrl}
              screen="s1"
              selected={selected}
              states={states}
              onScreen={() => {}}
              onLayer={() => {}}
              onPickAt={() => {}}
              onMove={() => {}}
              onApply={() => undefined}
              paused
            />,
          ),
        );

      const picked = new Set(["card"]);
      draw("light", new Set());
      draw("light", picked);

      const outline = () => host?.querySelector<HTMLElement>(".screens-outline.selected");
      const se = () => host?.querySelector<HTMLElement>('.screens-handle[data-handle="se"]');
      expect(outline()?.style.width).toBe("250px");
      expect(se()?.style.left).toBe("250px");

      // Only the preview mode changes; doc, page and tree stay the exact same references.
      draw("dark", picked);
      expect(outline()?.style.width).toBe("300px");
      expect(se()?.style.left).toBe("300px");
    } finally {
      Element.prototype.getBoundingClientRect = origGBCR;
    }
  });
});

describe("board arrows", () => {
  const screen = (id: string, name: string, x: number, y: number): Screen => ({
    id,
    name,
    w: 300,
    h: 600,
    x,
    y,
    root: {
      id: "root",
      type: "frame",
      children: id === "a" ? [{ id: "cta", type: "frame" }] : [],
    },
    ...(id === "a" && {
      states: [
        {
          id: "open",
          name: "Open",
          delta: { remove: ["cta"], add: [{ id: "confirm", type: "frame" }] },
        },
      ],
    }),
  });

  const page = {
    id: "p1",
    name: "Flow",
    screens: [screen("a", "First", 0, 0), screen("b", "Second", 500, 0)],
  };

  const doc: DesignFile = {
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [page],
    links: [
      { on: "press", from: { screen: "a", layer: "cta" }, to: { screen: "b" } },
      {
        on: "press",
        from: { screen: "a", state: "open", layer: "confirm" },
        to: { screen: "b" },
        label: "Confirm",
      },
    ],
  };

  function Harness({
    frames,
    zoom,
    states,
    moved,
    active,
  }: {
    frames: ReadonlyMap<string, HTMLDivElement>;
    zoom: number;
    states: Readonly<Record<string, string>>;
    moved?: { id: string; x: number; y: number };
    active?: string;
  }) {
    const paths = useArrowPaths({ doc, page, frames, zoom, states, moved, active, mode: "light" });
    return (
      <>
        <Arrows paths={paths} zoom={zoom} part="lines" />
        <Arrows paths={paths} zoom={zoom} part="labels" />
      </>
    );
  }

  test("arrows follow a dragged screen, a state change and zoom without re-measuring on zoom or drag", () => {
    let reads = 0;
    const frameA = makeFrame(
      300,
      600,
      {
        cta: () => rectOf(20, 180, 100, 40), // left=20, right=120, cy=200
        confirm: () => rectOf(40, 340, 160, 40), // left=40, right=200, cy=360
      },
      () => {
        reads++;
      },
    );
    const frames = new Map<string, HTMLDivElement>([["a", frameA]]);

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    const draw = (props: {
      zoom: number;
      states: Readonly<Record<string, string>>;
      moved?: { id: string; x: number; y: number };
      active?: string;
    }) => act(() => root?.render(<Harness frames={frames} {...props} />));

    const defaultStates: Readonly<Record<string, string>> = {};
    const openStates: Readonly<Record<string, string>> = { a: "open" };

    // Initial mount measures once for both lines and labels.
    draw({ zoom: 1, states: defaultStates, active: "a" });
    const linePath = () =>
      host?.querySelector<SVGPathElement>('svg[data-part="lines"] g.screens-arrow path');
    const labelFo = () => host?.querySelector<SVGForeignObjectElement>("foreignObject");
    const labelDiv = () => host?.querySelector<HTMLElement>(".screens-arrow-label");

    expect(reads).toBe(2); // 1 art + 1 cta layer (measured once, not twice)
    expect(linePath()?.getAttribute("d")).toMatch(/^M120 200 C.+ 500 24$/);
    expect(linePath()?.getAttribute("stroke-width")).toBe("1.5");
    expect(labelFo()?.getAttribute("x")).toBe("312"); // 300 + 12 / 1
    expect(labelDiv()?.textContent).toBe("Second");

    // Zoom changes stroke, gutter and label scale with zero DOM reads.
    reads = 0;
    draw({ zoom: 0.5, states: defaultStates, active: "a" });
    expect(reads).toBe(0);
    expect(linePath()?.getAttribute("stroke-width")).toBe("3");
    expect(labelFo()?.getAttribute("x")).toBe("324"); // 300 + 12 / 0.5
    expect(labelDiv()?.style.transform).toBe("scale(2)");

    // Dragging screen a past screen b flips direction and uses the layer's left edge, zero DOM reads.
    reads = 0;
    draw({ zoom: 1, states: defaultStates, moved: { id: "a", x: 900, y: 40 }, active: "a" });
    expect(reads).toBe(0);
    expect(linePath()?.getAttribute("d")).toMatch(/^M920 240 C.+ 800 24$/);
    expect(labelDiv()?.getAttribute("data-align")).toBe("end");

    // Switching screen a to state "open" re-measures the state's own link layer ("confirm").
    reads = 0;
    draw({ zoom: 1, states: openStates, active: "a" });
    expect(reads).toBe(2);
    expect(linePath()?.getAttribute("d")).toMatch(/^M200 360 C.+ 500 24$/);
    expect(labelDiv()?.textContent).toBe("Confirm");
  });
});
