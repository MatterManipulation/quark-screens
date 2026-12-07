// Part IDs and plain-word clash labels shared by the three-way merge, partial Keep,
// the clash dialog and the agent's outline/feedback lines.
import { allScreens, pageOf, screenById } from "./edit.js";
import { type FieldName, fields, isFieldName } from "./fields.js";
import { effectiveComponents, effectiveTokens } from "./library-view.js";
import { runOf } from "./runs.js";
import { findNode, findParent, stateTree } from "./states.js";
import { tokenValue } from "./tokens.js";
import type { Components, DesignFile, Node, RunValue, Screen } from "./types.js";
import { tokenPath } from "./validate.js";

export type ParsedPart =
  | {
      readonly kind: "layer";
      readonly screen: string;
      readonly state?: string;
      readonly layer: string;
      readonly field?: string;
    }
  | {
      readonly kind: "state";
      readonly screen: string;
      readonly state: string;
      readonly field?: string;
    }
  | { readonly kind: "screen"; readonly screen: string; readonly field?: string }
  | { readonly kind: "breakpoints"; readonly key?: string }
  | { readonly kind: "other"; readonly prefix: string; readonly key: string };

/** Build a layer or layer-field part ID: `layer:<screen>[@<state>]/<layer>[.<field>]`. */
export function layerPartId(
  screen: string,
  layer: string,
  options: { readonly state?: string; readonly field?: string } = {},
): string {
  const scope = options.state ? `${screen}@${options.state}` : screen;
  return options.field ? `layer:${scope}/${layer}.${options.field}` : `layer:${scope}/${layer}`;
}

/** Build a state or state-metadata part ID: `state:<screen>/<state>[.<field>]`. */
export function statePartId(screen: string, state: string, field?: string): string {
  return field ? `state:${screen}/${state}.${field}` : `state:${screen}/${state}`;
}

/** Build a screen-level field part ID: `screen:<screen>.<field>`. */
export function screenFieldPartId(screen: string, field: string): string {
  return `screen:${screen}.${field}`;
}

/** Build a per-breakpoint part ID: `breakpoints.<key>`. */
export function breakpointPartId(key: string): string {
  return `breakpoints.${key}`;
}

/** Parse any part ID into its structured shape. */
export function parsePartId(part: string): ParsedPart {
  if (part === "breakpoints") return { kind: "breakpoints" };
  if (part.startsWith("breakpoints.")) return { kind: "breakpoints", key: part.slice(12) };
  const cut = part.indexOf(":");
  if (cut < 0) return { kind: "other", prefix: part, key: "" };
  const prefix = part.slice(0, cut);
  const rest = part.slice(cut + 1);
  if (prefix === "layer") {
    const slash = rest.indexOf("/");
    if (slash > 0) {
      const scope = rest.slice(0, slash);
      const tail = rest.slice(slash + 1);
      const at = scope.indexOf("@");
      const screen = at >= 0 ? scope.slice(0, at) : scope;
      const state = at >= 0 ? scope.slice(at + 1) : undefined;
      const dot = tail.indexOf(".");
      const layer = dot >= 0 ? tail.slice(0, dot) : tail;
      const field = dot >= 0 ? tail.slice(dot + 1) : undefined;
      return { kind: "layer", screen, ...(state && { state }), layer, ...(field && { field }) };
    }
  }
  if (prefix === "state") {
    const slash = rest.indexOf("/");
    if (slash > 0) {
      const screen = rest.slice(0, slash);
      const tail = rest.slice(slash + 1);
      const dot = tail.indexOf(".");
      const state = dot >= 0 ? tail.slice(0, dot) : tail;
      const field = dot >= 0 ? tail.slice(dot + 1) : undefined;
      return { kind: "state", screen, state, ...(field && { field }) };
    }
  }
  if (prefix === "screen") {
    const dot = rest.indexOf(".");
    if (dot > 0) return { kind: "screen", screen: rest.slice(0, dot), field: rest.slice(dot + 1) };
    return { kind: "screen", screen: rest };
  }
  return { kind: "other", prefix, key: rest };
}

