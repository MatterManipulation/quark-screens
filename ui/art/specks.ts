// A reference pinned with "the ground has moving specks" (stars, dust, a twinkling backdrop):
// isolated specks the reference draws where our picture shows bare ground are left out, so they
// count in no fact. Only when the person who pinned it said so; nothing here guesses.
import { type Group, groups, unexplained } from "./explain.js";
import { grow, type Picture, type Rect } from "./pixels.js";

/** A speck fits in this many design px each way (a star of up to 8 phone px); anything larger is content. */
export const speckSize = 3;
/** Ours must be bare this far around a speck for it to be isolated. */
const ring = 2;
/** How far ours's pixels may spread (per channel) and still be bare ground. */
const bare = 6;

function isBare(ours: Picture, area: Rect): boolean {
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  for (let y = Math.max(0, area.y0); y < Math.min(ours.height, area.y1); y++)
    for (let x = Math.max(0, area.x0); x < Math.min(ours.width, area.x1); x++) {
      const i = (y * ours.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = ours.data[i + c] ?? 0;
        if (v < (low[c] ?? 0)) low[c] = v;
        if (v > (high[c] ?? 0)) high[c] = v;
      }
    }
  return [0, 1, 2].every((c) => (high[c] ?? 0) - (low[c] ?? 0) <= bare);
}

/** The specks: small groups the pictures disagree on, where ours is bare ground around them. */
export function specks(ours: Picture, reference: Picture): Group[] {
  const whole = {
    x0: 0,
    y0: 0,
    x1: Math.min(ours.width, reference.width),
    y1: Math.min(ours.height, reference.height),
  };
  const found = unexplained(ours, reference, whole);
  return groups(found.mask, whole).filter(
    (group) =>
      group.x1 - group.x0 <= speckSize &&
      group.y1 - group.y0 <= speckSize &&
      isBare(ours, grow(group, ring + 1)),
  );
}

/** The reference with our pixels over each speck and its ring (a star's faint glow goes with
 * it): a copy, the reference is kept. */
export function withoutSpecks(reference: Picture, ours: Picture, found: readonly Rect[]): Picture {
  const data = reference.data.slice();
  for (const speck of found) {
    const area = grow(speck, ring);
    for (let y = Math.max(0, area.y0); y < Math.min(reference.height, ours.height, area.y1); y++)
      for (let x = Math.max(0, area.x0); x < Math.min(reference.width, ours.width, area.x1); x++) {
        const i = (y * reference.width + x) * 4;
        const j = (y * ours.width + x) * 4;
        data.set(ours.data.subarray(j, j + 4), i);
      }
  }
  return { ...reference, data };
}
