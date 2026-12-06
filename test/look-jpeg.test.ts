import { describe, expect, test } from "vitest";
import { jpegStorage, likeJpeg } from "../ui/art/jpeg.js";
import { judge } from "../ui/art/judge.js";
import { groundDiffers } from "../ui/art/leftovers.js";
import type { Picture } from "../ui/art/pixels.js";
import { enlarged, toDesignPx } from "../ui/art/resample.js";

const picture = (w: number, h: number, at: (x: number, y: number) => number): Picture => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([at(x, y), at(x, y), at(x, y), 255], (y * w + x) * 4);
  return { data, width: w, height: h };
};

/** SOI, one DQT (two 8-bit tables, zigzag order), a 4:2:0 SOF0 and the start of a scan. */
const header = (luma: number[], chroma: number[]) =>
  Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xdb,
    0x00,
    0x84,
    0x00,
    ...luma,
    0x01,
    ...chroma,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    0x00,
    0x10,
    0x00,
    0x10,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xda,
    0x00,
    0x02,
  ]);

describe("JPEG references", () => {
  test("the file's own tables and colour sampling are read, in natural order", () => {
    const zig = Array.from({ length: 64 }, (_, k) => k + 1);
    const storage = jpegStorage(header(zig, new Array(64).fill(9)));
    // Zigzag positions 0, 1, 2 are natural (0,0), (0,1), (1,0).
    expect(storage?.luma.slice(0, 2)).toEqual([1, 2]);
    expect(storage?.luma[8]).toBe(3);
    expect(storage?.chroma[63]).toBe(9);
    expect(storage?.halfColour).toBe(true);
    expect(jpegStorage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBeUndefined();
  });

  test("ours is stored as the file stores it: flat colour kept, sharp edges ring", () => {
    const flat = picture(16, 16, () => 200);
    const edge = picture(16, 16, (x) => (x < 7 ? 200 : 60));
    const fine = { luma: new Array(64).fill(1), chroma: new Array(64).fill(1), halfColour: false };
    const coarse = {
      luma: new Array(64).fill(60),
      chroma: new Array(64).fill(60),
      halfColour: true,
    };
    const same = likeJpeg(flat, coarse);
    // Within half a DC step (60 / 8 / 2).
    expect(Math.abs((same.data[0] ?? 0) - 200)).toBeLessThanOrEqual(4);
    const kept = likeJpeg(edge, fine);
    expect(Math.abs((kept.data[0] ?? 0) - 200)).toBeLessThanOrEqual(2);
    const rung = likeJpeg(edge, coarse);
    const moved = Array.from({ length: 16 }, (_, x) =>
      Math.abs((rung.data[x * 4] ?? 0) - (edge.data[x * 4] ?? 0)),
    );
    expect(Math.max(...moved)).toBeGreaterThan(5);
  });
});

describe("a JPEG reference stored at 2×", () => {
  test("ours is stored through its blocks at that size, then compared at 1×", () => {
    const ours = picture(48, 32, (x, y) => (x >= 8 && x < 30 && y >= 10 && y < 20 ? 30 : 245));
    const coarse = {
      luma: new Array(64).fill(40),
      chroma: new Array(64).fill(40),
      halfColour: true,
    };
    const reference = toDesignPx(likeJpeg(enlarged(ours, 2), coarse), 2);
    const layers = [{ id: "cta", x: 8, y: 10, w: 22, h: 10, kind: "shape" as const }];
    const judged = judge(ours, reference, layers, { tolerance: 1 }, { jpeg: coarse, factor: 2 });
    expect(judged.verdict).toBe("matches");
  });
});

describe("the page's ground", () => {
  test("is read outside what was declared never compared", () => {
    const ours = picture(40, 40, () => 20);
    const camera = picture(40, 40, (_, y) => (y < 30 ? 90 : 20));
    expect(groundDiffers(ours, camera)).toBeDefined();
    expect(groundDiffers(ours, camera, [{ x0: 0, y0: 0, x1: 40, y1: 30 }])).toBeUndefined();
  });
});
