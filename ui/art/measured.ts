// Everything a comparison works out from pixels alone: the reference at design size, the facts,
// the difference picture and its share. Pure, so it runs in a worker (measured-worker.ts):
// Matter's window draws nothing while it runs.
import pixelmatch from "pixelmatch";
import { contentPixels } from "./content.js";
import type { Layer } from "./facts.js";
import { cropTo, type Declared, type Judged, judge } from "./judge.js";
import type { Picture } from "./pixels.js";
import { toDesignPx } from "./resample.js";

/** pixelmatch's settings for the difference picture (it judges nothing). */
const matching = { threshold: 0.12, includeAA: false, alpha: 0.25 } as const;

export type Input = {
  /** Our drawing at 1×, the whole screen. */
  readonly ours: Picture;
  /** The reference at its file's own size. */
  readonly reference: Picture;
  readonly factor: number;
  readonly layers: readonly Layer[];
  readonly tolerance: number;
  readonly declared: Declared;
};

export type Measured = Omit<Judged, "reference" | "verdict"> & {
  /** Where the pictures differ, at the size compared. */
  readonly diff: Picture;
  readonly changed: number;
  readonly content: number;
};

export function measured(input: Input): Measured {
  const reference = toDesignPx(input.reference, input.factor);
  const rules = { tolerance: input.tolerance };
  const judged = judge(input.ours, reference, input.layers, rules, input.declared);
  const { data, width, height } = judged.reference;
  const ours = cropTo(input.ours, width, height).data;
  const diff = new Uint8ClampedArray(width * height * 4);
  return {
    facts: judged.facts,
    leftovers: judged.leftovers,
    frame: judged.frame,
    specks: judged.specks,
    changed: pixelmatch(ours, data, diff, width, height, matching),
    content: contentPixels(ours, data, width, height),
    diff: { data: diff, width, height },
  };
}
