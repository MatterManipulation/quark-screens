// One registry for every layer field. Validation, state differences, the inspector,
// the CSS resolver and the agent's `kit` answer all read it, so a field exists once.

export const nodeTypes = [
  "frame",
  "text",
  "icon",
  "image",
  "vector",
  "field",
  "progress",
  "dots",
  "chart",
  "switch",
  "slider",
  "segmented",
  "canvas",
  "instance",
] as const;
export type NodeType = (typeof nodeTypes)[number];

export type FieldKind =
  | "text" // free text (content, names)
  | "bool"
  | "number" // plain number (grow, opacity, lines)
  | "dim" // px number or a dimension token
  | "size" // "hug" | "fill" | dim
  | "pad" // dim | [v, h] | [t, h, b] | [t, r, b, l]
  | "margin" // like pad, negatives allowed: pulls a layer into its neighbours' room
  | "radius" // dim | [tl, tr, br, bl]
  | "color" // colour literal or colour token
  | "paint" // colour, gradient or token
  | "shadow" // shadow literal or token
  | "font" // typography token
  | "family" // font family name or token
  | "weight" // 100..900 or token
  | "enum"
  | "icon"
  | "asset"
  | "svg" // safe inline SVG shapes (<path>, <circle>, gradients…)
  | "viewBox" // "x y w h"
  | "safe" // true | "top" | "bottom": pads by the device's safe areas
  | "scroll" // true | false | px | "end": scrolls, shown that far along (or at its end)
  | "at" // { breakpoint: { field: value } }: fields that differ from a width up
  | "runs" // [words | { text, weight?, family?, size?, fill?, italic?, chip? }]: joined, the text
  | "series" // number[] | { name?, values: number[], color? }[]
  | "labels" // string[] axis or option labels
  | "motion" // CSS keyframe loop on regular layers, or a motion ID on canvas layers
  | "params"; // { [name]: string | number | boolean } parameters passed to a canvas motion

export type FieldGroup =
  | "Layout"
  | "Size"
  | "Position"
  | "Fill"
  | "Stroke"
  | "Effects"
  | "Text"
  | "Content"
  | "Access";

export type FieldSpec = {
  readonly kind: FieldKind;
  readonly group: FieldGroup;
  readonly label: string;
  readonly types?: readonly NodeType[]; // absent: every type
  readonly values?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  /** A number field that also takes a number token (a value that differs by mode). */
  readonly token?: true;
};

const all = undefined;
const boxes: readonly NodeType[] = [
  "frame",
  "field",
  "image",
  "progress",
  "chart",
  "switch",
  "slider",
  "segmented",
  "canvas",
  "instance",
];
const texty: readonly NodeType[] = ["text", "field", "segmented"];
/** An instance lays out its component's root over again with its own layout fields. */
const layouts: readonly NodeType[] = ["frame", "instance"];

