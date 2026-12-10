// Contrast from the model alone: each text layer's colour against the fills behind it, per
// mode, through the same token resolver the renderer uses. A gradient or picture behind the
// words makes the ground unknown, and that text is left to `look`.
import { contrast, neededContrast, over, parseColour, type Rgb } from "./colour.js";
import { artDefaults } from "./style.js";
import { makeResolver, type Resolver, tokenPath } from "./tokens.js";
import type { Node, Tokens } from "./types.js";

export type ContrastIssue = {
  readonly layer: string;
  readonly ratio: number;
  readonly needs: number;
};

const white: Rgb = [255, 255, 255];

/** A layer drawn as switched off: faded, or painted with a token named for it. */
export const isDisabled = (node: Node): boolean =>
  (typeof node.opacity === "number" && node.opacity <= 0.5) ||
  [node.fill, node.stroke, node.color].some(
    (value) => typeof value === "string" && /disabled/i.test(tokenPath(value) ?? ""),
  );

/** The ground a layer's own fill makes over what is behind it; undefined when unknown. */
function groundOf(node: Node, behind: Rgb | undefined, resolve: Resolver): Rgb | undefined {
  const fill = resolve.value(node.fill);
  if (fill === undefined) return behind;
  if (typeof fill === "string") {
    const rgba = parseColour(fill);
    if (!rgba) return undefined;
    if (rgba[3] >= 1) return [rgba[0], rgba[1], rgba[2]];
    return behind && over(rgba, behind);
  }
  if (Array.isArray(fill)) {
    // Paint stacks are ordered top-to-bottom: composite bottom-to-top over `behind`.
    let current = behind;
    for (let i = fill.length - 1; i >= 0; i--) {
      const layer = fill[i];
      if (typeof layer !== "string") return undefined;
      const rgba = parseColour(layer);
      if (!rgba) return undefined;
      current = rgba[3] >= 1 ? [rgba[0], rgba[1], rgba[2]] : current && over(rgba, current);
    }
    return current;
  }
  return undefined;
}

function textContrast(node: Node, ground: Rgb, resolve: Resolver): ContrastIssue | undefined {
  const color = resolve.value(node.color) ?? artDefaults.color;
  const rgba = typeof color === "string" ? parseColour(color) : undefined;
  if (!rgba || rgba[3] <= 0.5) return undefined;
  const type = resolve.typography(node.font);
  const size = Number(resolve.value(node.size) ?? type?.size ?? artDefaults.size);
  const weight = Number(resolve.value(node.weight) ?? type?.weight ?? 400);
  const ratio = contrast(over(rgba, ground), ground);
  const needs = neededContrast(size, weight);
  return ratio < needs ? { layer: node.id, ratio: shownBelow(ratio, needs), needs } : undefined;
}

/** A failing ratio to one decimal, or to two where one would round up to the line it misses. */
function shownBelow(ratio: number, needs: number): number {
  const tenths = Math.round(ratio * 10) / 10;
  return tenths < needs ? tenths : Math.floor(ratio * 100) / 100;
}

/** Every visible text layer whose words fall below WCAG AA against their ground. */
export function contrastIssues(tree: Node, tokens: Tokens, mode: string): ContrastIssue[] {
  const resolve = makeResolver(tokens, mode);
  const issues: ContrastIssue[] = [];
  const screenGround = groundOf(tree, white, resolve);
  // A disabled control's words are exempt from the contrast rule (WCAG 1.4.3).
  const walk = (node: Node, behind: Rgb | undefined, off = false) => {
    if (node.hidden === true) return;
    if (node.type === "image") return;
    const disabled = off || isDisabled(node);
    let ground: Rgb | undefined;
    if (typeof node.overlay === "string") {
      // An overlay lies on its scrim over the whole screen, not on its parent.
      const scrim = resolve.value(node.scrim);
      if (scrim === undefined) ground = screenGround;
      else if (Array.isArray(scrim)) {
        let next = screenGround;
        for (let i = scrim.length - 1; i >= 0; i--) {
          const item = scrim[i];
          const rgba = typeof item === "string" ? parseColour(item) : undefined;
          if (!rgba || !next) {
            next = undefined;
            break;
          }
          next = over(rgba, next);
        }
        ground = next;
      } else {
        const rgba = typeof scrim === "string" ? parseColour(scrim) : undefined;
        ground = rgba && screenGround ? over(rgba, screenGround) : undefined;
      }
    } else ground = groundOf(node, behind, resolve);
    if (
      !disabled &&
      node.type === "text" &&
      ground &&
      typeof node.text === "string" &&
      node.text.trim()
    ) {
      const issue = textContrast(node, ground, resolve);
      if (issue) issues.push(issue);
    }
    for (const child of node.children ?? []) walk(child, ground, disabled);
  };
  walk(tree, white);
  return issues;
}

/** The lowest contrast of the words in a layer (itself or inside it); undefined if none can be told. */
export function layerContrast(
  tree: Node,
  layer: string,
  tokens: Tokens,
  mode: string,
): number | undefined {
  const resolve = makeResolver(tokens, mode);
  let lowest: number | undefined;
  const walk = (node: Node, behind: Rgb | undefined, inside: boolean) => {
    if (node.hidden === true || node.type === "image") return;
    const ground = groundOf(node, behind, resolve);
    const within = inside || node.id === layer;
    if (within && node.type === "text" && ground && typeof node.text === "string") {
      const color = resolve.value(node.color) ?? artDefaults.color;
      const rgba = typeof color === "string" ? parseColour(color) : undefined;
      if (rgba) {
        const ratio = contrast(over(rgba, ground), ground);
        lowest = lowest === undefined ? ratio : Math.min(lowest, ratio);
      }
    }
    for (const child of node.children ?? []) walk(child, ground, within);
  };
  walk(tree, white, false);
  return lowest === undefined ? undefined : Math.round(lowest * 10) / 10;
}
