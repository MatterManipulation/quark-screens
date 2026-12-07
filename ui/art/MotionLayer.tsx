// A `canvas` layer as Art draws it: the motion it names (the file's own or a linked library's),
// its tokens resolved for the mode, its params over the motion's defaults, and its laid-out
// size, handed to MotionCanvas. Live only where the surface asks for it (`liveMotion`); a still
// everywhere else, so a resting board holds no WebGL contexts.
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from "react";
import { resolveMotionParams, resolveMotionTokens } from "../../src/model/motions.js";
import type { Resolver } from "../../src/model/tokens.js";
import type { Motions, Node } from "../../src/model/types.js";
import type { Press } from "./Art.js";
import { MotionCanvas } from "./MotionCanvas.js";

/** The size a canvas layer draws at when it gives none (style.ts sizes it the same). */
const DEFAULT_CANVAS_SIZE = 160;
const sizeOf = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;

/** The layer's box: a layer pinned to both edges of an axis without its own size there spans
 * between them (style.ts gives it the default size); one that fills or stretches keeps that.
 * A canvas has no content to hug, so hugging takes the default size. */
function layoutStyle(node: Node, style: CSSProperties): CSSProperties {
  const pinnedX = node.left !== undefined && node.right !== undefined && node.w === undefined;
  const pinnedY = node.top !== undefined && node.bottom !== undefined && node.h === undefined;
  const { width, height, ...rest } = style;
  const along = (pinned: boolean, size: unknown, value: CSSProperties["width"]) =>
    pinned ? undefined : size === "hug" ? `${DEFAULT_CANVAS_SIZE}px` : value;
  const w = along(pinnedX, node.w, width);
  const h = along(pinnedY, node.h, height);
  return { ...rest, ...(w !== undefined && { width: w }), ...(h !== undefined && { height: h }) };
}

export type MotionLayerProps = {
  readonly node: Node;
  /** The layer's `data-layer` (undefined beneath another screen). */
  readonly layer: string | undefined;
  readonly style: CSSProperties;
  readonly motions: Motions | undefined;
  readonly resolve: Resolver;
  readonly mode: string;
  readonly light: boolean;
  /** Headless capture: never live, the still `settleMotions` paints. */
  readonly still: boolean;
  /** The surface wants it playing (hovered or selected board screen, sheet, Try it, Compare). */
  readonly live: boolean;
  /** Its press link while playing. */
  readonly press?: Press;
};

export function MotionLayer({
  node,
  layer,
  style,
  motions,
  resolve,
  mode,
  light,
  still,
  live,
  press,
}: MotionLayerProps) {
  const motionId = typeof node.motion === "string" ? node.motion : "";
  const motion = motions && Object.hasOwn(motions, motionId) ? motions[motionId] : undefined;
  const [size, setSize] = useState(() => ({
    width: sizeOf(node.w) ?? DEFAULT_CANVAS_SIZE,
    height: sizeOf(node.h) ?? DEFAULT_CANVAS_SIZE,
  }));
  const host = useRef<HTMLDivElement | null>(null);
  const hasMotion = Boolean(motion);
  // The laid-out size, unzoomed (offset sizes ignore the board's scale), kept as it changes.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !hasMotion) return;
    const measure = () => {
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      if (width > 0 && height > 0)
        setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // The host mounts only once the motion resolves: a canvas whose motion arrives later
    // measures then.
  }, [hasMotion]);
  // Same values, same objects: MotionCanvas sends an update only when something changed.
  const tokensJson = JSON.stringify(motion ? resolveMotionTokens(motion, resolve) : {});
  const paramsJson = JSON.stringify(
    motion ? resolveMotionParams(motion, node.params as Readonly<Record<string, unknown>>) : {},
  );
  const tokens = useMemo(() => JSON.parse(tokensJson) as Record<string, string>, [tokensJson]);
  const params = useMemo(
    () => JSON.parse(paramsJson) as Record<string, string | number | boolean>,
    [paramsJson],
  );
  const stillAt = sizeOf(node.stillAt) ?? (node.stillAt === 0 ? 0 : undefined);
  if (!motion)
    return (
      <div
        data-layer={layer}
        data-motion-missing={motionId || undefined}
        style={layoutStyle(node, style)}
        {...press}
      />
    );
  return (
    <MotionCanvas
      hostRef={host}
      {...(layer !== undefined && { layerId: layer })}
      motionId={motionId}
      motion={motion}
      width={size.width}
      height={size.height}
      mode={mode}
      light={light}
      tokens={tokens}
      params={params}
      {...(stillAt !== undefined && { stillAt })}
      still={still}
      active={!still && live}
      style={{
        ...layoutStyle(node, style),
        ...(node.blend === "plus-lighter" && { mixBlendMode: "plus-lighter" }),
      }}
      {...(press?.role && { press })}
    />
  );
}
