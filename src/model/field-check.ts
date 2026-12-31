// Each layer field's own check (its value's shape, not what it points at), the CSS words
// agents reach for, and the patterns IDs and token names follow.
import { record } from "./check-context.js";
import { type FieldName, type FieldSpec, fields, isFieldName, type NodeType } from "./fields.js";
import { isValidMotionRef, motionLimits, motionParamNamePattern } from "./motions.js";
import { isPictureByMode } from "./picture-modes.js";
import { joinRuns, normalizeRuns, type RunStyleKey, runStyleKeys } from "./runs.js";
import { tokenNamePattern, tokenPath } from "./tokens.js";
import { limits } from "./types.js";
import { validateVectorSvg, validateViewBox } from "./vector-safe.js";

export const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export { tokenNamePattern };

const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const fn = /^(?:rgb|rgba|hsl|hsla|oklch|oklab|color-mix)\([0-9a-z.,%\s/+-]*\)$/i;
const paintFn = /^(?:linear|radial|conic)-gradient\([#0-9a-z.,%\s/(){}_-]*\)$/i;
const safeCss = /^[#0-9a-z.,%\s/(){}_-]*$/i;
export const familyPattern = /^[A-Za-z0-9][A-Za-z0-9 -]{0,63}$/;

/** CSS words agents reach for, mapped to the field that does the job. */
export const aliases: Readonly<Record<string, FieldName>> = {
  padding: "pad",
  background: "fill",
  backgroundColor: "fill",
  bg: "fill",
  border: "stroke",
  borderColor: "stroke",
  borderWidth: "strokeW",
  borderRadius: "radius",
  cornerRadius: "radius",
  fontSize: "size",
  fontWeight: "weight",
  fontFamily: "family",
  lineHeight: "leading",
  letterSpacing: "tracking",
  width: "w",
  height: "h",
  minWidth: "minW",
  maxWidth: "maxW",
  minHeight: "minH",
  maxHeight: "maxH",
  direction: "dir",
  flexDirection: "dir",
  justifyContent: "justify",
  alignItems: "align",
  alignSelf: "self",
  flexGrow: "grow",
  flexShrink: "shrink",
  content: "text",
  textColor: "color",
  textTransform: "transform",
  boxShadow: "shadow",
  columns: "cols",
  ariaLabel: "label",
  alt: "label",
  name_: "name",
};

export function isColorLiteral(value: string): boolean {
  return (
    hex.test(value) ||
    fn.test(value) ||
    value === "transparent" ||
    value === "currentColor" ||
    value === "white" ||
    value === "black"
  );
}

type Check = (value: unknown) => string | undefined;

const pictureByModeOk = (value: unknown) =>
  isPictureByMode(value) &&
  Object.keys(value).length > 0 &&
  Object.keys(value).length <= limits.modes &&
  Object.entries(value).every(([mode, id]) => idPattern.test(mode) && idPattern.test(id));

export const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
export const dimOk = (
  value: unknown,
  min: number = -limits.position,
  max: number = limits.position,
) => tokenPath(value) !== undefined || (finite(value) && value >= min && value <= max);
const lists = (value: unknown, sizes: readonly number[], min: number) =>
  Array.isArray(value) && sizes.includes(value.length) && value.every((item) => dimOk(item, min));

export function checker(spec: FieldSpec): Check {
  switch (spec.kind) {
    case "text":
      return (v) =>
        typeof v === "string" && [...v].length <= limits.text
          ? undefined
          : "is text (up to 4000 characters)";
    case "bool":
      return (v) => (typeof v === "boolean" ? undefined : "is true or false");
    case "number":
      return (v) =>
        (spec.token && tokenPath(v)) ||
        (finite(v) && v >= (spec.min ?? -1e6) && v <= (spec.max ?? 1e6))
          ? undefined
          : `is a number from ${spec.min ?? "-1e6"} to ${spec.max ?? "1e6"}${spec.token ? " or a number token" : ""}`;
    case "dim":
      return (v) =>
        dimOk(v, spec.min ?? -limits.position, spec.max ?? limits.position)
          ? undefined
          : spec.min !== undefined
            ? `is a number of px from ${spec.min} or a dimension token like {space.4}`
            : "is a number of px or a dimension token like {space.4}";
    case "size":
      return (v) =>
        v === "hug" || v === "fill" || dimOk(v, 0)
          ? undefined
          : `is "hug", "fill", a number of px or a dimension token`;
    case "pad":
      return (v) =>
        dimOk(v, 0) || lists(v, [2, 3, 4], 0)
          ? undefined
          : "is px, [vertical, horizontal], [top, sides, bottom] or [top, right, bottom, left]";
    case "margin":
      return (v) =>
        dimOk(v) || lists(v, [2, 3, 4], -limits.position)
          ? undefined
          : "is px (may be negative), [vertical, horizontal], [top, sides, bottom] or [top, right, bottom, left]";
    case "radius":
      return (v) =>
        dimOk(v, 0) || lists(v, [4], 0)
          ? undefined
          : "is px or [top-left, top-right, bottom-right, bottom-left]";
    case "color":
      return (v) =>
        typeof v === "string" && (tokenPath(v) || isColorLiteral(v))
          ? undefined
          : "is a colour (#rrggbb, rgb(), hsl(), transparent) or a colour token like {color.text}";
    case "paint": {
      const single = (item: unknown) =>
        typeof item === "string" &&
        (tokenPath(item) !== undefined ||
          isColorLiteral(item) ||
          (paintFn.test(item) && !/url/i.test(item)));
      return (v) =>
        single(v) || (Array.isArray(v) && v.length >= 1 && v.length <= 4 && v.every(single))
          ? undefined
          : "is a colour, a colour token, a linear-/radial-/conic-gradient(…), or a stack of up to 4 paints";
    }
    case "shadow":
      return (v) =>
        typeof v === "string" &&
        v.length <= 300 &&
        (tokenPath(v) || v === "none" || (safeCss.test(v) && !/url/i.test(v)))
          ? undefined
          : `is "x y blur spread colour" (several separated by commas), "none" or a shadow token`;
    case "font":
      return (v) => (tokenPath(v) ? undefined : "is a typography token like {type.body}");
    case "family":
      return (v) =>
        typeof v === "string" && (tokenPath(v) || familyPattern.test(v))
          ? undefined
          : "is a font family name or a fontFamily token";
    case "weight":
      return (v) =>
        tokenPath(v) || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000)
          ? undefined
          : "is 100 to 900 or a fontWeight token";
    case "enum":
      return (v) =>
        typeof v === "string" && spec.values?.includes(v)
          ? undefined
          : `is one of ${spec.values?.join(", ")}`;
    case "icon":
      return (v) =>
        typeof v === "string" && /^[a-z0-9-]{1,64}(:[a-z0-9-]{1,64})?$/.test(v)
          ? undefined
          : "is an icon name from kit icons (for example arrow-up or matter:mark)";
    case "asset":
      return (v) =>
        (typeof v === "string" && idPattern.test(v)) || pictureByModeOk(v)
          ? undefined
          : 'is a picture ID from the file\'s assets, or one per mode like { "light": id, "dark": id }';
    case "svg":
      return validateVectorSvg;
    case "viewBox":
      return validateViewBox;
    case "safe":
      return (v) =>
        v === true || v === "top" || v === "bottom" ? undefined : 'is true, "top" or "bottom"';
    case "scroll":
      return (v) =>
        typeof v === "boolean" || v === "end" || (finite(v) && v >= 0 && v <= limits.position)
          ? undefined
          : 'is true, false, a number of px to show it scrolled by, or "end"';
    case "at":
      return (v) =>
        record(v) && Object.values(v).every(record)
          ? undefined
          : 'is { breakpoint: { field: value } }, like { "desk": { "dir": "row" } }';
    case "runs":
      return runsProblem;
    case "series": {
      const numsOk = (arr: unknown) =>
        Array.isArray(arr) &&
        arr.length >= 1 &&
        arr.length <= 60 &&
        arr.every((n) => finite(n) && Math.abs(n) <= 1e9);
      const itemOk = (item: unknown) =>
        record(item) &&
        numsOk(item.values) &&
        (item.name === undefined ||
          (typeof item.name === "string" && [...item.name].length <= 40)) &&
        (item.color === undefined ||
          (typeof item.color === "string" &&
            (tokenPath(item.color) !== undefined || isColorLiteral(item.color))));
      return (v) =>
        numsOk(v) || (Array.isArray(v) && v.length >= 1 && v.length <= 6 && v.every(itemOk))
          ? undefined
          : "is 1–60 numbers or 1–6 series [{ name?, values: number[], color? }]";
    }
    case "labels":
      return (v) =>
        Array.isArray(v) &&
        v.length >= 1 &&
        v.length <= 60 &&
        v.every((item) => typeof item === "string" && [...item].length <= 40)
          ? undefined
          : "is a list of 1–60 short text labels";
    case "motion":
      return (v) =>
        typeof v === "string" && spec.values?.includes(v)
          ? undefined
          : `is one of ${spec.values?.join(", ")}`;
    case "params":
      return (v) => {
        if (!record(v)) return "is an object of { name: string | number | boolean } parameters";
        const entries = Object.entries(v);
        if (entries.length > motionLimits.maxParams)
          return `holds at most ${motionLimits.maxParams} parameters`;
        for (const [key, item] of entries) {
          if (!motionParamNamePattern.test(key)) return `has invalid parameter name "${key}"`;
          const ok =
            typeof item === "string" ||
            typeof item === "boolean" ||
            (typeof item === "number" && Number.isFinite(item));
          if (!ok) return `parameter "${key}" must be text, a finite number, or true/false`;
        }
        return undefined;
      };
  }
}

/** What each style a run may carry is checked as: the layer field of the same kind. */
export const runFieldOf: Readonly<Record<RunStyleKey, FieldName>> = {
  weight: "weight",
  family: "family",
  size: "size",
  fill: "color",
  italic: "italic",
  chip: "color",
};
const runKeys = new Set<string>(["text", ...runStyleKeys]);
const runShape = 'is a list of words or { "text", weight?, family?, size?, fill?, italic?, chip? }';

function runsProblem(value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return `${runShape}; null takes them away`;
  if (value.length > limits.runs) return `holds at most ${limits.runs} runs`;
  for (const [index, run] of value.entries()) {
    const at = `at run ${index + 1}:`;
    if (typeof run === "string") {
      if (!run) return `${at} give it words`;
      continue;
    }
    if (!record(run) || typeof run.text !== "string") return `${at} ${runShape}`;
    if (!run.text) return `${at} give it words`;
    for (const [key, field] of Object.entries(run)) {
      if (key === "text") continue;
      if (!runKeys.has(key)) return `${at} ${key} isn't a run style (${runStyleKeys.join(", ")})`;
      const problem = checks[runFieldOf[key as RunStyleKey]](field);
      if (problem) return `${at} ${key} ${problem}`;
    }
  }
  return undefined;
}

// Filled below; a run's styles are checked by the same checks once it is.
const checks: Record<FieldName, Check> = Object.fromEntries(
  Object.entries(fields).map(([name, spec]) => [name, checker(spec)]),
) as Record<FieldName, Check>;

export function checkField(
  name: FieldName,
  value: unknown,
  nodeType?: NodeType,
): string | undefined {
  if (name === "motion" && nodeType === "canvas") {
    return typeof value === "string" && isValidMotionRef(value)
      ? undefined
      : "is a motion ID from the file's motions";
  }
  if (name === "value" && typeof value !== "string")
    return 'is words: a switch takes "on" or "off", progress and slider "0" to "100", segmented one of its labels';
  return checks[name](value);
}

/** Rename the CSS-like fields agents reach for; everything else passes through unchanged.
 * Runs given without their text make it: joined, their words are the text. */
export function normalizeNode(value: unknown): unknown {
  if (!record(value)) return value;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (key === "runs" && Array.isArray(field)) {
      const runs = normalizeRuns(field);
      if (runs !== field) changed = true;
      // Text the runs make sits where they were written, after the layer's id and type.
      const words = runs.every(
        (run) => typeof run === "string" || (record(run) && typeof run.text === "string"),
      );
      if (value.text === undefined && value.type === "text" && words) {
        out.text = joinRuns(runs as Parameters<typeof joinRuns>[0]);
        changed = true;
      }
      out.runs = runs;
      continue;
    }
    if (key === "children" && Array.isArray(field)) {
      const children = field.map(normalizeNode);
      if (children.some((child, index) => child !== field[index])) changed = true;
      out.children = children;
      continue;
    }
    const target = !isFieldName(key) && Object.hasOwn(aliases, key) ? aliases[key] : undefined;
    if (target && !Object.hasOwn(value, target)) {
      out[target] = field;
      changed = true;
    } else out[key] = field;
  }
  return changed ? out : value;
}
