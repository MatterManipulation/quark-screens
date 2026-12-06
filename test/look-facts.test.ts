import { describe, expect, test } from "vitest";
import { explainedBy, groups, unexplained } from "../ui/art/explain.js";
import type { Layer } from "../ui/art/facts.js";
import { judge } from "../ui/art/judge.js";
import { deltaE, lumaOf, type Picture } from "../ui/art/pixels.js";
import { place } from "../ui/art/register.js";
import { factorOf, toDesignPx } from "../ui/art/resample.js";
import { statusOf } from "../ui/art/status.js";
import { factWords, leftoverWords } from "../ui/art/verdict.js";

type RGB = readonly [number, number, number];
const W = 120;
const H = 100;
const paper: RGB = [250, 250, 250];
const ink: RGB = [30, 30, 40];

const blank = (w = W, h = H, rgb: RGB = paper): Picture => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { data, width: w, height: h };
};
const fill = (p: Picture, x0: number, y0: number, w: number, h: number, rgb: RGB) => {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) p.data.set([...rgb, 255], (y * p.width + x) * 4);
};
/** A line of word-like patches: letters of 1–2 px strokes, words split by 4 px spaces. */
const word = (
  p: Picture,
  x0: number,
  y0: number,
  w: number,
  h: number,
  seed: number,
  rgb = ink,
) => {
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
      fill(p, x, top, 2, y0 + h - top, rgb);
      if (next() > 0.4) fill(p, x, top, 4, 1, rgb);
      if (next() > 0.5) fill(p, x + 2, y0 + h - 2, 2, 2, rgb);
    }
    x += 4;
  }
};

/** Title, body, an icon, a divider and a dot, drawn into a picture with optional changes. */
type Scene = {
  titleY?: number;
  titleSeed?: number;
  titleInk?: RGB;
  icon?: boolean;
  divider?: boolean;
  dot?: boolean;
  badge?: boolean;
  stars?: boolean;
};
const scene = (s: Scene = {}): Picture => {
  const p = blank();
  word(p, 10, s.titleY ?? 10, 70, 10, s.titleSeed ?? 7, s.titleInk ?? ink);
  word(p, 10, 30, 90, 8, 11);
  if (s.icon !== false) {
    fill(p, 90, 8, 12, 12, [40, 90, 200]);
    fill(p, 94, 12, 4, 4, paper);
  }
  if (s.divider !== false) fill(p, 0, 50, W, 1, [200, 200, 205]);
  if (s.dot !== false) fill(p, 60, 70, 4, 4, [220, 40, 40]);
  if (s.badge) fill(p, 100, 80, 6, 6, [20, 160, 60]);
  if (s.stars)
    for (const [x, y] of [
      [20, 90],
      [110, 60],
      [40, 62],
    ] as const)
      fill(p, x, y, 2, 2, [150, 150, 165]);
  return p;
};
// In paint order, as the document draws them: the frame first, under what it holds.
const layers: Layer[] = [
  { id: "card", x: 0, y: 0, w: W, h: H, frame: true },
  { id: "title", x: 10, y: 10, w: 70, h: 10, kind: "text" },
  { id: "body", x: 10, y: 30, w: 90, h: 8, kind: "text" },
  { id: "icon", x: 90, y: 8, w: 12, h: 12, kind: "icon" },
  { id: "divider", x: 0, y: 50, w: W, h: 1, kind: "shape" },
  { id: "dot", x: 60, y: 70, w: 4, h: 4, kind: "shape" },
];
const rules = { tolerance: 1 };
const first = (pic: Picture, opts = rules, declared = {}) =>
  judge(scene(), pic, layers, opts, declared);

describe("registration", () => {
  test("finds a patch moved 3 px down and 2 left, and is sure of it", () => {
    const a = scene();
    const b = scene({ titleY: 13 });
    const at = place(
      { luma: lumaOf(a), width: W, height: H },
      { luma: lumaOf(b), width: W, height: H },
      { x0: 8, y0: 8, x1: 82, y1: 22 },
    );
    expect(at.oy).toBe(3);
    expect(at.similarity).toBeGreaterThan(0.95);
    expect(at.ambiguous).toBe(false);
  });
  test("a long divider has no measurable x", () => {
    const a = scene();
    const at = place(
      { luma: lumaOf(a), width: W, height: H },
      { luma: lumaOf(a), width: W, height: H },
      { x0: 20, y0: 48, x1: 100, y1: 53 },
    );
    expect(at.flatX).toBe(true);
    expect(at.flatY).toBe(false);
  });
});

