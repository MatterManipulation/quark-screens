// @vitest-environment jsdom
// LOOK-STEADY: a look draws the same picture twice, whatever was drawn between, and the stars
// on a dark reference's ground never decide its verdict.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Art } from "../ui/art/Art.js";
import type { Layer } from "../ui/art/facts.js";
import { judge } from "../ui/art/judge.js";
import type { Picture } from "../ui/art/pixels.js";
import { freeze, svgOf } from "../ui/art/raster.js";
import { speckSize } from "../ui/art/specks.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, {
    ResizeObserver: Quiet,
    FontFace: Quiet,
    // Font files as data, the same bytes every time.
    fetch: async () => ({ ok: true, blob: async () => new Blob(["font"]) }),
  });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

const screen = (id: string, title: string): Screen => ({
  id,
  name: title,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    pad: 20,
    gap: 15.5,
    children: [
      { id: "title", type: "text", text: title },
      { id: "card", type: "frame", h: 120, fill: "#1a1b26", radius: 12, children: [] },
    ],
  },
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  pages: [
    { id: "p", name: "Main", screens: [screen("you", "Mira"), screen("desk", "Studio desk")] },
  ],
};

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

/** What one case hands the rasterizer, drawn fresh as capture draws it. */
async function picture(id: string, mode: string): Promise<string> {
  act(() => root?.unmount());
  host?.remove();
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  const drawn = file.pages[0]?.screens.find((item) => item.id === id) as Screen;
  root = createRoot(target);
  act(() => {
    root?.render(
      <Art file={file} screen={drawn} mode={mode} assetUrl={() => undefined} still inert />,
    );
  });
  const surface = target.querySelector<HTMLElement>(".screens-art");
  if (!surface) throw new Error("No surface");
  const frozen = await freeze(surface);
  return svgOf(frozen.markup, 390, 844, 2);
}

describe("the same case draws the same picture", () => {
  test("a case drawn twice, another between, hands over identical bytes", async () => {
    const first = await picture("you", "dark");
    const between = await picture("desk", "light");
    const again = await picture("you", "dark");
    expect(again).toBe(first);
    expect(between).not.toBe(first);
  });

  test("the scale and crop are a transform, never the SVG's viewBox", () => {
    const svg = svgOf("<div></div>", 390, 844, 2);
    expect(svg).not.toContain("viewBox");
    expect(svg).toContain('width="780" height="1688"');
    expect(svg).toContain("translate(0px,0px) scale(2)");
    const crop = svgOf("<div></div>", 390, 844, 1.5, { x: 10, y: 20.5, width: 100, height: 40.2 });
    expect(crop).toContain('width="150" height="61"');
    expect(crop).toContain("translate(-15px,-30.75px) scale(1.5)");
    expect(crop).toContain("width:390px;height:844px");
  });
});

const W = 120;
const H = 80;
const night: [number, number, number] = [20, 21, 29];
const blank = (rgb: readonly number[]): Picture => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4)
    data.set([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, 255], i);
  return { data, width: W, height: H };
};
const paint = (
  picture: Picture,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: readonly number[],
) => {
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      picture.data.set([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, 255], (y * W + x) * 4);
};
const card: Layer = { id: "card", x: 10, y: 10, w: 50, h: 30, kind: "shape" };

/** A card both draw, the reference a copy to plant things in. */
function scene() {
  const ours = blank(night);
  paint(ours, 10, 10, 60, 40, [70, 72, 90]);
  const reference = { ...ours, data: ours.data.slice() };
  return { ours, reference };
}
const judged = (ours: Picture, reference: Picture, layers: Layer[] = [card]) =>
  judge(ours, reference, layers, { tolerance: 1 }, { specks: true });

describe("a reference declared with moving specks on its ground", () => {
  test("isolated specks on our ground are left out, and only those", () => {
    const { ours, reference } = scene();
    paint(reference, 80, 12, 81, 13, [200, 205, 230]);
    paint(reference, 100, 50, 102, 52, [180, 185, 210]);
    paint(reference, 70, 70, 73, 72, [230, 230, 240]);
    const out = judged(ours, reference);
    expect(out.specks).toBe(3);
    expect(out.verdict).toBe("matches");
    // A copy: the reference itself still shows its stars.
    expect(reference.data[(12 * W + 80) * 4]).toBe(200);
    expect(out.reference.data[(12 * W + 80) * 4]).toBe(night[0]);
  });

  test("the same specks without the declaration are left over", () => {
    const { ours, reference } = scene();
    paint(reference, 100, 50, 102, 52, [180, 185, 210]);
    const out = judge(ours, reference, [card], { tolerance: 1 });
    expect(out.verdict).toBe("differs");
    expect(out.leftovers[0]?.side).toBe("reference");
  });

  test("a 6×6 status dot we lack still counts", () => {
    const { ours, reference } = scene();
    paint(reference, 90, 20, 96, 26, [158, 206, 106]);
    const out = judged(ours, reference);
    expect(out.specks).toBe(0);
    expect(out.verdict).toBe("differs");
  });

  test("a 1 px divider we lack still counts", () => {
    const { ours, reference } = scene();
    paint(reference, 10, 60, 110, 61, [60, 63, 80]);
    const out = judged(ours, reference);
    expect(out.specks).toBe(0);
    expect(out.leftovers[0]).toMatchObject({ side: "reference", box: { x0: 10, x1: 110 } });
  });

  test("a mark we draw that the reference lacks is never a speck", () => {
    const { ours, reference } = scene();
    paint(ours, 80, 50, 82, 52, [200, 205, 230]);
    const out = judged(ours, reference);
    expect(out.specks).toBe(0);
    expect(out.verdict).toBe("differs");
    expect(out.leftovers[0]?.side).toBe("ours");
  });

  test("a group just past the speck size is a part, not a speck", () => {
    const { ours, reference } = scene();
    paint(reference, 90, 60, 90 + speckSize + 1, 61, [200, 205, 230]);
    expect(judged(ours, reference).verdict).toBe("differs");
  });
});
