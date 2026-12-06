// A run's own CSS inside its text layer: only what differs from the layer, so the words
// wrap as one paragraph and take everything else (size, leading, case) from the layer.
import { type Css, familyStack } from "./style.js";
import type { Resolver } from "./tokens.js";
import type { Run } from "./types.js";

/** A chip is the way a code chip looks in Matter: a ground, a small radius, room at its sides. */
export const chipLook = { radius: 4, pad: "1px 5px" } as const;

const resolved = (value: unknown): value is string | number =>
  (typeof value === "string" && !value.startsWith("{")) || typeof value === "number";

export function runCss(run: Run, resolve: Resolver): Css {
  const css: Css = {};
  const weight = resolve.value(run.weight);
  if (resolved(weight)) css.fontWeight = Number(weight);
  const family = resolve.value(run.family);
  if (typeof family === "string" && resolved(family)) css.fontFamily = familyStack(family);
  const size = resolve.value(run.size);
  if (typeof size === "number") css.fontSize = `${size}px`;
  const fill = resolve.value(run.fill);
  if (typeof fill === "string" && resolved(fill)) css.color = fill;
  if (run.italic !== undefined) css.fontStyle = run.italic ? "italic" : "normal";
  const chip = resolve.value(run.chip);
  if (typeof chip === "string" && resolved(chip)) {
    css.background = chip;
    css.borderRadius = `${chipLook.radius}px`;
    css.padding = chipLook.pad;
    // A chip broken over two lines keeps its ends rounded on each.
    css.boxDecorationBreak = "clone";
    css.WebkitBoxDecorationBreak = "clone";
  }
  return css;
}
