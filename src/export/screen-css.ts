// One screen's printed stylesheet: every layer's CSS in each state and mode, from the same
// trees and nodeCss the renderer draws, folded into rules a browser cascades back exactly.
import { expandTree } from "../model/components.js";
import { effectiveComponents, effectiveTokens } from "../model/library-view.js";
import { starterPaint } from "../model/paint.js";
import { runCss } from "../model/run-style.js";
import { runsOf, styled } from "../model/runs.js";
import { stateTree } from "../model/states.js";
import {
  type Axis,
  type Css,
  childAxis,
  nodeCss,
  paintCss,
  progressBarCss,
  rootCss,
  screenCss,
} from "../model/style.js";
import { makeResolver, type Resolver } from "../model/tokens.js";
import type { DesignFile, Node, Screen } from "../model/types.js";
import { atWidth, type Insets, insetsOf } from "../model/widths.js";
import {
  type Decls,
  decls,
  declsRule,
  type LayerRules,
  type LayerStyles,
  layerRules,
  rule,
} from "./cascade.js";
import { slug, uniqueNames } from "./names.js";
import { modeVariables, variableResolver } from "./vars.js";

/** A screen's tree in one state as every viewer draws it, before sample rows fill repeats. */
export function exportTree(file: DesignFile, screen: Screen, state: string): Node {
  const own = stateTree(screen, state === "default" ? undefined : state);
  return atWidth(expandTree(own, effectiveComponents(file)), file, screen.w, screen.w);
}

export const statesOf = (screen: Screen): readonly string[] => [
  "default",
  ...(screen.states ?? []).map((item) => item.id),
];

export const modesOf = (file: DesignFile, screen: Screen): readonly string[] =>
  screen.mode ? [screen.mode] : file.tokens.modes;

/** A part of a layer that has its own rule: the bar inside a progress, a working dot, scrim/grain. */
export const partKey = (layer: string, part: "bar" | "dot" | "scrim" | "grain" | `run${number}`) =>
  `${layer}::${part}`;

type Found = { shared: Record<string, Decls>; drawn: Record<string, Record<string, Decls>> };
type Collected = Map<string, Found>;

function layerCss(
  node: Node,
  resolve: Resolver,
  parent: Axis | undefined,
  insets: Insets,
  root: boolean,
  h: Screen["h"],
  wrappedImage: boolean,
): Css {
  const context = { resolve, parent, insets };
  const css = root ? rootCss(node, context, h) : nodeCss(node, context);
  // A picture the file doesn't hold draws as a quiet box, as in the renderer.
  // When any state wraps the image for scrim/grain, keep position/overflow on every state.
  if (node.type === "image") {
    const extra: Css = {};
    if (css.background === undefined && resolve.picture(node.src) === undefined)
      extra.background = starterPaint.missing;
    if (wrappedImage) {
      if (!css.position) extra.position = "relative";
      extra.overflow = "hidden";
    }
    return Object.keys(extra).length ? { ...css, ...extra } : css;
  }
  // Slider draws its background on the inner track, not the outer container (matching Art.tsx).
  if (node.type === "slider" && css.background !== undefined) {
    const { background: _bg, ...rest } = css;
    return rest;
  }
  return css;
}

function parts(node: Node, resolve: Resolver): [string, Css][] {
  const out: [string, Css][] = [];
  if (node.type === "progress") out.push([partKey(node.id, "bar"), progressBarCss(node, resolve)]);
  // Each styled stretch of words is a span with its own class, in every state that has it.
  if (node.type === "text")
    for (const [index, run] of (runsOf(node) ?? []).entries())
      if (styled(run)) out.push([partKey(node.id, `run${index}`), runCss(run, resolve)]);
  if (node.type === "dots") {
    const size = typeof node.size === "number" ? node.size : 4;
    out.push([
      partKey(node.id, "dot"),
      {
        width: size,
        height: size,
        borderRadius: size,
        background: "currentColor",
        display: "block",
      },
    ]);
  }
  if (node.type === "image" && node.scrim !== undefined) {
    const scrim = paintCss(resolve.value(node.scrim));
    if (scrim) out.push([partKey(node.id, "scrim"), { background: scrim }]);
  }
  if (
    (node.type === "frame" || node.type === "image") &&
    typeof node.grain === "number" &&
    node.grain > 0
  )
    out.push([partKey(node.id, "grain"), { opacity: node.grain }]);
  return out;
}

