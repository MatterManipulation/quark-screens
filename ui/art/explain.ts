// Which pixels one picture draws that the other doesn't explain. A pixel is explained when, in
// every channel, it lies within the range the other picture draws within 1 px of the same place
// (plus a small slack): antialiasing and subpixel placement mix neighbouring colours, in any
// renderer and any colour, so an edge drawn a little lighter, heavier or with colour fringes
// is explained; a stroke, letter or fill the other picture doesn't draw is not.
import { type Mask, seen } from "./mask.js";
import type { Picture, Rect } from "./pixels.js";

/** Levels (0–255) a channel may fall outside its neighbourhood's range: JPEG at quality 80 and
 * colour-space rounding move flat colour by a few levels. */
export const blendSlack = 10;

/** Whether `a`'s pixel at (ax, ay) is a blend of what `b` draws within 1 px of (bx, by). */
export function explainedBy(
  a: Picture,
  ax: number,
  ay: number,
  b: Picture,
  bx: number,
  by: number,
  slack = blendSlack,
): boolean {
  const i = (ay * a.width + ax) * 4;
  for (let c = 0; c < 3; c++) {
    const v = a.data[i + c] ?? 0;
    let low = 255;
    let high = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const y = by + dy;
      if (y < 0 || y >= b.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const x = bx + dx;
        if (x < 0 || x >= b.width) continue;
        const u = b.data[(y * b.width + x) * 4 + c] ?? 0;
        if (u < low) low = u;
        if (u > high) high = u;
      }
    }
    if (v < low - slack || v > high + slack) return false;
  }
  return true;
}

export type Unexplained = {
  /** 1 where either side draws what the other doesn't explain, over `area` (row by row). */
  readonly mask: Uint8Array;
  readonly area: Rect;
  readonly count: number;
};

/** Over `area` of ours, against the reference moved by (ox, oy): what isn't explained either way.
 * Pixels whose partner falls outside the reference count as unexplained. */
export function unexplained(
  ours: Picture,
  reference: Picture,
  area: Rect,
  ox = 0,
  oy = 0,
  slack = blendSlack,
  /** Only these pixels of ours count (in ours's coordinates). */
  only?: Mask,
  /** Stop counting once this many are found (when only "fewer than" matters). */
  enough = Number.POSITIVE_INFINITY,
): Unexplained {
  const w = Math.max(0, area.x1 - area.x0);
  const h = Math.max(0, area.y1 - area.y0);
  const mask = new Uint8Array(w * h);
  let count = 0;
  for (let y = area.y0; y < area.y1; y++)
    for (let x = area.x0; x < area.x1; x++) {
      if (only && !seen(only, x, y)) continue;
      const rx = x + ox;
      const ry = y + oy;
      const inside = rx >= 0 && ry >= 0 && rx < reference.width && ry < reference.height;
      const fine =
        inside &&
        explainedBy(ours, x, y, reference, rx, ry, slack) &&
        explainedBy(reference, rx, ry, ours, x, y, slack);
      if (fine) continue;
      mask[(y - area.y0) * w + (x - area.x0)] = 1;
      count++;
      if (count >= enough) return { mask, area, count };
    }
  return { mask, area, count };
}

export type Group = Rect & {
  readonly n: number;
  /** Its own pixels (indexes into the mask), when asked for. */
  readonly pixels?: readonly number[];
};

/** The 8-connected groups of set pixels in a mask over `area`, largest first. */
export function groups(mask: Uint8Array, area: Rect, withPixels = false): Group[] {
  const w = area.x1 - area.x0;
  const h = area.y1 - area.y0;
  const seen = new Uint8Array(mask.length);
  const out: Group[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    let n = 0;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    const own: number[] = [];
    while (stack.length) {
      const p = stack.pop() as number;
      if (withPixels) own.push(p);
      const x = p % w;
      const y = (p - x) / w;
      n++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
    }
    out.push({
      x0: x0 + area.x0,
      y0: y0 + area.y0,
      x1: x1 + area.x0,
      y1: y1 + area.y0,
      n,
      ...(withPixels && { pixels: own }),
    });
  }
  return out.sort((a, b) => b.n - a.n);
}

const gapOf = (picture: Picture, x: number, y: number, ground: readonly number[]) => {
  const i = (y * picture.width + x) * 4;
  return Math.max(
    Math.abs((picture.data[i] ?? 0) - (ground[0] ?? 0)),
    Math.abs((picture.data[i + 1] ?? 0) - (ground[1] ?? 0)),
    Math.abs((picture.data[i + 2] ?? 0) - (ground[2] ?? 0)),
  );
};

