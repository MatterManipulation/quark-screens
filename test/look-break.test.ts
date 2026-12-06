// What a break test found look missing or overcalling: each case a picture pair drawn here.
import { describe, expect, test } from "vitest";
import type { Layer } from "../ui/art/facts.js";
import { judge } from "../ui/art/judge.js";
import type { Picture } from "../ui/art/pixels.js";
import { viewed } from "../ui/art/verdict.js";

type RGB = readonly [number, number, number];
const paper: RGB = [250, 250, 250];
const ink: RGB = [30, 30, 40];
const rules = { tolerance: 1 };

const blank = (w = 240, h = 140, rgb: RGB = paper): Picture => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data, width: w, height: h };
};
const fill = (p: Picture, x0: number, y0: number, w: number, h: number, rgb: RGB) => {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) p.data.set([...rgb, 255], (y * p.width + x) * 4);
};
/** Word-like strokes: letters of 2 px stems and bars, words split by 4 px spaces. */
const word = (p: Picture, x0: number, y0: number, w: number, h: number, seed: number) => {
  let s = seed;
  const next = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  let x = x0;
  while (x < x0 + w - 3) {
    const letters = 2 + Math.floor(next() * 4);
    for (let l = 0; l < letters && x < x0 + w - 3; l++, x += 4) {
      const top = y0 + Math.floor(next() * (h / 3));
      fill(p, x, top, 2, y0 + h - top, ink);
      if (next() > 0.4) fill(p, x, top, 4, 1, ink);
    }
    x += 4;
  }
};
/** The picture averaged with itself one pixel right and down: drawn half a pixel over. */
const halfOver = (p: Picture): Picture => {
  const data = new Uint8ClampedArray(p.data);
  for (let y = 1; y < p.height; y++)
    for (let x = 1; x < p.width; x++)
      for (let c = 0; c < 3; c++) {
        const at = (xx: number, yy: number) => p.data[(yy * p.width + xx) * 4 + c] ?? 0;
        data[(y * p.width + x) * 4 + c] =
          (at(x, y) + at(x - 1, y) + at(x, y - 1) + at(x - 1, y - 1)) / 4;
      }
  return { ...p, data };
};
const text = (id: string, x: number, y: number, w: number, h: number): Layer => ({
  id,
  x,
  y,
  w,
  h,
  kind: "text",
});

describe("text keeps its own place", () => {
  test("three labels all 3 px right are each moved, not excused as the picture's text", () => {
    const ours = blank();
    const theirs = blank();
    const layers = [0, 1, 2].map((i) => text(`label-${i}`, 18, 15 + i * 33, 150, 16));
    for (const [i, layer] of layers.entries()) {
      word(ours, layer.x + 2, layer.y + 3, 120, 10, 7 + i);
      word(theirs, layer.x + 5, layer.y + 3, 120, 10, 7 + i);
    }
    const judged = judge(ours, theirs, layers, rules);
    expect(judged.verdict).toBe("differs");
    expect(judged.facts.map((fact) => fact.status)).toEqual(["moved", "moved", "moved"]);
  });
});

describe("declared ignore areas", () => {
  const player: Layer = { id: "player", x: 20, y: 20, w: 160, h: 80, kind: "picture" };
  const scene = () => {
    const p = blank();
    fill(p, 60, 45, 95, 22, [52, 92, 178]);
    return p;
  };
  test("an area over most of a layer still compares what shows beside it", () => {
    const theirs = scene();
    fill(theirs, 152, 42, 12, 16, [252, 90, 108]);
    const declared = { ignore: [{ x0: 20, y0: 20, x1: 120, y1: 100 }] };
    expect(judge(scene(), theirs, [player], rules, declared).verdict).toBe("differs");
  });
  test("a badge inside an area (given in fractions of a pixel) is left out of every measure", () => {
    const theirs = scene();
    fill(theirs, 35, 34, 10, 14, [220, 38, 63]);
    const declared = { ignore: [{ x0: 30.5, y0: 30.5, x1: 50.5, y1: 55.5 }] };
    expect(judge(scene(), theirs, [player], rules, declared).verdict).toBe("matches");
  });
});

