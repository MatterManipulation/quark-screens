// One resolver from a layer to CSS. The editor, Try it, `look`, cards and the code
// printer all draw from this, so a design looks the same everywhere it appears.
import fonts from "../../assets/fonts/fonts.json" with { type: "json" };
import { scrolls } from "./scroll.js";
import type { Resolver } from "./tokens.js";
import type { Node, Typography } from "./types.js";

export type Css = Record<string, string | number>;
export type Axis = "row" | "column" | "grid";

/** Layout axis a container gives its children (undefined inside an overlay). */
export function childAxis(node: Node): Axis | undefined {
  if (typeof node.overlay === "string") return undefined;
  if (node.cols !== undefined || node.minCol !== undefined) return "grid";
  return node.dir === "row" ? "row" : "column";
}

export const artDefaults = {
  family: "Inter",
  size: 16,
  leading: 1.4,
  color: "#1a1a1a",
} as const;

const categories: Record<string, string> = Object.fromEntries(
  fonts.map((face) => [face.family, face.category]),
);

const isGradient = (value: string) => /^(?:linear|radial|conic)-gradient\(/i.test(value.trim());

/** A single paint or a top-to-bottom paint stack as valid CSS `background`.
 * In CSS multi-background syntax, only the final layer may be a plain `<color>`,
 * so every non-final solid colour is wrapped in `linear-gradient(c, c)`. */
export function paintCss(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return undefined;
  const layers = value.filter(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
  if (!layers.length) return undefined;
  if (layers.length === 1) return layers[0];
  return layers
    .map((layer, index) =>
      index < layers.length - 1 && !isGradient(layer)
        ? `linear-gradient(${layer}, ${layer})`
        : layer,
    )
    .join(", ");
}

export function familyStack(family: string): string {
  const generic = categories[family] ?? "sans-serif";
  return `"${family}", ${generic === "monospace" ? "ui-monospace, monospace" : `system-ui, ${generic}`}`;
}

const px = (value: unknown): string | undefined =>
  typeof value === "number" ? `${value}px` : typeof value === "string" ? value : undefined;

const flexAlign: Record<string, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
  baseline: "baseline",
  auto: "auto",
};
const flexJustify: Record<string, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  between: "space-between",
  around: "space-around",
};

function box(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.map((item) => px(item) ?? "0").join(" ");
  return px(value);
}

/** "0 4 12 0 #0003, 0 1 2 0 rgba(0,0,0,.2)" → bare numbers outside parentheses get px. */
export function shadowCss(value: string): string {
  if (value === "none") return "none";
  let out = "";
  let depth = 0;
  let word = "";
  const flush = () => {
    out += depth === 0 && /^-?\d*\.?\d+$/.test(word) && Number(word) !== 0 ? `${word}px` : word;
    word = "";
  };
  for (const char of value) {
    if (char === " " || char === "," || char === "(" || char === ")") {
      flush();
      out += char;
      if (char === "(") depth++;
      if (char === ")") depth = Math.max(0, depth - 1);
    } else word += char;
  }
  flush();
  return out;
}

const isShadowLength = (token: string) => /^-?\d*\.?\d+(?:px|em|rem)?$/i.test(token);

/** Split one shadow string into top-level whitespace tokens without breaking parentheses. */
function shadowParts(piece: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i <= piece.length; i++) {
    const ch = piece[i];
    if (ch === "(") {
      if (start < 0) start = i;
      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && (i === piece.length || /\s/.test(ch ?? ""))) {
      if (start >= 0) {
        tokens.push(piece.slice(start, i));
        start = -1;
      }
    } else if (start < 0) {
      start = i;
    }
  }
  return tokens;
}

/** "0 18 24 rgba(0,0,0,0.45), …" → CSS filter drop-shadow() calls (strips inset & 4th spread length). */
export function dropShadowCss(value: string): string {
  if (value === "none") return "none";
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= value.length; i++) {
    const ch = value[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if ((ch === "," && depth === 0) || i === value.length) {
      const raw = shadowParts(value.slice(start, i).trim()).filter(
        (tok) => tok.toLowerCase() !== "inset",
      );
      if (raw.length) {
        // CSS drop-shadow() accepts at most 3 lengths (offset-x, offset-y, blur-radius); drop 4th spread.
        let lengths = 0;
        const kept = raw.filter((tok) => {
          if (!isShadowLength(tok)) return true;
          lengths++;
          return lengths <= 3;
        });
        if (kept.length) parts.push(`drop-shadow(${shadowCss(kept.join(" "))})`);
      }
      start = i + 1;
    }
  }
  return parts.length ? parts.join(" ") : "none";
}

