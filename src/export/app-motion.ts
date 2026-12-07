// Motions in the code packet: which motions the screens draw (the file's own and its linked
// libraries' `<kit>.<id>`), a file per motion with its code as it is, the kit every motion is
// handed, and the React component that plays one on a canvas. Only written when a screen
// draws a canvas layer, so a file without motions prints as it always did.

import { MOTION_KIT_SOURCE } from "../../ui/art/motion-kit.js";
import { motionLight } from "../../ui/art/motion-light.js";
import { usedMotions } from "../model/motions.js";
import { makeResolver } from "../model/tokens.js";
import type { DesignFile, Screen, Tokens } from "../model/types.js";
import { uniqueNames } from "./names.js";
import { exportTree, statesOf } from "./screen-css.js";

/** Where one motion goes in the app: its file under app/src/motions and its import name. */
export type MotionFile = { readonly file: string; readonly name: string };

/** Whether a motion draws over a light ground in `mode`, as the editor's canvas layer reads it. */
export const groundLight = (tokens: Tokens, mode: string, fill: unknown): boolean =>
  motionLight(makeResolver(tokens, mode), mode, fill);

/** The motions the screens draw, in every state, that the file has. */
export function motionsDrawn(doc: DesignFile, screens: readonly Screen[]): string[] {
  const used = new Set<string>();
  for (const screen of screens)
    for (const state of statesOf(screen)) usedMotions(exportTree(doc, screen, state), used);
  return [...used].filter((id) => doc.motions && Object.hasOwn(doc.motions, id)).sort();
}

/**
 * A file and an import name per motion: `matter.nucleus` → motions/matter-nucleus.ts and
 * `motionMatterNucleus`, numbered apart when two IDs read the same (kit.ts is the kit's).
 */
export function motionFiles(ids: readonly string[]): ReadonlyMap<string, MotionFile> {
  const file = uniqueNames();
  const name = uniqueNames();
  file("kit");
  return new Map(
    ids.map((id) => {
      const words = id.split(/[^A-Za-z0-9]+/).filter(Boolean);
      const pascal = words.map((word) => word[0]?.toUpperCase() + word.slice(1)).join("");
      return [
        id,
        {
          file: file(id.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "motion"),
          name: name(`motion${pascal || "Layer"}`),
        },
      ] as const;
    }),
  );
}

/** A motion's module as written: its code as it is, unchecked (motions are plain JavaScript). */
export const motionModule = (code: string): string =>
  `// @ts-nocheck\n// A motion: plain JavaScript, printed by Screens as it was written.\n${code}${code.endsWith("\n") ? "" : "\n"}`;

export const motionKitTs = `// @ts-nocheck
// The kit is plain JavaScript; MotionKit below is its typed shape.
// The kit every motion is handed: deterministic randomness and colour helpers, no dependencies.
${MOTION_KIT_SOURCE}

export type Rgb = [number, number, number];
export type MotionKit = {
  /** Deterministic randomness in [0, 1) from a seed. */
  readonly seeded: (seed: number) => () => number;
  /** A CSS colour (#hex, rgb(), hsl(), oklch() or a name) as 0–255 [r, g, b]. */
  readonly rgb: (css: string) => Rgb;
  /** k (0–1) of a laid over b, as #rrggbb. */
  readonly mix: (a: string, b: string, k: number) => string;
  /** OKLCH (lightness 0–1, chroma, hue in degrees) as #rrggbb. */
  readonly fromOklch: (l: number, c: number, h: number) => string;
  /** A colour's OKLCH hue (degrees) and chroma. */
  readonly hueOf: (css: string) => { readonly hue: number; readonly chroma: number };
};

export { createMotionKit };
export const motionKit: MotionKit = createMotionKit();
`;

export const motionCanvasTsx = `// A motion playing on a canvas: the motion's mount(canvas, initial, kit) once, then its
// frame(state) at the motion's frames per second, sized to the canvas's box at the screen's
// pixel density. Under reduced motion it draws one still frame. New params, tokens or mode go
// into the next frame without mounting again.
import { type CSSProperties, type HTMLAttributes, useEffect, useRef } from "react";
import { type MotionKit, motionKit } from "./motions/kit";

export type MotionValue = string | number | boolean;
export type MotionState = {
  readonly t: number;
  readonly dt: number;
  readonly still: boolean;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly mode: string;
  readonly light: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionValue>>;
};
export type MotionInstance = {
  frame(state: MotionState): void;
  dispose?(): void;
};
export type MotionMount = (
  canvas: HTMLCanvasElement,
  initial: MotionState,
  kit: MotionKit,
) => MotionInstance;

export type MotionCanvasProps = Omit<HTMLAttributes<HTMLCanvasElement>, "style" | "className"> & {
  readonly mount: MotionMount;
  /** The size before the canvas is laid out; its box decides after. */
  readonly width: number;
  readonly height: number;
  readonly fps?: number;
  /** The time (s) a still frame shows. */
  readonly stillAt?: number;
  readonly mode: string;
  readonly light: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionValue>>;
  readonly style?: CSSProperties;
  readonly className?: string;
};

const MAX_DPR = 3;
const MAX_FPS = 60;
/** The longest step one frame takes, so a tab coming back doesn't jump. */
const MAX_STEP = 0.1;

const reducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function MotionCanvas({
  mount,
  width,
  height,
  fps = 30,
  stillAt = 0,
  mode,
  light,
  tokens,
  params,
  style,
  className,
  ...rest
}: MotionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputs = useRef({ mode, light, tokens, params });
  inputs.current = { mode, light, tokens, params };
  const size = useRef({ width, height });
  const redraw = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const still = reducedMotion();
    const dpr = () => Math.max(1, Math.min(MAX_DPR, window.devicePixelRatio || 1));
    // Setting a canvas's size clears it, even to the size it has: only a new size is set, so
    // the observer's first call (the box it already has) keeps the frame just drawn.
    const fit = () => {
      const width = Math.max(1, Math.round(size.current.width * dpr()));
      const height = Math.max(1, Math.round(size.current.height * dpr()));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    };
    let t = stillAt;
    const state = (dt: number): MotionState => ({
      t,
      dt,
      still,
      width: size.current.width,
      height: size.current.height,
      dpr: dpr(),
      ...inputs.current,
    });
    fit();
    const instance = mount(canvas, state(0), motionKit);
    let raf = 0;
    const draw = (dt: number) => {
      try {
        instance.frame(state(dt));
      } catch (error) {
        cancelAnimationFrame(raf);
        raf = 0;
        reportError(error);
      }
    };
    draw(0);
    redraw.current = still ? () => draw(0) : undefined;
    const interval = 1000 / Math.max(1, Math.min(MAX_FPS, fps));
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!last) last = now;
      const elapsed = now - last;
      if (elapsed < interval - 0.5) return;
      last = now;
      const dt = Math.min(MAX_STEP, elapsed / 1000);
      t += dt;
      draw(dt);
    };
    if (!still) raf = requestAnimationFrame(tick);
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (!box || box.width <= 0 || box.height <= 0) return;
      size.current = { width: box.width, height: box.height };
      fit();
      if (still) draw(0);
    });
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      redraw.current = undefined;
      instance.dispose?.();
    };
  }, [mount, fps, stillAt]);

  // A still frame shows new inputs at once; a playing one takes them on its next frame.
  const key = JSON.stringify([mode, light, tokens, params]);
  useEffect(() => {
    if (key) redraw.current?.();
  }, [key]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: "block", ...(className ? {} : { width, height }), ...style }}
      {...rest}
    />
  );
}
`;