/** Walks one state's tree in one way of resolving, keeping each shown layer's CSS. */
function collect(
  tree: Node,
  resolve: Resolver,
  insets: Insets,
  h: Screen["h"],
  wrappedImages: ReadonlySet<string>,
  keep: (key: string, css: Css) => void,
): void {
  const visit = (node: Node, parent: Axis | undefined, root: boolean) => {
    if (node.hidden === true) return;
    keep(node.id, layerCss(node, resolve, parent, insets, root, h, wrappedImages.has(node.id)));
    for (const [key, css] of parts(node, resolve)) keep(key, css);
    const inner = childAxis(node);
    for (const child of node.children ?? []) visit(child, inner, false);
  };
  visit(tree, undefined, true);
}

export type ScreenStyles = {
  readonly frame: string;
  /** Class name by layer (or part) key. */
  readonly classes: ReadonlyMap<string, string>;
  readonly rules: ReadonlyMap<string, LayerRules>;
  /** States each layer shows in, Default first. */
  readonly shownIn: ReadonlyMap<string, readonly string[]>;
  readonly modes: readonly string[];
  readonly families: ReadonlySet<string>;
};

export function screenStyles(file: DesignFile, screen: Screen, frame: string): ScreenStyles {
  const modes = modesOf(file, screen);
  const states = statesOf(screen);
  const tokens = effectiveTokens(file);
  const shared = variableResolver(tokens, modes[0] ?? "light");
  const real = new Map(modes.map((mode) => [mode, makeResolver(tokens, mode)]));
  // A design's own keyboard is the device's in a real app, so the room it takes isn't printed.
  const insets = insetsOf(screen);
  const found: Collected = new Map();
  const entry = (key: string) => {
    const hit = found.get(key);
    if (hit) return hit;
    const made: Found = { shared: {}, drawn: {} };
    found.set(key, made);
    return made;
  };
  const trees = states.map((state) => ({ state, tree: exportTree(file, screen, state) }));
  const wrappedImages = new Set<string>();
  const scanWrapped = (node: Node) => {
    if (node.hidden === true) return;
    if (
      node.type === "image" &&
      (node.scrim !== undefined || (typeof node.grain === "number" && node.grain > 0))
    )
      wrappedImages.add(node.id);
    for (const child of node.children ?? []) scanWrapped(child);
  };
  for (const { tree } of trees) scanWrapped(tree);
  for (const { state, tree } of trees) {
    collect(tree, shared, insets, screen.h, wrappedImages, (key, css) => {
      entry(key).shared[state] = decls(css);
    });
    for (const [mode, resolve] of real)
      collect(tree, resolve, insets, screen.h, wrappedImages, (key, css) => {
        const item = entry(key);
        item.drawn[state] = { ...item.drawn[state], [mode]: decls(css) };
      });
  }
  const vars = Object.fromEntries(modes.map((mode) => [mode, modeVariables(tokens, mode)]));
  const name = uniqueNames();
  const classes = new Map<string, string>();
  const rules = new Map<string, LayerRules>();
  const shownIn = new Map<string, readonly string[]>();
  const families = new Set<string>();
  for (const [key, styles] of found) {
    const present = states.filter((state) => styles.shared[state] !== undefined);
    classes.set(key, name(`${frame}__${slug(key.replace("::", "__"))}`));
    rules.set(key, layerRules(styles as LayerStyles, present, modes, vars));
    shownIn.set(key, present);
    for (const byMode of Object.values(styles.drawn))
      for (const css of Object.values(byMode)) familyOf(css["font-family"], families);
  }
  familyOf(String(screenCss(screen.w, screen.h).fontFamily), families);
  return { frame, classes, rules, shownIn, modes, families };
}

function familyOf(stack: string | undefined, into: Set<string>) {
  const first = stack?.match(/^"([^"]+)"/)?.[1];
  if (first) into.add(first);
}

const attr = (name: string, value: string) => `[data-${name}=${JSON.stringify(value)}]`;

/** The screen's CSS file: the frame, then every layer's base, mode, state and combined rules. */
export function printScreenCss(screen: Screen, styles: ScreenStyles): string {
  const frame = `.${styles.frame}`;
  const out: string[] = [declsRule(frame, decls(screenCss(screen.w, screen.h)))];
  const each = (print: (cls: string, rules: LayerRules) => string[]) => {
    for (const [key, rules] of styles.rules)
      out.push(...print(`.${styles.classes.get(key)}`, rules));
  };
  each((cls, rules) => [declsRule(cls, rules.base)]);
  each((cls, rules) =>
    Object.entries(rules.modes).map(([mode, patch]) => rule(`${attr("mode", mode)} ${cls}`, patch)),
  );
  each((cls, rules) =>
    Object.entries(rules.states).map(([state, patch]) =>
      rule(`${attr("state", state)} ${cls}`, patch),
    ),
  );
  each((cls, rules) =>
    rules.both.map(({ state, mode, patch }) =>
      rule(`${attr("state", state)}${attr("mode", mode)} ${cls}`, patch),
    ),
  );
  return `${out.join("\n\n")}\n`;
}