/** Leading below 5 is a multiple of the size; otherwise px. Tracking is in em. */
export function leadingCss(value: number): string | number {
  return value < 5 ? value : `${value}px`;
}

function crossFillWidth(margin: unknown, axis: "w" | "h"): string {
  if (margin === undefined) return "100%";
  const [t, r, b, l] = sides(margin);
  const parts = (axis === "w" ? [l, r] : [t, b]).filter((side) => side !== "0" && side !== "0px");
  return parts.length ? `calc(100% - ${parts.join(" - ")})` : "100%";
}

function sizeAlong(
  css: Css,
  axis: "w" | "h",
  value: unknown,
  parent: Axis | undefined,
  capped = false,
  margin?: unknown,
): void {
  const prop = axis === "w" ? "width" : "height";
  if (parent === "grid") {
    if (value === "fill") css[prop] = crossFillWidth(margin, axis);
    else if (value === "hug") {
      css[prop] = "fit-content";
      if (axis === "w") css.maxWidth = "100%";
    } else if (typeof value === "number") css[prop] = `${value}px`;
    return;
  }
  const main = parent !== undefined && (parent === "row") === (axis === "w");
  if (value === "fill") {
    if (main) {
      css.flexGrow = 1;
      css.flexBasis = 0;
      css[axis === "w" ? "minWidth" : "minHeight"] = 0;
    } else if (parent && !capped) css.alignSelf = "stretch";
    else css[prop] = parent ? crossFillWidth(margin, axis) : "100%";
    return;
  }
  if (value === "hug") {
    if (main) css.flexShrink = 0;
    else if (parent) {
      css[prop] = "fit-content";
      if (axis === "w") css.maxWidth = "100%";
    }
    return;
  }
  if (typeof value === "number") {
    css[prop] = `${value}px`;
    if (main) css.flexShrink = 0;
  }
}

export type StyleContext = {
  readonly resolve: Resolver;
  readonly parent: Axis | undefined;
  /** The device's safe areas, for frames marked `safe`. */
  readonly insets?: { readonly top: number; readonly bottom: number };
};

/** Padding sides [top, right, bottom, left] as CSS lengths. */
function sides(value: unknown): [string, string, string, string] {
  const all = Array.isArray(value) ? value.map((item) => px(item) ?? "0") : [px(value) ?? "0"];
  const [t = "0", r = t, b = t, l = r] = all.length === 2 ? [all[0], all[1], all[0], all[1]] : all;
  return [t, r, b, l];
}

/** Padding with the safe areas added on the sides `safe` names. */
export function safePadding(
  pad: unknown,
  safe: unknown,
  insets: { readonly top: number; readonly bottom: number },
): string | undefined {
  const top = safe === true || safe === "top" ? insets.top : 0;
  const bottom = safe === true || safe === "bottom" ? insets.bottom : 0;
  if (!top && !bottom) return box(pad);
  const [t, r, b, l] = sides(pad);
  const add = (side: string, inset: number) => {
    if (!inset) return side;
    const plain = side === "0" ? 0 : /^-?\d*\.?\d+px$/.test(side) ? Number.parseFloat(side) : NaN;
    return Number.isNaN(plain) ? `calc(${side} + ${inset}px)` : `${plain + inset}px`;
  };
  return [add(t, top), r, add(b, bottom), l].join(" ");
}

function typographyOf(node: Node, resolve: Resolver): Typography {
  const base = node.font !== undefined ? (resolve.typography(node.font) ?? {}) : {};
  const pick = <T>(own: unknown, fallback: T | undefined) =>
    (own !== undefined ? resolve.value(own) : fallback) as T | undefined;
  return {
    family: pick<string>(node.family, base.family),
    size: pick<number>(node.size, base.size as number | undefined),
    weight: pick<number>(node.weight, base.weight as number | undefined),
    leading: pick<number>(node.leading, base.leading as number | undefined),
    tracking: pick<number>(node.tracking, base.tracking as number | undefined),
  };
}