describe("the verdict follows from the facts", () => {
  test("the same picture matches", () => {
    const out = first(scene());
    expect(out.verdict).toBe("matches");
    expect(out.leftovers).toEqual([]);
  });
  test("a title 3 px lower differs and is named first", () => {
    const out = first(scene({ titleY: 13 }));
    expect(out.verdict).toBe("differs");
    expect(out.facts[0]?.layer).toBe("title");
    expect(out.facts[0]?.status).toBe("moved");
    expect(out.facts[0]?.dy).toBeCloseTo(3, 0);
    expect(factWords(out.facts[0] as never)).toContain("3 px lower");
  });
  test("2 px off is in place at tolerance 2, not at 1", () => {
    expect(first(scene({ titleY: 12 })).verdict).toBe("differs");
    expect(first(scene({ titleY: 12 }), { tolerance: 2 }).verdict).toBe("matches");
  });
  test("another word of the same length is drawn differently", () => {
    const out = first(scene({ titleSeed: 99 }));
    expect(out.verdict).toBe("differs");
    expect(out.facts[0]?.layer).toBe("title");
    expect(out.facts[0]?.status).toBe("redrawn");
  });
  test("a title in another colour (ΔE ≥ 10) is recoloured", () => {
    const off: RGB = [70, 30, 40];
    expect(deltaE(ink, off)).toBeGreaterThanOrEqual(10);
    const out = first(scene({ titleInk: off }));
    expect(out.verdict).toBe("differs");
    expect(out.facts[0]?.layer).toBe("title");
    expect(out.facts[0]?.status).toBe("recoloured");
  });
  test("a 4 × 4 dot and a 1 px divider missing from the reference are missing", () => {
    const dot = first(scene({ dot: false }));
    expect(dot.verdict).toBe("differs");
    expect(dot.facts[0]).toMatchObject({ layer: "dot", status: "missing" });
    const divider = first(scene({ divider: false }));
    expect(divider.facts[0]).toMatchObject({ layer: "divider", status: "missing" });
  });
  test("a badge only the reference draws is left over, in its frame", () => {
    const out = first(scene({ badge: true }));
    expect(out.verdict).toBe("differs");
    expect(out.leftovers[0]?.side).toBe("reference");
    expect(leftoverWords(out.leftovers[0] as never)).toContain("only in the reference");
    expect(leftoverWords(out.leftovers[0] as never)).toContain("in card");
  });
  test("stars count unless the reference declares moving specks", () => {
    expect(first(scene({ stars: true })).verdict).toBe("differs");
    const out = first(scene({ stars: true }), rules, { specks: true });
    expect(out.verdict).toBe("matches");
    expect(out.specks).toBe(3);
  });
  test("a declared ignore area and a changing layer are left out", () => {
    const moved = scene({ titleSeed: 42, badge: true });
    expect(
      first(moved, rules, { changing: ["title"], ignore: [{ x0: 98, y0: 78, x1: 110, y1: 90 }] })
        .verdict,
    ).toBe("matches");
  });
  test("a changing container takes what it holds; an area over part of a layer is cut out", () => {
    const row: Layer = { id: "row", x: 0, y: 25, w: W, h: 20, frame: true };
    const withRow = [...layers.slice(0, 2), row, ...layers.slice(2)];
    const other = scene();
    fill(other, 70, 30, 30, 8, [200, 40, 40]);
    expect(judge(scene(), other, withRow, rules, { changing: ["row"] }).verdict).toBe("matches");
    // A clock over the right half of the body: only the rest of the body is compared.
    const clock = { x0: 60, y0: 26, x1: 110, y1: 42 };
    const judged = judge(scene(), other, layers, rules, { ignore: [clock] });
    expect(judged.facts.find((fact) => fact.layer === "body")?.status).toBe("same");
    expect(judged.verdict).toBe("matches");
  });
  test("a reference drawn at 2× matches once scaled by its factor", () => {
    const one = scene();
    const two = blank(W * 2, H * 2);
    for (let y = 0; y < H * 2; y++)
      for (let x = 0; x < W * 2; x++) {
        const i = ((y >> 1) * W + (x >> 1)) * 4;
        two.data.set(one.data.subarray(i, i + 4), (y * W * 2 + x) * 4);
      }
    expect(factorOf(two.width, W)).toBe(2);
    expect(first(toDesignPx(two, 2)).verdict).toBe("matches");
  });
  test("half a pixel of offset is in place", () => {
    const a = scene();
    const half = blank();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (let c = 0; c < 4; c++) {
          const i = (y * W + x) * 4 + c;
          const left = x > 0 ? (a.data[i - 4] ?? 0) : (a.data[i] ?? 0);
          half.data[i] = Math.round(((a.data[i] ?? 0) + left) / 2);
        }
    const out = first(half);
    expect(["matches", "in place"]).toContain(out.verdict);
  });
  test("statusOf: unlike, or ink one side lacks, is redrawn; edges alone are glyphs", () => {
    const at = { dx: 0, dy: 0, group: 0, contra: 0 };
    expect(statusOf({ ...at, similarity: 0.2, group: 9 }, "shape", rules)).toBe("redrawn");
    expect(statusOf({ ...at, similarity: 0.99, group: 16, contra: 4 }, "icon", rules)).toBe(
      "redrawn",
    );
    expect(statusOf({ ...at, dx: 1.1, similarity: 0.99 }, "shape", rules)).toBe("moved");
    expect(statusOf({ ...at, similarity: 0.93, group: 6 }, "text", rules)).toBe("glyphs");
    // Glyphs are text's alone: an icon is drawn alike unless a stroke jumps (a slash, a lid).
    expect(statusOf({ ...at, similarity: 0.99, group: 20 }, "icon", rules)).toBe("same");
    expect(statusOf({ ...at, similarity: 0.93, group: 6, jump: 1 }, "icon", rules)).toBe("same");
    expect(statusOf({ ...at, similarity: 0.93, group: 6, jump: 2 }, "icon", rules)).toBe("redrawn");
    // A fill 5 apart is another colour; ink needs 10.
    expect(statusOf({ ...at, similarity: 1, dE: 6, part: "fill" }, "shape", rules)).toBe(
      "recoloured",
    );
    expect(statusOf({ ...at, similarity: 1, dE: 6, part: "ink" }, "text", rules)).toBe("same");
    // Text laid out 2% wider is another engine's; 4% is a larger font, when its ink box agrees.
    const line = { inkW: 100 };
    expect(statusOf({ ...at, ...line, similarity: 0.95, scale: 1.02, dw: 2 }, "text", rules)).toBe(
      "glyphs",
    );
    expect(statusOf({ ...at, ...line, similarity: 0.95, scale: 1.04, dw: 4 }, "text", rules)).toBe(
      "resized",
    );
    // A scale that only fits letters drawn differently leaves the ink as wide as ours.
    expect(statusOf({ ...at, ...line, similarity: 0.85, scale: 1.08, dw: 0 }, "text", rules)).toBe(
      "glyphs",
    );
    // The same shape with a patch of its ink another tone is recoloured, unless the ground it
    // stands on changed (then its edges blend with another ground).
    expect(statusOf({ ...at, similarity: 1, group: 30 }, "icon", rules)).toBe("recoloured");
    expect(statusOf({ ...at, similarity: 1, group: 30, groundChanged: true }, "icon", rules)).toBe(
      "same",
    );
  });
});

