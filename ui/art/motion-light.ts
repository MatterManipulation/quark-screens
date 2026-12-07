// Whether a motion draws over a light ground: the one rule the editor's canvas layers, the
// Components Sheet and the code packet share. No React, so the export can read it too.
import type { Resolver } from "../../src/model/tokens.js";
import { rgb } from "./motion-kit.js";

/** Relative luminance above which a ground reads as light (the midpoint of WCAG's scale). */
const LIGHT_GROUND_LUMINANCE = 0.18;

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/**
 * The ground colour's luminance when the mode resolves one (the screen's fill, else
 * `{color.ground}` / `{color.surface}`), else the mode's name.
 */
export function motionLight(
  resolve: Pick<Resolver, "value">,
  mode: string,
  fill?: unknown,
): boolean {
  for (const candidate of [fill, "{color.ground}", "{color.surface}"]) {
    if (candidate === undefined) continue;
    const value = resolve.value(candidate);
    if (typeof value !== "string" || value.startsWith("{") || value === "transparent") continue;
    if (!/^(#|rgb|hsl|oklch|[a-z]+$)/i.test(value.trim())) continue;
    const [r, g, b] = rgb(value);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) > LIGHT_GROUND_LUMINANCE;
  }
  return !/dark/i.test(mode);
}