function textCss(node: Node, css: Css, resolve: Resolver): void {
  const type = typographyOf(node, resolve);
  if (type.family !== undefined) css.fontFamily = familyStack(String(type.family));
  if (typeof type.size === "number") css.fontSize = `${type.size}px`;
  if (type.weight !== undefined) css.fontWeight = Number(type.weight);
  if (typeof type.leading === "number") css.lineHeight = leadingCss(type.leading);
  if (typeof type.tracking === "number") css.letterSpacing = `${type.tracking}em`;
  // Words with no colour of their own take the file's text colour, so they read in every mode.
  const own = resolve.value(node.color);
  const fallback = own === undefined ? resolve.value("{color.text}") : undefined;
  const color = typeof own === "string" ? own : fallback;
  if (typeof color === "string" && !color.startsWith("{")) css.color = color;
  if (typeof node.textAlign === "string")
    css.textAlign =
      node.textAlign === "start" ? "left" : node.textAlign === "end" ? "right" : "center";
  if (node.italic === true) css.fontStyle = "italic";
  if (node.digits === "tabular") css.fontVariantNumeric = "tabular-nums";
}

/** CSS for one layer, given its parent's direction. */
export function nodeCss(node: Node, context: StyleContext): Css {
  const { resolve, parent } = context;
  const css: Css = { boxSizing: "border-box", minWidth: 0 };
  const v = (value: unknown) => resolve.value(value);

  if (node.type === "frame" || node.type === "instance") {
    const dir = node.dir === "row" ? "row" : "column";
    const cols = v(node.cols);
    const minColRaw = v(node.minCol);
    const minCol = typeof minColRaw === "number" && minColRaw > 0 ? px(minColRaw) : undefined;
    const isGrid = (typeof cols === "number" && cols >= 1) || minCol !== undefined;
    if (isGrid) {
      css.display = "grid";
      css.gridTemplateColumns =
        typeof cols === "number" && cols >= 1
          ? `repeat(${Math.round(cols)}, minmax(0, 1fr))`
          : `repeat(auto-fill, minmax(${minCol}, 1fr))`;
    } else {
      css.display = "flex";
      css.flexDirection = dir;
    }
    css.position = "relative";
    const gap = px(v(node.gap));
    if (gap) css.gap = gap;
    if (typeof node.align === "string") css.alignItems = flexAlign[node.align] ?? "stretch";
    if (typeof node.justify === "string")
      css.justifyContent = flexJustify[node.justify] ?? "flex-start";
    if (!isGrid && node.wrap === true) css.flexWrap = "wrap";
    if (scrolls(node.scroll)) {
      css[dir === "row" ? "overflowX" : "overflowY"] = "auto";
      css.scrollbarWidth = "none";
    } else if (node.clip === true) css.overflow = "hidden";
    if (typeof node.overlay === "string") {
      css.position = "fixed";
      css.inset = 0;
      css.zIndex = 20;
      css.alignItems = node.overlay === "full" ? "stretch" : "center";
      css.justifyContent =
        node.overlay === "top"
          ? "flex-start"
          : node.overlay === "bottom"
            ? "flex-end"
            : node.overlay === "full"
              ? "stretch"
              : "center";
      const scrim = paintCss(v(node.scrim));
      if (scrim) css.background = scrim;
    }
  }
  const pad =
    node.safe !== undefined && context.insets
      ? safePadding(v(node.pad), node.safe, context.insets)
      : box(v(node.pad));
  if (pad) css.padding = pad;
  const margin = box(v(node.margin));
  if (margin) css.margin = margin;

  // Size in the parent's layout
  if (typeof node.overlay !== "string") {
    const pinnedX = node.left !== undefined && node.right !== undefined;
    const pinnedY = node.top !== undefined && node.bottom !== undefined;
    const rawMargin = v(node.margin);
    sizeAlong(css, "w", v(node.w), parent, v(node.maxW) !== undefined && !pinnedX, rawMargin);
    sizeAlong(css, "h", v(node.h), parent, v(node.maxH) !== undefined && !pinnedY, rawMargin);
  }
  for (const [field, prop] of [
    ["minW", "minWidth"],
    ["maxW", "maxWidth"],
    ["minH", "minHeight"],
    ["maxH", "maxHeight"],
  ] as const) {
    const value = px(v(node[field]));
    if (value) css[prop] = value;
  }
  if (typeof node.grow === "number") css.flexGrow = node.grow;
  if (typeof node.shrink === "number") css.flexShrink = node.shrink;
  if (typeof node.self === "string") css.alignSelf = flexAlign[node.self] ?? "auto";

  // Free placement and pinning
  const edges = (["top", "right", "bottom", "left"] as const).filter(
    (edge) => node[edge] !== undefined,
  );
  if (edges.length && typeof node.overlay !== "string") {
    css.position = "absolute";
    for (const edge of edges) css[edge] = px(v(node[edge])) ?? 0;
  } else if (typeof node.sticky === "string") {
    css.position = "sticky";
    css[node.sticky] = 0;
    css.zIndex = 5;
  }

  // Surface
  const fill = paintCss(v(node.fill));
  if (fill !== undefined && typeof node.overlay !== "string") css.background = fill;
  const stroke = v(node.stroke);
  if (typeof stroke === "string") {
    const width = px(v(node.strokeW) ?? 1) ?? "1px";
    const line = `${width} ${typeof node.strokeStyle === "string" ? node.strokeStyle : "solid"} ${stroke}`;
    const sides = typeof node.strokeSides === "string" ? node.strokeSides : "all";
    const map: Record<string, readonly string[]> = {
      all: ["border"],
      top: ["borderTop"],
      bottom: ["borderBottom"],
      left: ["borderLeft"],
      right: ["borderRight"],
      x: ["borderLeft", "borderRight"],
      y: ["borderTop", "borderBottom"],
    };
    for (const prop of map[sides] ?? ["border"]) css[prop] = line;
  }
  const radius = box(v(node.radius));
  if (radius) css.borderRadius = radius;
  const shadow = v(node.shadow);
  if (typeof shadow === "string") css.boxShadow = shadowCss(shadow);
  const drop = (resolve.dropShadow ?? v)(node.dropShadow);
  if (typeof drop === "string") css.filter = dropShadowCss(drop);
  const opacity = v(node.opacity);
  if (typeof opacity === "number") css.opacity = Math.max(0, Math.min(1, opacity));
  // Turns about the layer's centre; its place in the layout stays where it was.
  if (typeof node.rotate === "number" && node.rotate !== 0)
    css.transform = `rotate(${node.rotate}deg)`;
  const blur = v(node.blur);
  const saturate = v(node.saturate);
  const bright = v(node.bright);
  const backdropParts: string[] = [];
  if (typeof blur === "number" && blur > 0) backdropParts.push(`blur(${blur}px)`);
  if (typeof saturate === "number" && saturate !== 1)
    backdropParts.push(`saturate(${Math.round(saturate * 100)}%)`);
  if (typeof bright === "number" && bright !== 1)
    backdropParts.push(`brightness(${Math.round(bright * 100)}%)`);
  if (backdropParts.length) {
    const filter = backdropParts.join(" ");
    css.backdropFilter = filter;
    css.WebkitBackdropFilter = filter;
  }
  if (typeof node.blend === "string" && node.blend !== "normal") css.mixBlendMode = node.blend;

  // Content types
  switch (node.type) {
    case "text": {
      textCss(node, css, resolve);
      css.whiteSpace = node.nowrap === true ? "nowrap" : "pre-wrap";
      css.overflowWrap = "break-word";
      if (node.breaks === "pretty" || node.breaks === "balance") css.textWrap = node.breaks;
      if (node.nowrap === true) {
        css.overflow = "hidden";
        css.textOverflow = "ellipsis";
      } else if (typeof node.lines === "number") {
        css.display = "-webkit-box";
        css.WebkitBoxOrient = "vertical";
        css.WebkitLineClamp = node.lines;
        css.overflow = "hidden";
      }
      if (node.decoration === "underline") css.textDecoration = "underline";
      if (node.decoration === "strike") css.textDecoration = "line-through";
      if (node.transform === "upper") css.textTransform = "uppercase";
      if (node.transform === "lower") css.textTransform = "lowercase";
      break;
    }
    case "field":
      // One line, clipped at the edge, as a real input is.
      textCss(node, css, resolve);
      css.display = "flex";
      css.alignItems = "center";
      css.whiteSpace = "pre";
      css.overflow = "hidden";
      // An invalid field draws its edge in the file's danger colour, as a real form does.
      if (node.invalid === true) {
        const danger = v("{color.danger}");
        const colour = typeof danger === "string" && !danger.startsWith("{") ? danger : "#d92d20";
        if (typeof v(node.stroke) === "string") css.borderColor = colour;
        else css.border = `1px solid ${colour}`;
      }
      break;
    case "icon": {
      const size = px(v(node.size) ?? 20) ?? "20px";
      css.width = css.width ?? size;
      css.height = css.height ?? size;
      css.flexShrink = 0;
      const color = v(node.color);
      if (typeof color === "string") css.color = color;
      break;
    }
    case "image":
      css.objectFit = typeof node.fit === "string" ? node.fit : "cover";
      css.display = "block";
      break;
    case "vector": {
      css.display = "block";
      css.flexShrink = 0;
      const color = v(node.color);
      if (typeof color === "string") css.color = color;
      break;
    }
    case "progress": {
      css.height = css.height ?? "4px";
      css.overflow = "hidden";
      css.flexShrink = 0;
      if (css.background === undefined) css.background = "rgba(127,127,127,0.25)";
      break;
    }
    case "dots": {
      css.display = "inline-flex";
      css.alignItems = "center";
      css.gap = `${Math.max(2, Number(v(node.size) ?? 4) * 0.75)}px`;
      const color = v(node.color);
      if (typeof color === "string") css.color = color;
      break;
    }
    case "chart": {
      const kind = typeof node.chart === "string" ? node.chart : "line";
      css.display = "flex";
      css.flexDirection = "column";
      css.position = css.position ?? "relative";
      if (node.w === undefined)
        css.width = kind === "sparkline" ? "120px" : kind === "donut" ? "140px" : "240px";
      if (node.h === undefined)
        css.height = kind === "sparkline" ? "36px" : kind === "donut" ? "140px" : "160px";
      break;
    }
    case "switch": {
      css.display = "inline-flex";
      css.alignItems = "center";
      css.position = css.position ?? "relative";
      css.width = css.width ?? "44px";
      css.height = css.height ?? "26px";
      css.borderRadius = css.borderRadius ?? "999px";
      css.padding = css.padding ?? "2px";
      css.flexShrink = 0;
      break;
    }
    case "slider": {
      css.display = "flex";
      css.alignItems = "center";
      css.position = css.position ?? "relative";
      if (node.w === undefined) css.width = "160px";
      if (node.h === undefined) css.height = "24px";
      break;
    }
    case "segmented": {
      textCss(node, css, resolve);
      css.display = "inline-flex";
      css.alignItems = "center";
      css.position = css.position ?? "relative";
      const chips = node.fill === "transparent";
      css.padding = css.padding ?? (chips ? "0px" : "3px");
      css.gap = css.gap ?? (chips ? "6px" : "2px");
      css.borderRadius = css.borderRadius ?? "10px";
      if (css.background === undefined) {
        const raised = v("{color.raised}");
        css.background =
          typeof raised === "string" && !raised.startsWith("{") ? raised : "rgba(127,127,127,0.16)";
      }
      break;
    }
    case "canvas": {
      css.display = "block";
      css.position = css.position ?? "relative";
      css.overflow = "hidden";
      css.flexShrink = 0;
      if (node.w === undefined) css.width = "160px";
      if (node.h === undefined) css.height = "160px";
      break;
    }
  }
  return css;
}