describe("leftovers", () => {
  test("a status dot drawn inside a text layer's box, beside its words, is left over", () => {
    const status = text("status", 30, 33, 150, 26);
    const ours = blank();
    word(ours, 32, 38, 70, 14, 3);
    const theirs = blank();
    word(theirs, 32, 38, 70, 14, 3);
    fill(theirs, 115, 42, 4, 4, [46, 164, 103]);
    const judged = judge(ours, theirs, [status], rules);
    expect(judged.verdict).toBe("differs");
    expect(judged.leftovers[0]?.box).toEqual({ x0: 115, y0: 42, x1: 119, y1: 46 });
  });
  test("a faint divider (8 levels off its ground) only ours draws is a leftover", () => {
    const ground: RGB = [227, 229, 233];
    const ours = blank(240, 140, ground);
    fill(ours, 0, 60, 240, 1, [219, 222, 228]);
    const judged = judge(ours, blank(240, 140, ground), [], rules);
    expect(judged.verdict).toBe("differs");
    expect(judged.leftovers[0]).toMatchObject({ box: { y0: 60, y1: 61 }, side: "ours" });
  });
  test("a faint divider on the screen's first row is a leftover too", () => {
    const ground: RGB = [227, 229, 233];
    const ours = blank(240, 140, ground);
    fill(ours, 0, 0, 240, 1, [219, 222, 228]);
    const judged = judge(ours, blank(240, 140, ground), [], rules);
    expect(judged.verdict).toBe("differs");
    expect(judged.leftovers[0]).toMatchObject({ box: { y0: 0, y1: 1 }, side: "ours" });
  });
  test("two dots side by side are two leftovers, each its own box", () => {
    const theirs = blank();
    fill(theirs, 100, 40, 4, 4, [46, 164, 103]);
    fill(theirs, 108, 40, 4, 4, [220, 38, 63]);
    const boxes = judge(blank(), theirs, [], rules).leftovers.map((left) => left.box);
    expect(boxes).toEqual(
      expect.arrayContaining([
        { x0: 100, y0: 40, x1: 104, y1: 44 },
        { x0: 108, y0: 40, x1: 112, y1: 44 },
      ]),
    );
  });
  test("a rule on the screen's last row counts; the same picture half a pixel over doesn't", () => {
    const footer = blank();
    fill(footer, 0, 100, 240, 40, [238, 238, 238]);
    const ruled = blank();
    fill(ruled, 0, 100, 240, 40, [238, 238, 238]);
    fill(ruled, 0, 139, 240, 1, [85, 85, 85]);
    expect(judge(footer, ruled, [], rules).verdict).toBe("differs");
    const page = blank();
    fill(page, 0, 0, 240, 140, [40, 44, 52]);
    fill(page, 20, 20, 200, 1, [200, 200, 210]);
    for (const x of [30, 90, 150]) fill(page, x, 60, 12, 12, [220, 220, 230]);
    const icons = [30, 90, 150].map(
      (x): Layer => ({ id: `i${x}`, x, y: 60, w: 12, h: 12, kind: "icon" }),
    );
    expect(judge(page, halfOver(page), icons, rules).verdict).not.toBe("differs");
  });
});

describe("twins", () => {
  test("two labels can't both claim the one the reference draws", () => {
    const ours = blank();
    word(ours, 30, 40, 10, 8, 5);
    word(ours, 44, 40, 10, 8, 5);
    const theirs = blank();
    word(theirs, 37, 40, 10, 8, 5);
    const layers = [text("twin-0", 30, 38, 13, 13), text("twin-1", 44, 38, 13, 13)];
    const statuses = judge(ours, theirs, layers, rules).facts.map((fact) => fact.status);
    expect(statuses.filter((status) => status === "same" || status === "moved")).toHaveLength(1);
  });
});

describe("in place is text's alone", () => {
  /** A 10 px eye's outline, a slash across its open middle when asked. */
  const eye = (slash: boolean) => {
    const p = blank();
    fill(p, 40, 41, 10, 1, ink);
    fill(p, 40, 48, 10, 1, ink);
    fill(p, 40, 41, 1, 8, ink);
    fill(p, 49, 41, 1, 8, ink);
    if (slash) for (let i = 0; i < 6; i++) fill(p, 42 + i, 42 + i, 1, 1, ink);
    return p;
  };
  const icon: Layer = { id: "icon", x: 40, y: 40, w: 10, h: 10, kind: "icon" };
  test("a slash added to a 10 px icon differs", () => {
    const judged = judge(eye(false), eye(true), [icon], rules);
    expect(judged.verdict).toBe("differs");
    expect(judged.facts[0]?.status).toBe("redrawn");
  });
  test("a label whose letters alone differ, with nothing else drawn otherwise, is uncertain", () => {
    const ours = blank();
    word(ours, 20, 30, 120, 12, 11);
    const theirs = blank();
    word(theirs, 20, 30, 120, 12, 11);
    // One letter's bar moved: $8.99 for $6.99, as pixels.
    fill(theirs, 60, 30, 6, 12, paper);
    fill(theirs, 60, 34, 2, 8, ink);
    fill(theirs, 60, 38, 4, 1, ink);
    const judged = judge(ours, theirs, [text("label", 18, 27, 130, 18)], rules);
    expect(["uncertain", "differs"]).toContain(judged.verdict);
  });
});

describe("ink colour", () => {
  test("subpixel colour fringes on our text don't make its ink another colour", () => {
    const warm: RGB = [49, 45, 38];
    const lcd = blank();
    const grey = blank();
    for (let x = 20; x < 120; x += 5) {
      fill(grey, x, 30, 2, 12, warm);
      // The same stems drawn with subpixel fringes: warm left, cool right.
      fill(lcd, x - 1, 30, 1, 12, [140, 120, 100]);
      fill(lcd, x, 30, 2, 12, warm);
      fill(lcd, x + 2, 30, 1, 12, [120, 140, 190]);
      fill(grey, x - 1, 30, 1, 12, [150, 147, 142]);
      fill(grey, x + 2, 30, 1, 12, [150, 147, 142]);
    }
    const judged = judge(lcd, grey, [text("value", 15, 27, 110, 18)], rules);
    expect(judged.facts[0]?.status).not.toBe("recoloured");
  });
});

describe("a layer's crop", () => {
  test("past the reference's edge it differs, saying where the reference ends", () => {
    const cta: Layer = { id: "cta", x: 28, y: 115, w: 132, h: 20, kind: "shape" };
    const seen = viewed(
      { facts: [], leftovers: [], frame: { size: { dw: 0, dh: -40 } } },
      { x0: 28, y0: 115, x1: 160, y1: 135 },
      { width: 240, height: 100 },
    );
    expect(seen.verdict).toBe("differs");
    expect(seen.frame.beyond).toEqual({ width: 240, height: 100 });
    expect(cta.id).toBe("cta");
  });
  test("with nothing in it to measure it is uncertain, never matches", () => {
    const seen = viewed(
      { facts: [], leftovers: [], frame: {} },
      { x0: 0, y0: 0, x1: 20, y1: 20 },
      { width: 240, height: 140 },
    );
    expect(seen.verdict).toBe("uncertain");
  });
});