describe("painted over", () => {
  test("a leaf under later layers is measured only where it shows", () => {
    const backdrop: Layer = { id: "backdrop", x: 0, y: 0, w: W, h: H, kind: "shape" };
    // Under everything: the title moved over it is the title's fact, not the backdrop's.
    const out = judge(scene(), scene({ titleY: 13 }), [backdrop, ...layers], rules);
    expect(out.facts[0]?.layer).toBe("title");
    expect(out.facts.find((fact) => fact.layer === "backdrop")?.status).toBe("ignored");
  });
});

describe("explained pixels", () => {
  test("an antialiased edge is explained; a stroke the other lacks is not", () => {
    const a = blank(5, 3);
    const b = blank(5, 3);
    fill(a, 2, 0, 1, 3, [0, 0, 0]);
    fill(b, 2, 0, 1, 3, [120, 120, 120]);
    fill(b, 3, 0, 1, 3, [120, 120, 120]);
    expect(explainedBy(b, 3, 1, a, 3, 1)).toBe(true);
    const c = blank(5, 3);
    expect(explainedBy(a, 2, 1, c, 2, 1)).toBe(false);
    const left = unexplained(a, c, { x0: 0, y0: 0, x1: 5, y1: 3 });
    expect(groups(left.mask, left.area)[0]).toMatchObject({ n: 3, x0: 2, x1: 3 });
  });
});