/** The bar inside a progress layer. */
export function progressBarCss(node: Node, resolve: Resolver): Css {
  const value = Math.max(0, Math.min(100, Number(node.value ?? 0)));
  const color = resolve.value(node.color);
  return {
    width: `${value}%`,
    height: "100%",
    background: typeof color === "string" ? color : "currentColor",
    borderRadius: "inherit",
  };
}

/**
 * The screen's own box: device size, ground and scroll. A `specimen` (one component drawn
 * alone) takes its content's own height, and with no width (`w <= 0`) its content's own width.
 */
export function screenCss(w: number, h: number | "hug", specimen = false): Css {
  const height: Css = h !== "hug" ? { height: `${h}px` } : { minHeight: specimen ? 0 : "200px" };
  return {
    width: specimen && w <= 0 ? "fit-content" : `${w}px`,
    ...height,
    position: "relative",
    overflow: "hidden",
    contain: "layout paint",
    fontFamily: familyStack(artDefaults.family),
    fontSize: `${artDefaults.size}px`,
    lineHeight: artDefaults.leading,
    color: artDefaults.color,
  };
}

/**
 * The root fills the screen; with the keyboard up, the room above it. A hug-width specimen's
 * root (`fit`) takes its content's own width instead.
 */
export function rootCss(
  node: Node,
  context: StyleContext,
  h: number | "hug",
  keyboard = 0,
  fit = false,
): Css {
  const css = nodeCss(node, context);
  const height = keyboard ? `calc(100% - ${keyboard}px)` : "100%";
  return {
    ...css,
    width: fit ? "fit-content" : "100%",
    ...(h === "hug" ? { minHeight: height } : { height }),
    overflowY: node.scroll === false ? "hidden" : "auto",
    scrollbarWidth: "none",
  };
}
