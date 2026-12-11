// @vitest-environment jsdom
// APPEARANCE-SEAL: a design draws the same in every Matter. Matter's zoom (the person's, their
// density's, a HiDPI screen's) is cancelled where pictures are laid out, what is read off them
// is read in 1× px, and nothing the frame sets is inherited by the art.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { layerBoxes, listedBoxes } from "../ui/art/boxes.js";
import { measure } from "../ui/art/measure.js";
import { boundsOf, cancelZoom, unzoomed, zoomOf } from "../ui/art/unzoom.js";

const single = Math.fround;

describe("cancelZoom", () => {
  test("is 1 for a page at 1× and for a ratio that isn't one", () => {
    for (const ratio of [1, 0, -2, Number.NaN, Number.POSITIVE_INFINITY])
      expect(cancelZoom(ratio)).toBe(1);
  });

  // Compact (0.9), the person's zoom steps (1.2^n), both together, and HiDPI screens.
  const ratios = [
    0.9,
    1.08,
    1.2,
    1.2 ** 2,
    1.2 ** -1,
    1.2 ** -2,
    0.9 * 1.2 ** 3,
    1.25,
    1.5,
    2,
    2.4,
    3,
  ];
  test.each(ratios)(
    "brings a page at %f back to exactly 1× in Blink's single precision",
    (ratio) => {
      const zoom = cancelZoom(ratio);
      expect(single(single(ratio) * zoom)).toBe(1);
      expect(Math.abs(zoom - 1 / ratio)).toBeLessThan(1e-6);
    },
  );
});

describe("boxes read in 1× px", () => {
  const rect = (left: number, top: number, width: number, height: number) => ({
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  });

  test("at 1× a box is the box as read", () => {
    const box = rect(10.3, 4.1, 189.414, 22.5);
    expect(unzoomed(box, 1)).toBe(box);
  });

  test("drawn at another zoom, a box comes back on layout's 1/64 px grid", () => {
    const zoom = cancelZoom(1.08);
    const back = unzoomed(rect(27 * zoom, 160 * zoom, 189.421875 * zoom, 22.5 * zoom), zoom);
    expect(back).toEqual(rect(27, 160, 189.421875, 22.5));
  });

  test("an element's zoom is its CSS zoom, 1 where the browser doesn't say", () => {
    const element = document.createElement("div");
    expect(zoomOf(element)).toBe(1);
    Object.defineProperty(element, "currentCSSZoom", { value: 0.8 });
    expect(zoomOf(element)).toBe(0.8);
  });

  /** A drawn phone screen (390 wide) with a status line, laid out under a zoom of `zoom`. */
  function drawn(zoom: number) {
    const surface = document.createElement("div");
    surface.className = "screens-art";
    surface.innerHTML =
      '<div data-layer="root"><div data-layer="status"><div data-layer="said">Looking for your computers</div></div></div>';
    const at: Record<string, ReturnType<typeof rect>> = {
      surface: rect(-100_000, 0, 390, 844),
      root: rect(-100_000, 0, 390, 844),
      status: rect(-100_000 + 27, 160, 336, 22.5),
      said: rect(-100_000 + 27, 160, 189.421875, 22.5),
    };
    const scaled = (box: ReturnType<typeof rect>) =>
      rect(box.left * zoom, box.top * zoom, box.width * zoom, box.height * zoom);
    const place = (element: Element, name: string) => {
      Object.defineProperty(element, "currentCSSZoom", { value: zoom });
      element.getBoundingClientRect = () => scaled(at[name] ?? rect(0, 0, 0, 0)) as DOMRect;
    };
    place(surface, "surface");
    for (const element of surface.querySelectorAll("[data-layer]"))
      place(element, element.getAttribute("data-layer") ?? "");
    document.body.append(surface);
    return surface;
  }

  test("layer boxes are the same whatever zoom the screen was drawn at", () => {
    // jsdom lays nothing out: no line boxes, so no baselines.
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    const plain = drawn(1);
    const atOne = layerBoxes(plain);
    plain.remove();
    for (const ratio of [0.9, 1.2, 1.296, 2]) {
      const surface = drawn(cancelZoom(ratio));
      expect(layerBoxes(surface)).toEqual(atOne);
      expect(boundsOf(surface)).toEqual(rect(-100_000, 0, 390, 844));
      surface.remove();
    }
    expect(atOne.find((box) => box.id === "said")).toMatchObject({ x: 27, y: 160, w: 189, h: 23 });
    // A look cropped to a layer lists its box and those it holds, in words.
    const surface = drawn(1);
    const status = surface.querySelector('[data-layer="status"]');
    expect(listedBoxes(layerBoxes(surface), status)).toEqual([
      "status 27,160 336×23",
      "said 27,160 189×23",
    ]);
    expect(listedBoxes(layerBoxes(surface))).toHaveLength(2);
    surface.remove();
  });

  test("a phone screen drawn small is still a phone: no touch-target or spill words from zoom", () => {
    const file = {
      id: "f",
      title: "Studio desk",
      rev: 1,
      pages: [
        {
          id: "p",
          name: "Pairing",
          screens: [
            {
              id: "welcome",
              name: "Welcome",
              w: 390,
              h: 844,
              x: 0,
              y: 0,
              root: { id: "root", type: "frame" },
            },
          ],
        },
      ],
    };
    const plain = drawn(1);
    const atOne = measure(plain, file as never, "welcome");
    plain.remove();
    const surface = drawn(cancelZoom(1.2 ** -2));
    expect(measure(surface, file as never, "welcome")).toEqual(atOne);
    surface.remove();
  });
});

describe("the art root inherits nothing from Matter's frame", () => {
  const css = readFileSync(join(process.cwd(), "ui/art/art.css"), "utf8");
  const rule = /\.screens-art\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const declarations = rule
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(";")
    .map((line) => line.trim())
    .filter(Boolean);

  test("every property starts from its initial value, before anything the art sets", () => {
    expect(declarations[0]).toBe("all: initial");
    expect(declarations).toContain("display: block");
    expect(declarations).toContain("direction: ltr");
  });

  test("only how a pointer acts on it still comes from the host", () => {
    const inherited = declarations
      .filter((line) => line.endsWith(": inherit"))
      .map((line) => line.split(":")[0]);
    expect(inherited.sort()).toEqual(
      ["-webkit-user-select", "cursor", "pointer-events", "user-select", "visibility"].sort(),
    );
  });
});
