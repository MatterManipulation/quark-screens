// Twins (repeated rows, the same icon twice) never claim one place in the reference. Pure.
import { type Placed, shifted } from "./layer-measures.js";
import { areaOf, intersect } from "./pixels.js";
import { type Plane, place } from "./register.js";

/** Twins (repeated rows, the same icon twice) never claim one place: the less alike moves on. */
export function assignUniquely(placed: Placed[], ours: Plane, reference: Plane): Placed[] {
  const out = [...placed];
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i] as Placed;
      const b = out[j] as Placed;
      if (Math.abs(a.layer.w - b.layer.w) > 1 || Math.abs(a.layer.h - b.layer.h) > 1) continue;
      if (areaOf(intersect(a.box, b.box)) > 0) continue;
      const ta = shifted(a.box, a.at.ox, a.at.oy);
      const tb = shifted(b.box, b.at.ox, b.at.oy);
      if (areaOf(intersect(ta, tb)) * 2 <= areaOf(ta)) continue;
      const [winner, loser, index] = a.at.similarity >= b.at.similarity ? [a, b, j] : [b, a, i];
      const taken = shifted(winner.box, winner.at.ox, winner.at.oy);
      const at = place(
        ours,
        reference,
        loser.crop,
        undefined,
        (ox, oy) => {
          const there = shifted(loser.box, ox, oy);
          return areaOf(intersect(there, taken)) * 2 > areaOf(there);
        },
        loser.mask,
      );
      out[index] = { ...loser, at };
    }
  return out;
}
