// Pure helpers for the Component Workbench: the 1:1 specimen screen, how a component's width
// behaves, mapping a drawn layer back to the component's own layer, and the breadcrumb path.
import { propsApplied } from "../../../src/model/components.js";
import { withLibraries } from "../../../src/model/library-view.js";
import type { Component, DesignFile, Node, PropValue, Screen } from "../../../src/model/types.js";

/** The instance the specimen screen draws: its layers are drawn as `specimen/<layer>`. */
export const SPECIMEN_INSTANCE = "specimen";

/** Outer breathing room inside the specimen frame so root shadows / dropShadows never clip. */
export const SPECIMEN_PAD = 12;

/** Usable height given to components whose root has `h: "fill"` instead of collapsing to hug. */
export const FILL_SPECIMEN_HEIGHT = 320;

/** Host widths a fill-width component is tried at. */
export const HOST_WIDTH_PRESETS: readonly number[] = [360, 760, 1040];
/** Base width kept on the specimen screen so wider host presets trigger `at` breakpoints. */
export const BASE_HOST_WIDTH = 360;
export const DEFAULT_HOST_WIDTH = 760;
export const MIN_HOST_WIDTH = 160;
export const MAX_HOST_WIDTH = 1600;

/** How a component's root takes its width: its content's, its host's, or a fixed number of px. */
export type WidthKind = "hug" | "fill" | "fixed";

/** The component's root after applying the active variant deltas and bound props. */
export function resolvedComponentRoot(
  component: Component,
  props: Readonly<Record<string, PropValue>> = {},
): Node {
  const hasProps = Object.keys(props).length > 0;
  const instance: Node = {
    id: SPECIMEN_INSTANCE,
    type: "instance",
    of: "",
    ...(hasProps && { props }),
  };
  return propsApplied(component.root, instance, component.props);
}

export function widthKind(
  component: Component,
  props?: Readonly<Record<string, PropValue>>,
): WidthKind {
  const root =
    props && Object.keys(props).length > 0
      ? resolvedComponentRoot(component, props)
      : component.root;
  const w = root.w;
  if (w === "fill") return "fill";
  if (typeof w === "number" && w > 0) return "fixed";
  return "hug";
}

export const clampHostWidth = (width: number): number =>
  Math.round(Math.min(MAX_HOST_WIDTH, Math.max(MIN_HOST_WIDTH, width)));

/** The responsive preview width to pass to `Art`'s `width` prop for fill-width components. */
export function workbenchArtWidth(
  doc: DesignFile,
  componentId: string,
  props: Readonly<Record<string, PropValue>>,
  hostWidth: number = DEFAULT_HOST_WIDTH,
): number | undefined {
  const component = withLibraries(doc).components?.[componentId];
  if (!component || widthKind(component, props) !== "fill") return undefined;
  return clampHostWidth(hostWidth);
}

/**
 * A stand-in screen that draws one instance of the component at its true size: 12 px breathing
 * room with `scroll: false` (so root shadows never clip), a usable height for `h: "fill"` roots,
 * a width derived from the expanded variant tree (`0` for hug so `Art specimen` fits content),
 * and a base mobile width for `w: "fill"` so passing `hostWidth` as `Art`'s `width` fires
 * responsive `at` breakpoint overrides.
 */
export function workbenchScreen(
  doc: DesignFile,
  componentId: string,
  props: Readonly<Record<string, PropValue>>,
  hostWidth: number = DEFAULT_HOST_WIDTH,
): Screen {
  const component = withLibraries(doc).components?.[componentId];
  const resolved = component ? resolvedComponentRoot(component, props) : undefined;
  const kind = component ? widthKind(component, props) : "hug";
  const fixedW = typeof resolved?.w === "number" && Number.isFinite(resolved.w) ? resolved.w : 0;
  const w =
    kind === "fill"
      ? Math.min(BASE_HOST_WIDTH, clampHostWidth(hostWidth))
      : kind === "fixed"
        ? fixedW + SPECIMEN_PAD * 2
        : 0;
  const h: number | "hug" = resolved?.h === "fill" ? FILL_SPECIMEN_HEIGHT : "hug";
  const hasProps = Object.keys(props).length > 0;
  return {
    id: `bench-${componentId}`.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64),
    name: component?.name ?? componentId,
    w,
    h,
    x: 0,
    y: 0,
    insets: [0, 0],
    root: {
      id: "root",
      type: "frame",
      pad: SPECIMEN_PAD,
      scroll: false,
      children: [
        {
          id: SPECIMEN_INSTANCE,
          type: "instance",
          of: componentId,
          ...(hasProps && { props }),
        },
      ],
    },
  };
}

/** What a drawn layer is in the component's own terms. */
export type PickedLayer = {
  /** The component's own layer ID: what the Inspector edits. */
  readonly layer: string;
  /** Set when the drawn layer is inside a nested instance: its path inside that instance. */
  readonly inner?: string;
};

const stripRepeat = (id: string) => id.replace(/#\d+$/, "");

/**
 * Map a drawn `data-layer` (`specimen`, `specimen/send-btn`, `specimen/title#2`,
 * `specimen/send-btn/icon`) to the component layer it belongs to. Layers inside a nested instance
 * belong to that instance, and repeated sample-data suffixes (`#2`) strip back to the template
 * layer ID. Anything outside the specimen (the stand-in screen's own root) maps to nothing.
 */
export function pickedLayer(drawn: string, rootId: string): PickedLayer | undefined {
  if (drawn === SPECIMEN_INSTANCE) return { layer: rootId };
  const prefix = `${SPECIMEN_INSTANCE}/`;
  if (!drawn.startsWith(prefix)) return undefined;
  const rest = drawn.slice(prefix.length);
  const cut = rest.indexOf("/");
  if (cut < 0) return { layer: stripRepeat(rest) };
  return { layer: stripRepeat(rest.slice(0, cut)), inner: stripRepeat(rest.slice(cut + 1)) };
}

/** The `data-layer` a component layer is drawn with in the specimen. */
export function drawnLayer(layer: string, rootId: string): string {
  return layer === rootId ? SPECIMEN_INSTANCE : `${SPECIMEN_INSTANCE}/${layer}`;
}

/** The layers from the component's root down to `layer` (both included); empty when absent. */
export function layerPath(root: Node, layer: string): readonly Node[] {
  if (root.id === layer) return [root];
  for (const child of root.children ?? []) {
    const below = layerPath(child, layer);
    if (below.length) return [root, ...below];
  }
  return [];
}

/**
 * Where Escape goes from `layer`: its parent, the root's "out" (`undefined`, leave the
 * Workbench), or nothing selected → leave too.
 */
export function escapeTarget(root: Node, layer: string | undefined): string | undefined {
  if (!layer || layer === root.id) return undefined;
  const path = layerPath(root, layer);
  return path.length >= 2 ? path[path.length - 2]?.id : root.id;
}

/** A layer is a nested instance (another component drawn inside this one). */
export function isNestedInstance(root: Node, layer: string): boolean {
  const path = layerPath(root, layer);
  return path[path.length - 1]?.type === "instance";
}

/** Each prop's default (a slot has none): what Reset brings back. */
export function defaultProps(component: Component): Readonly<Record<string, PropValue>> {
  const out: Record<string, PropValue> = {};
  for (const [name, prop] of Object.entries(component.props ?? {})) {
    if (prop.kind !== "slot") out[name] = prop.default;
  }
  return out;
}
