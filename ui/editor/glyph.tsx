import { type CSSProperties, useId } from "react";
import { iconMarkup } from "../../src/model/icons.js";
import type { Components, Node } from "../../src/model/types.js";

/** A Lucide glyph from Screens' catalog, drawn like Matter's own icons. */
export function Glyph({
  name,
  size = 14,
  style,
  className,
}: {
  name: string;
  size?: number;
  style?: CSSProperties;
  className?: string;
}) {
  const markup = iconMarkup(name, useId()) ?? "";
  return (
    <svg
      className={["screens-glyph", className].filter(Boolean).join(" ")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted bundled icon markup
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

/** What each kind of layer is called, in the tree and in the panel. */
export const layerKinds: Record<string, string> = {
  frame: "Frame",
  text: "Text",
  icon: "Icon",
  image: "Picture",
  vector: "Vector",
  field: "Field",
  switch: "Switch",
  slider: "Slider",
  segmented: "Segmented tabs",
  progress: "Progress",
  chart: "Chart",
  canvas: "Motion",
  dots: "Working dots",
  instance: "Instance",
};

/** The glyph a layer's row shows: what kind of thing it is. */
export function layerGlyph(node: Node): string {
  switch (node.type) {
    case "text":
      return "type";
    case "icon":
      return "shapes";
    case "image":
      return "image";
    case "vector":
      return "pen-tool";
    case "field":
      return "text-cursor-input";
    case "switch":
      return "toggle-right";
    case "slider":
      return "sliders-horizontal";
    case "segmented":
      return "rectangle-ellipsis";
    case "chart":
      return "chart-column";
    case "canvas":
      return "sparkles";
    case "progress":
      return "loader";
    case "dots":
      return "ellipsis";
    case "instance":
      return "component";
    default:
      if (typeof node.overlay === "string") return "layers-2";
      if (node.cols !== undefined || node.minCol !== undefined) return "layout-grid";
      return node.dir === "row" ? "columns-3" : "rows-3";
  }
}

/** A short, readable name for a layer: its own name, its words, or what it is. */
export function layerName(node: Node, components?: Components): string {
  if (typeof node.name === "string" && node.name) return node.name;
  const drawn = node.type === "instance" ? components?.[String(node.of)] : undefined;
  if (drawn) return drawn.name;
  if (node.type === "text" && typeof node.text === "string" && node.text.trim())
    return node.text.trim().slice(0, 48);
  if (node.type === "icon" && typeof node.icon === "string")
    return node.icon.replace(/^matter:/, "");
  if (node.type === "field" && typeof node.placeholder === "string" && node.placeholder)
    return node.placeholder;
  if (typeof node.label === "string" && node.label) return node.label;
  if (node.type === "frame" && typeof node.overlay === "string") return "Overlay";
  if (node.type === "frame") return frameName(node);
  return layerKinds[node.type] ?? node.type;
}

/**
 * An unnamed frame reads by its ID when an agent gave it a word ("water-today" → "Water
 * today"), else by its direction, as a person would call it.
 */
function frameName(node: Node): string {
  const own = node.id.split("/").at(-1) ?? "";
  const generated = /^(frame|layer|node|root|f|l)?-?\d+$/i.test(own) || own.length < 3;
  if (!generated && /[a-z]/i.test(own)) {
    const words = own
      .replace(/[-_]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .trim()
      .toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  if (node.cols !== undefined || node.minCol !== undefined) return "Grid";
  return node.dir === "row" ? "Row" : "Column";
}