/** Whether a `PartFilter` selects `part` directly or through an enclosing whole-screen/state/layer part. */
export function wantsPart(only: ((part: string) => boolean) | undefined, part: string): boolean {
  if (!only) return true;
  if (only(part)) return true;
  const parsed = parsePartId(part);
  if (parsed.kind === "layer") {
    if (parsed.field && only(layerPartId(parsed.screen, parsed.layer, { state: parsed.state })))
      return true;
    // Note: only whole state existence (`state:<screen>/<state>`), never state metadata (`state:<screen>/<state>.name`).
    if (parsed.state && only(statePartId(parsed.screen, parsed.state))) return true;
    return only(`screen:${parsed.screen}`);
  }
  if (parsed.kind === "state") {
    if (parsed.field && only(statePartId(parsed.screen, parsed.state))) return true;
    return only(`screen:${parsed.screen}`);
  }
  if (parsed.kind === "screen" && parsed.field) return only(`screen:${parsed.screen}`);
  if (parsed.kind === "breakpoints" && parsed.key) return only("breakpoints");
  return false;
}

const nodeKindNames: Readonly<Record<string, string>> = {
  frame: "Frame",
  text: "Text",
  icon: "Icon",
  image: "Picture",
  field: "Field",
  progress: "Progress",
  dots: "Working dots",
  canvas: "Motion canvas",
  instance: "Instance",
};

const screenFieldLabels: Readonly<Record<string, string>> = {
  page: "Page",
  name: "Name",
  w: "Width",
  h: "Height",
  x: "X",
  y: "Y",
  mode: "Mode",
  ends: "Ends flow",
  ready: "Ready",
  ref: "Reference",
  refs: "References",
  widths: "Widths",
  insets: "Safe areas",
  data: "Sample data",
  under: "Under",
};

const stateFieldLabels: Readonly<Record<string, string>> = {
  name: "Name",
  ends: "Ends flow",
  keyboard: "Keyboard",
  data: "Sample data",
  under: "Under",
};