/** Full ink counts from this share of a side's strongest ink; bare ground is under that share. */
const fullInk = 0.7;
const bareGround = 0.25;
/** Below this contrast (0–255) a layer is too faint to tell ink from ground. */
const minContrast = 12;

/** One side's ground (the most common colour on the ring around `area`, what the layer stands
 * on) and its strongest ink's distance from it inside `area`. */
export function inkScale(
  picture: Picture,
  area: Rect,
  ring: Rect,
): { ground: number[]; contrast: number } {
  const counts = new Map<number, { n: number; rgb: number[] }>();
  let best: { n: number; rgb: number[] } | undefined;
  for (let y = Math.max(0, ring.y0); y < Math.min(picture.height, ring.y1); y++)
    for (let x = Math.max(0, ring.x0); x < Math.min(picture.width, ring.x1); x++) {
      if (y !== ring.y0 && y !== ring.y1 - 1 && x !== ring.x0 && x !== ring.x1 - 1) continue;
      const i = (y * picture.width + x) * 4;
      const rgb = [picture.data[i] ?? 0, picture.data[i + 1] ?? 0, picture.data[i + 2] ?? 0];
      const key = ((rgb[0] ?? 0) >> 3) * 1024 + ((rgb[1] ?? 0) >> 3) * 32 + ((rgb[2] ?? 0) >> 3);
      const entry = counts.get(key) ?? { n: 0, rgb };
      entry.n++;
      counts.set(key, entry);
      if (!best || entry.n > best.n) best = entry;
    }
  const ground = best?.rgb ?? [0, 0, 0];
  let contrast = 0;
  for (let y = Math.max(0, area.y0); y < Math.min(picture.height, area.y1); y++)
    for (let x = Math.max(0, area.x0); x < Math.min(picture.width, area.x1); x++)
      contrast = Math.max(contrast, gapOf(picture, x, y, ground));
  return { ground, contrast };
}

/**
 * Pixels where one side draws full ink and the other shows bare ground everywhere within 1 px:
 * not an edge drawn lighter or a pixel over, but ink one side has and the other hasn't (a
 * part erased, another letter, another icon). Over `area` of ours, the reference at (ox, oy).
 */
export function contradictions(
  ours: Picture,
  reference: Picture,
  area: Rect,
  ox: number,
  oy: number,
  /** The crop around `area` whose edge is the ground (default: `area` grown by 2). */
  ring: Rect = { x0: area.x0 - 2, y0: area.y0 - 2, x1: area.x1 + 2, y1: area.y1 + 2 },
  /** Only these pixels of ours count (in ours's coordinates). */
  only?: Mask,
): { readonly n: number; readonly largest: number } {
  const a = inkScale(ours, area, ring);
  const move = (r: Rect) => ({ x0: r.x0 + ox, y0: r.y0 + oy, x1: r.x1 + ox, y1: r.y1 + oy });
  const b = inkScale(reference, move(area), move(ring));
  if (a.contrast < minContrast && b.contrast < minContrast) return { n: 0, largest: 0 };
  // Bare is judged against the stronger side: a side with nothing drawn is bare everywhere.
  const bare = Math.max(a.contrast, b.contrast) * bareGround;
  const bareAround = (p: Picture, x: number, y: number, ground: number[], limit: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= p.width || ny >= p.height) return false;
        if (gapOf(p, nx, ny, ground) >= limit) return false;
      }
    return true;
  };
  const width = area.x1 - area.x0;
  const mask = new Uint8Array(width * (area.y1 - area.y0));
  let n = 0;
  for (let y = area.y0; y < area.y1; y++)
    for (let x = area.x0; x < area.x1; x++) {
      const rx = x + ox;
      const ry = y + oy;
      if (only && !seen(only, x, y)) continue;
      if (rx < 0 || ry < 0 || rx >= reference.width || ry >= reference.height) continue;
      const oursInk =
        a.contrast >= minContrast && gapOf(ours, x, y, a.ground) >= a.contrast * fullInk;
      const theirInk =
        b.contrast >= minContrast && gapOf(reference, rx, ry, b.ground) >= b.contrast * fullInk;
      const contradicted =
        (oursInk && bareAround(reference, rx, ry, b.ground, bare)) ||
        (theirInk && bareAround(ours, x, y, a.ground, bare));
      if (!contradicted) continue;
      mask[(y - area.y0) * width + (x - area.x0)] = 1;
      n++;
    }
  return { n, largest: n ? (groups(mask, area)[0]?.n ?? 0) : 0 };
}