export const fields = {
  name: { kind: "text", group: "Content", label: "Layer name", types: all },
  hidden: { kind: "bool", group: "Content", label: "Hidden", types: all },

  // Layout (frames lay out their children)
  dir: {
    kind: "enum",
    group: "Layout",
    label: "Direction",
    values: ["column", "row"],
    types: layouts,
  },
  gap: { kind: "dim", group: "Layout", label: "Gap", types: layouts },
  pad: {
    kind: "pad",
    group: "Layout",
    label: "Padding",
    types: ["frame", "text", "field", "instance"],
  },
  margin: { kind: "margin", group: "Size", label: "Margin", types: all },
  align: {
    kind: "enum",
    group: "Layout",
    label: "Align",
    values: ["start", "center", "end", "stretch", "baseline"],
    types: layouts,
  },
  justify: {
    kind: "enum",
    group: "Layout",
    label: "Distribute",
    values: ["start", "center", "end", "between", "around"],
    types: layouts,
  },
  wrap: { kind: "bool", group: "Layout", label: "Wrap", types: layouts },
  cols: { kind: "number", group: "Layout", label: "Columns", min: 1, max: 12, types: layouts },
  minCol: { kind: "dim", group: "Layout", label: "Min column", min: 1, types: layouts },
  scroll: { kind: "scroll", group: "Layout", label: "Scroll", types: ["frame"] },
  clip: { kind: "bool", group: "Layout", label: "Clip content", types: ["frame"] },
  overlay: {
    kind: "enum",
    group: "Layout",
    label: "Overlay",
    values: ["center", "top", "bottom", "full"],
    types: ["frame"],
  },
  scrim: { kind: "paint", group: "Layout", label: "Scrim", types: ["frame", "image"] },
  safe: { kind: "safe", group: "Layout", label: "Safe area", types: ["frame"] },

  // Size
  w: { kind: "size", group: "Size", label: "Width", types: all },
  h: { kind: "size", group: "Size", label: "Height", types: all },
  minW: { kind: "dim", group: "Size", label: "Min width", types: all },
  maxW: { kind: "dim", group: "Size", label: "Max width", types: all },
  minH: { kind: "dim", group: "Size", label: "Min height", types: all },
  maxH: { kind: "dim", group: "Size", label: "Max height", types: all },
  grow: { kind: "number", group: "Size", label: "Grow", min: 0, max: 100, types: all },
  shrink: { kind: "number", group: "Size", label: "Shrink", min: 0, max: 100, types: all },
  self: {
    kind: "enum",
    group: "Size",
    label: "Align self",
    values: ["auto", "start", "center", "end", "stretch"],
    types: all,
  },

  // Position: any edge pin makes a layer free (absolute) inside its parent
  top: { kind: "dim", group: "Position", label: "Top", types: all },
  right: { kind: "dim", group: "Position", label: "Right", types: all },
  bottom: { kind: "dim", group: "Position", label: "Bottom", types: all },
  left: { kind: "dim", group: "Position", label: "Left", types: all },
  sticky: {
    kind: "enum",
    group: "Position",
    label: "Pinned",
    values: ["top", "bottom"],
    types: all,
  },
  rotate: {
    kind: "number",
    group: "Position",
    label: "Rotation",
    min: -360,
    max: 360,
    types: all,
  },

  // Fill, stroke, effects
  fill: { kind: "paint", group: "Fill", label: "Fill", types: all },
  stroke: { kind: "color", group: "Stroke", label: "Stroke", types: boxes },
  strokeW: { kind: "dim", group: "Stroke", label: "Stroke width", types: [...boxes, "icon"] },
  strokeSides: {
    kind: "enum",
    group: "Stroke",
    label: "Stroke sides",
    values: ["all", "top", "bottom", "left", "right", "x", "y"],
    types: boxes,
  },
  strokeStyle: {
    kind: "enum",
    group: "Stroke",
    label: "Stroke style",
    values: ["solid", "dashed", "dotted"],
    types: boxes,
  },
  radius: { kind: "radius", group: "Fill", label: "Corners", types: boxes },
  shadow: { kind: "shadow", group: "Effects", label: "Shadow", types: boxes },
  dropShadow: {
    kind: "shadow",
    group: "Effects",
    label: "Drop shadow",
    types: ["image", "vector", "icon", "frame", "text", "canvas", "instance"],
  },
  opacity: {
    kind: "number",
    group: "Effects",
    label: "Opacity",
    min: 0,
    max: 1,
    token: true,
    types: all,
  },
  blur: { kind: "dim", group: "Effects", label: "Background blur", types: ["frame"] },
  saturate: {
    kind: "number",
    group: "Effects",
    label: "Backdrop saturate",
    min: 0,
    max: 3,
    types: ["frame"],
  },
  bright: {
    kind: "number",
    group: "Effects",
    label: "Backdrop brightness",
    min: 0,
    max: 2,
    types: ["frame"],
  },
  grain: {
    kind: "number",
    group: "Effects",
    label: "Grain",
    min: 0,
    max: 1,
    types: ["frame", "image"],
  },
  blend: {
    kind: "enum",
    group: "Effects",
    label: "Blend",
    values: [
      "normal",
      "multiply",
      "screen",
      "overlay",
      "soft-light",
      "darken",
      "lighten",
      "plus-lighter",
    ],
    types: all,
  },
  motion: {
    kind: "motion",
    group: "Effects",
    label: "Motion",
    values: ["none", "spin", "pulse", "float", "shimmer"],
    types: all,
  },
  params: {
    kind: "params",
    group: "Content",
    label: "Parameters",
    types: ["canvas"],
  },
  stillAt: {
    kind: "number",
    group: "Content",
    label: "Still time",
    min: 0,
    max: 3600,
    types: ["canvas"],
  },

  // Text
  text: { kind: "text", group: "Content", label: "Text", types: ["text"] },
  runs: { kind: "runs", group: "Text", label: "Styled words", types: ["text"] },
  font: { kind: "font", group: "Text", label: "Type style", types: texty },
  family: { kind: "family", group: "Text", label: "Font", types: texty },
  size: { kind: "dim", group: "Text", label: "Size", types: ["text", "field", "icon", "dots"] },
  weight: { kind: "weight", group: "Text", label: "Weight", types: texty },
  leading: { kind: "dim", group: "Text", label: "Line height", types: texty },
  tracking: { kind: "dim", group: "Text", label: "Letter spacing", types: texty },
  color: {
    kind: "color",
    group: "Text",
    label: "Colour",
    types: [
      "text",
      "field",
      "icon",
      "vector",
      "progress",
      "dots",
      "chart",
      "switch",
      "slider",
      "segmented",
    ],
  },
  textAlign: {
    kind: "enum",
    group: "Text",
    label: "Text align",
    values: ["start", "center", "end"],
    types: texty,
  },
  lines: { kind: "number", group: "Text", label: "Max lines", min: 1, max: 99, types: ["text"] },
  italic: { kind: "bool", group: "Text", label: "Italic", types: texty },
  decoration: {
    kind: "enum",
    group: "Text",
    label: "Decoration",
    values: ["none", "underline", "strike"],
    types: ["text"],
  },
  transform: {
    kind: "enum",
    group: "Text",
    label: "Case",
    values: ["none", "upper", "lower"],
    types: ["text"],
  },
  digits: {
    kind: "enum",
    group: "Text",
    label: "Digits",
    values: ["proportional", "tabular"],
    types: texty,
  },
  nowrap: { kind: "bool", group: "Text", label: "Single line", types: ["text"] },
  breaks: {
    kind: "enum",
    group: "Text",
    label: "Line breaks",
    values: ["normal", "pretty", "balance"],
    types: ["text"],
  },

  // Content of the other primitives
  icon: { kind: "icon", group: "Content", label: "Icon", types: ["icon"] },
  src: { kind: "asset", group: "Content", label: "Picture", types: ["image"] },
  prompt: { kind: "text", group: "Content", label: "Image brief", types: ["image"] },
  svg: { kind: "svg", group: "Content", label: "Vector SVG", types: ["vector"] },
  viewBox: { kind: "viewBox", group: "Content", label: "View box", types: ["vector"] },
  fit: {
    kind: "enum",
    group: "Content",
    label: "Fit",
    values: ["cover", "contain", "fill"],
    types: ["image", "vector"],
  },
  placeholder: { kind: "text", group: "Content", label: "Placeholder", types: ["field"] },
  value: {
    kind: "text",
    group: "Content",
    label: "Value",
    types: ["field", "progress", "switch", "slider", "segmented"],
  },
  invalid: { kind: "bool", group: "Content", label: "Invalid", types: ["field"] },
  remember: {
    kind: "text",
    group: "Content",
    label: "Remember as",
    types: ["field", "switch", "slider", "segmented"],
  },
  shows: { kind: "text", group: "Content", label: "Show remembered", types: ["text"] },
  of: { kind: "text", group: "Content", label: "Component", types: ["instance"] },
  repeat: { kind: "text", group: "Content", label: "Repeat for", types: ["frame"] },
  chart: {
    kind: "enum",
    group: "Content",
    label: "Chart type",
    values: ["line", "area", "bar", "donut", "sparkline"],
    types: ["chart"],
  },
  series: { kind: "series", group: "Content", label: "Data", types: ["chart"] },
  labels: { kind: "labels", group: "Content", label: "Labels", types: ["chart", "segmented"] },
  grid: { kind: "bool", group: "Content", label: "Grid lines", types: ["chart"] },
  curve: {
    kind: "enum",
    group: "Content",
    label: "Curve",
    values: ["smooth", "linear", "step"],
    types: ["chart"],
  },

  // Access
  label: { kind: "text", group: "Access", label: "Accessible name", types: all },

  // Widths: this layer's fields from a breakpoint up (mobile-first)
  at: { kind: "at", group: "Size", label: "At widths", types: all },
} as const satisfies Record<string, FieldSpec>;

export type FieldName = keyof typeof fields;
export const fieldNames = Object.keys(fields) as FieldName[];

export function isFieldName(name: string): name is FieldName {
  return Object.hasOwn(fields, name);
}

export function fieldAllowed(type: NodeType, name: FieldName): boolean {
  const spec: FieldSpec = fields[name];
  return spec.types === undefined || spec.types.includes(type);
}

export function fieldsFor(type: NodeType): readonly FieldName[] {
  return fieldNames.filter((name) => fieldAllowed(type, name));
}