function readableId(id: string): string | undefined {
  const own = id.split("/").at(-1) ?? "";
  if (own === "root") return "Root";
  const generated = /^(frame|layer|node|f|l|t)-?\d+$/i.test(own) || own.length < 2;
  if (!generated && /[a-z]/i.test(own)) {
    const words = own
      .replace(/[-_]+/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .trim()
      .toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return undefined;
}

/** Plain-word name for a layer: explicit name, component name, readable ID, or kind. */
export function layerLabel(
  node: Node | undefined,
  id: string,
  options: { readonly components?: Components; readonly avoidText?: boolean } = {},
): string {
  if (typeof node?.name === "string" && node.name.trim()) return node.name.trim();
  const drawn = node?.type === "instance" ? options.components?.[String(node.of)] : undefined;
  if (drawn) return drawn.name;
  const fromId = readableId(id);
  if (fromId) return fromId;
  if (
    !options.avoidText &&
    node?.type === "text" &&
    typeof node.text === "string" &&
    node.text.trim()
  )
    return node.text.trim().slice(0, 36);
  if (node?.type === "icon" && typeof node.icon === "string")
    return node.icon.replace(/^matter:/, "");
  if (node?.type === "field" && typeof node.placeholder === "string" && node.placeholder.trim())
    return node.placeholder.trim();
  if (typeof node?.label === "string" && node.label.trim()) return node.label.trim();
  return (node && nodeKindNames[node.type]) || id;
}

/** Plain-word label for a layer field (from the field registry, plus place/props/over). */
export function fieldLabel(field: string): string {
  if (isFieldName(field)) return fields[field].label;
  if (field === "place") return "Position";
  if (field === "props") return "Properties";
  if (field === "over") return "Overrides";
  return field;
}

const multiScreen = (a: DesignFile, b: DesignFile): boolean =>
  new Set([...allScreens(a).map((s) => s.id), ...allScreens(b).map((s) => s.id)]).size > 1;

/** Plain-word title for any clash part ID. */
export function clashTitle(
  part: string,
  primary: DesignFile,
  secondary: DesignFile,
  fallback?: string,
): string {
  const parsed = parsePartId(part);
  const showScreen = multiScreen(primary, secondary);
  if (parsed.kind === "layer") {
    const scrA = screenById(primary, parsed.screen);
    const scrB = screenById(secondary, parsed.screen);
    const screenName = (scrA ?? scrB)?.name ?? parsed.screen;
    const stateObj = parsed.state
      ? (scrA?.states?.find((s) => s.id === parsed.state) ??
        scrB?.states?.find((s) => s.id === parsed.state))
      : undefined;
    const stateName = parsed.state ? (stateObj?.name ?? parsed.state) : undefined;
    const node =
      (scrA && findNode(stateTree(scrA, parsed.state), parsed.layer)) ??
      (scrB && findNode(stateTree(scrB, parsed.state), parsed.layer));
    const layer = layerLabel(node, parsed.layer, {
      components: effectiveComponents(primary) ?? effectiveComponents(secondary),
      avoidText: parsed.field === "text" || parsed.field === "runs",
    });
    const scope =
      showScreen && stateName
        ? `${screenName} › ${stateName}`
        : showScreen
          ? screenName
          : stateName;
    const field = parsed.field ? fieldLabel(parsed.field) : undefined;
    const tail = field && field !== layer ? [layer, field] : [layer];
    return [scope, ...tail].filter(Boolean).join(" · ");
  }
  if (parsed.kind === "state") {
    const screenA = screenById(primary, parsed.screen);
    const screenB = screenById(secondary, parsed.screen);
    const screenName = (screenA ?? screenB)?.name ?? parsed.screen;
    const stateName =
      screenA?.states?.find((s) => s.id === parsed.state)?.name ??
      screenB?.states?.find((s) => s.id === parsed.state)?.name ??
      parsed.state;
    const head = showScreen ? `${screenName} › ${stateName}` : stateName;
    const field = parsed.field ? (stateFieldLabels[parsed.field] ?? parsed.field) : undefined;
    return field ? `${head} · ${field}` : head;
  }
  if (parsed.kind === "screen") {
    const screen = screenById(primary, parsed.screen) ?? screenById(secondary, parsed.screen);
    const baseName = screen?.name ?? fallback ?? parsed.screen;
    const field = parsed.field ? (screenFieldLabels[parsed.field] ?? parsed.field) : undefined;
    return field ? `${baseName} · ${field}` : baseName;
  }
  if (parsed.kind === "breakpoints") return parsed.key ? `Widths · ${parsed.key}` : "Widths";
  if (parsed.prefix === "token") return parsed.key;
  if (parsed.prefix === "component")
    return (
      primary.components?.[parsed.key]?.name ??
      secondary.components?.[parsed.key]?.name ??
      parsed.key
    );
  if (parsed.prefix === "library") {
    const library = primary.libraries?.[parsed.key] ?? secondary.libraries?.[parsed.key];
    return library ? `Library ${library.title}` : `Library ${parsed.key}`;
  }
  if (parsed.prefix === "motion")
    return (
      primary.motions?.[parsed.key]?.name ?? secondary.motions?.[parsed.key]?.name ?? parsed.key
    );
  if (parsed.prefix === "page")
    return (
      primary.pages.find((p) => p.id === parsed.key)?.name ??
      secondary.pages.find((p) => p.id === parsed.key)?.name ??
      parsed.key
    );
  if (parsed.prefix === "brief") return "The brief";
  return fallback ?? (parsed.key || parsed.prefix);
}

const ordinal = (index: number): string => {
  const n = index + 1;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  return mod10 === 1 ? `${n}st` : mod10 === 2 ? `${n}nd` : mod10 === 3 ? `${n}rd` : `${n}th`;
};

/** Describe where a layer sits inside its parent ("1st in Card"). */
export function placeWords(doc: DesignFile, screen: Screen, tree: Node, layerId: string): string {
  if (tree.id === layerId) return "Root";
  const parent = findParent(tree, layerId);
  if (!parent) return "Removed";
  const index = (parent.children ?? []).findIndex((child) => child.id === layerId);
  const parentName =
    parent.id === tree.id
      ? screen.name
      : layerLabel(parent, parent.id, { components: effectiveComponents(doc) });
  return `${ordinal(Math.max(0, index))} in ${parentName}`;
}

const quote = (text: string, most = 48): string => {
  const trimmed = [...text].length > most ? `${[...text].slice(0, most - 1).join("")}…` : text;
  return `'${trimmed}'`;
};

const shortDim = (value: unknown): string => {
  if (typeof value === "number") return `${value} px`;
  const path = tokenPath(value);
  return path ?? String(value);
};

/** Readable formatting of styled text runs so formatting-only clashes never look identical. */
export function formatRuns(runs: readonly RunValue[]): string {
  return runs
    .map((entry) => {
      const run = runOf(entry);
      const attrs: string[] = [];
      let text = run.text;
      if (run.chip) {
        text = `\`${text}\``;
        attrs.push(`chip ${tokenPath(run.chip) ?? run.chip}`);
      }
      if (run.weight !== undefined) {
        if (run.weight === 700) text = `**${text}**`;
        else if (typeof run.weight === "number" && run.weight >= 600) {
          text = `**${text}**`;
          attrs.push(`weight ${run.weight}`);
        } else {
          attrs.push(`weight ${tokenPath(run.weight) ?? String(run.weight)}`);
        }
      }
      if (run.italic) text = `*${text}*`;
      if (run.family) attrs.push(tokenPath(run.family) ?? run.family);
      if (run.size !== undefined) attrs.push(shortDim(run.size));
      if (run.fill) attrs.push(tokenPath(run.fill) ?? run.fill);
      if (attrs.length === 0) return text;
      const wrapped = text === run.text ? `[${text}]` : text;
      return `${wrapped} (${attrs.join(", ")})`;
    })
    .join("");
}

/** Plain-word rendering of a layer field value (for clash dialogs and agent clash lines). */
export function fieldValueWords(
  doc: DesignFile,
  field: string,
  value: unknown,
  mode: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (field === "text" && typeof value === "string") return value;
  if (field === "runs" && Array.isArray(value)) return formatRuns(value as readonly RunValue[]);
  if (field === "hidden") return value ? "Hidden" : "Shown";
  if (field === "opacity" && typeof value === "number") return `${Math.round(value * 100)}%`;
  if (field === "rotate" && typeof value === "number") return `${value}°`;
  if (isFieldName(field)) {
    const spec = fields[field as FieldName];
    if (spec.kind === "bool") return value ? "On" : "Off";
    if (spec.kind === "dim" || spec.kind === "size")
      return value === "hug" || value === "fill" ? value : shortDim(value);
    if (spec.kind === "pad" || spec.kind === "margin" || spec.kind === "radius")
      return Array.isArray(value) ? value.map(shortDim).join(", ") : shortDim(value);
    if (spec.kind === "color" || spec.kind === "paint") {
      const path = tokenPath(value);
      if (path) {
        const resolved = tokenValue(effectiveTokens(doc), path, mode);
        return typeof resolved === "string" ? `${resolved} (${path})` : path;
      }
      return String(value);
    }
    if (spec.kind === "asset") {
      const id =
        typeof value === "string"
          ? value
          : typeof value === "object" && value !== null
            ? ((value as Record<string, string>)[mode] ?? Object.values(value)[0])
            : undefined;
      return id ? (doc.assets?.[id]?.name ?? id) : "Picture";
    }
    if (spec.kind === "at" && typeof value === "object" && value !== null) {
      return Object.entries(value as Record<string, Record<string, unknown>>)
        .map(
          ([bp, map]) =>
            `${bp}: ${Object.entries(map)
              .map(([k, v]) => `${fieldLabel(k)} ${String(v)}`)
              .join(", ")}`,
        )
        .join("; ");
    }
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(", ");
  }
  return String(value);
}

/** Concise one-side text for a clash part (used in agent text: outline, feedback). */
export function clashValueBrief(
  doc: DesignFile,
  part: string,
  mode: string,
  other?: DesignFile,
): string {
  const parsed = parsePartId(part);
  if (parsed.kind === "layer") {
    const screen = screenById(doc, parsed.screen);
    if (!screen) return "removed";
    const tree = stateTree(screen, parsed.state);
    const node = findNode(tree, parsed.layer);
    if (!node) return "removed";
    if (!parsed.field) {
      return node.type === "text" && typeof node.text === "string"
        ? quote(node.text)
        : `${nodeKindNames[node.type] ?? node.type} kept`;
    }
    if (parsed.field === "place") return placeWords(doc, screen, tree, parsed.layer);
    const raw = (node as Record<string, unknown>)[parsed.field];
    if (raw === undefined) return "cleared";
    if (parsed.field === "text" && typeof raw === "string") return quote(raw);
    if (parsed.field === "runs" && Array.isArray(raw))
      return quote(formatRuns(raw as readonly RunValue[]));
    return fieldValueWords(doc, parsed.field, raw, mode) ?? "cleared";
  }
  if (parsed.kind === "state") {
    const state = screenById(doc, parsed.screen)?.states?.find((s) => s.id === parsed.state);
    if (!state) return "removed";
    if (parsed.field === "name") return quote(state.name);
    if (parsed.field === "ends") return state.ends ? "ends flow" : "continues";
    if (parsed.field === "keyboard") return state.keyboard ? "keyboard shown" : "hidden";
    return quote(state.name);
  }
  if (parsed.kind === "screen") {
    const screen = screenById(doc, parsed.screen);
    if (!screen) return "removed";
    if (parsed.field === "page") return `page ${quote(pageOf(doc, parsed.screen)?.name ?? "")}`;
    if (parsed.field === "name") return quote(screen.name);
    if (parsed.field === "w") return `${screen.w} px`;
    if (parsed.field === "h") return screen.h === "hug" ? "hug" : `${screen.h} px`;
    if (parsed.field === "mode") return screen.mode ?? "default mode";
    if (other && screenById(other, parsed.screen)) return quote(screen.name);
    return quote(screen.name);
  }
  if (parsed.kind === "breakpoints") {
    if (parsed.key) {
      const w = doc.breakpoints?.[parsed.key];
      return w !== undefined ? `${w} px` : "removed";
    }
    const entries = Object.entries(doc.breakpoints ?? {});
    return entries.length ? entries.map(([k, v]) => `${k} ${v}`).join(", ") : "none";
  }
  if (parsed.prefix === "token") {
    const token = doc.tokens.set[parsed.key];
    if (!token) return "removed";
    const value = tokenValue(effectiveTokens(doc), parsed.key, mode);
    return value === undefined
      ? "unset"
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  }
  if (parsed.prefix === "motion") {
    const motion = doc.motions?.[parsed.key];
    return motion ? quote(motion.name) : "removed";
  }
  return "changed";
}

/** Brief agent-facing lines for clashes between the person's `current` and the agent's `proposed`. */
export function clashSummaryLines(
  clashParts: readonly string[],
  current: DesignFile,
  proposed: DesignFile,
  limit = 4,
): readonly string[] {
  const mode = current.tokens.modes[0] ?? "light";
  const shown = clashParts.slice(0, limit).map((part) => {
    const title = clashTitle(part, current, proposed);
    const person = clashValueBrief(current, part, mode, proposed);
    const agent = clashValueBrief(proposed, part, mode, current);
    return `${title}: person ${person}, yours ${agent}`;
  });
  if (clashParts.length > limit) shown.push(`and ${clashParts.length - limit} more`);
  return shown;
}
