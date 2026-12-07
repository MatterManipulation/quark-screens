// A canvas layer printed for the packet app: MotionCanvas with the motion's module, its tokens
// as values in the mode (a canvas can't read CSS variables), its params over the motion's
// defaults, and its timing, each per state where the states differ.
import { resolveMotionParams, resolveMotionTokens } from "../model/motions.js";
import { makeResolver } from "../model/tokens.js";
import type { DesignFile, Motion, Node, Screen } from "../model/types.js";
import { groundLight } from "./app-motion.js";
import { literal } from "./names.js";
import type { United } from "./union.js";

/** What a screen imports from the packet's MotionCanvas module. */
export type MotionImport = "MotionCanvas" | "MotionMount" | "MotionValue";

/**
 * The name a screen's file knows a MotionCanvas import by: `_MotionCanvas` in a screen whose
 * own component is named MotionCanvas (a component name never starts with `_`).
 */
export const motionLocal = (component: string | undefined, name: MotionImport): string =>
  name === component ? `_${name}` : name;

export type CanvasContext = {
  readonly file: DesignFile;
  readonly screen: Screen;
  /** The screen's component name, so its MotionCanvas imports never clash with it. */
  readonly component?: string;
  /** Each motion the screen draws, by ID, with the name its module is imported as. */
  readonly motions?: ReadonlyMap<string, string>;
  /** Told when a state-by-state value needs the screen's `at` helper or a MotionCanvas type. */
  readonly uses: { add(helper: "at" | MotionImport): unknown };
};

/** The size a canvas layer draws at when it gives none (as the editor draws it). */
const DEFAULT_CANVAS_SIZE = 160;
const DEFAULT_FPS = 30;

/**
 * An expression per state: itself when every state agrees, else `at<type>({...}, base)`. The
 * type is spelled out because states may draw different motions with different params, which
 * share no type TypeScript would infer.
 */
function exprByState(
  ctx: CanvasContext,
  item: United,
  get: (node: Node) => string,
  type?: () => string,
): string {
  const [first, ...rest] = item.shown;
  const base = first ? get(first.node) : "undefined";
  const differ = rest.flatMap(({ state, node }) => {
    const value = get(node);
    return value === base ? [] : [`${literal(state)}: ${value}`];
  });
  if (!differ.length) return base;
  ctx.uses.add("at");
  return `at${type ? `<${type()}>` : ""}({ ${differ.join(", ")} }, ${base})`;
}

const valueByState = (
  ctx: CanvasContext,
  item: United,
  get: (node: Node) => unknown,
  type?: () => string,
) => exprByState(ctx, item, (node) => JSON.stringify(get(node)) ?? "undefined", type);

/** A MotionCanvas type by the name the screen imports it as, noted as used. */
const typeOf = (ctx: CanvasContext, name: "MotionMount" | "MotionValue") => {
  ctx.uses.add(name);
  return motionLocal(ctx.component, name);
};

const TOKENS_TYPE = "Readonly<Record<string, string>>";

/** A value per mode: itself when every mode agrees, else picked by the `mode` prop. */
function byMode(ctx: CanvasContext, type: string, get: (mode: string) => unknown): string {
  const modes = ctx.screen.mode ? [ctx.screen.mode] : ctx.file.tokens.modes;
  const list = modes.length ? modes : ["light"];
  const values = list.map((mode) => [mode, JSON.stringify(get(mode))] as const);
  const first = values[0]?.[1] ?? "undefined";
  if (values.every(([, value]) => value === first)) return first;
  const table = values.map(([mode, value]) => `${literal(mode)}: ${value}`);
  return `({ ${table.join(", ")} } as Record<string, ${type}>)[mode] ?? ${first}`;
}

const sizeOf = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : DEFAULT_CANVAS_SIZE;

/** MotionCanvas's props, or undefined when the file has no such motion (an empty box prints). */
export function canvasProps(ctx: CanvasContext, item: United): string[] | undefined {
  const motionOf = (node: Node): { motion: Motion; name: string } | undefined => {
    const id = typeof node.motion === "string" ? node.motion : "";
    const motion = ctx.file.motions?.[id];
    const name = ctx.motions?.get(id);
    return motion && name ? { motion, name } : undefined;
  };
  const first = item.shown[0]?.node;
  const fallback = first && motionOf(first);
  if (!first || !fallback) return undefined;
  // A state whose canvas names no motion the file has plays the first state's.
  const of = (node: Node) => motionOf(node) ?? fallback;
  const fill = ctx.screen.root.fill;
  const tokens = (node: Node) =>
    byMode(ctx, TOKENS_TYPE, (mode) =>
      resolveMotionTokens(of(node).motion, makeResolver(ctx.file.tokens, mode)),
    );
  return [
    `mount={${exprByState(
      ctx,
      item,
      (node) => of(node).name,
      () => typeOf(ctx, "MotionMount"),
    )}}`,
    `width={${sizeOf(first.w)}}`,
    `height={${sizeOf(first.h)}}`,
    `fps={${valueByState(ctx, item, (node) => of(node).motion.fps ?? DEFAULT_FPS)}}`,
    `stillAt={${valueByState(ctx, item, (node) =>
      typeof node.stillAt === "number" ? node.stillAt : (of(node).motion.stillAt ?? 0),
    )}}`,
    // A screen pinned to a mode plays its motions in that mode, whatever the app's mode is.
    `mode=${ctx.screen.mode ? literal(ctx.screen.mode) : "{mode}"}`,
    `light={${byMode(ctx, "boolean", (mode) => groundLight(ctx.file.tokens, mode, fill))}}`,
    `tokens={${exprByState(ctx, item, tokens, () => TOKENS_TYPE)}}`,
    `params={${valueByState(
      ctx,
      item,
      (node) =>
        resolveMotionParams(of(node).motion, node.params as Readonly<Record<string, unknown>>),
      () => `Readonly<Record<string, ${typeOf(ctx, "MotionValue")}>>`,
    )}}`,
  ];
}
