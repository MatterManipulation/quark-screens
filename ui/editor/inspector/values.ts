// Pure helpers for the inspector: what a selection shares, how typed values parse,
// how box sides pack, and which tokens a raw value could be. No React here.
import {
  type FieldGroup,
  type FieldName,
  fields,
  fieldsFor,
  type NodeType,
} from "../../../src/model/fields.js";
import { tokenValue } from "../../../src/model/tokens.js";
import type { Dim, Node, Screen, TokenRef, Tokens, Typography } from "../../../src/model/types.js";
import { isColorLiteral, tokenPath } from "../../../src/model/validate.js";

/** Several layers disagree on a field. */
export const MIXED: unique symbol = Symbol("mixed");
export type Mixed = typeof MIXED;

export function isMixed(value: unknown): value is Mixed {
  return value === MIXED;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The value every node shares for a field, `undefined` when none sets it, or MIXED. */
export function commonValue(nodes: readonly Node[], name: FieldName): unknown {
  const values = nodes.map((node) => (node as Record<string, unknown>)[name]);
  const first = values[0];
  return values.every((value) => sameValue(value, first)) ? first : MIXED;
}

/** Fields every selected type takes. */
export function commonFields(types: readonly NodeType[]): readonly FieldName[] {
  const [first, ...rest] = [...new Set(types)];
  if (!first) return [];
  const shared = new Set(fieldsFor(first));
  for (const type of rest) {
    const own = new Set(fieldsFor(type));
    for (const name of shared) if (!own.has(name)) shared.delete(name);
  }
  return [...shared];
}

export function groupFields(names: readonly FieldName[], group: FieldGroup): readonly FieldName[] {
  return names.filter((name) => fields[name].group === group);
}

/** One undo step's words: "Change gap". */
export function changeLabel(name: FieldName): string {
  return `Change ${fields[name].label.toLowerCase()}`;
}

// ─── Numbers ────────────────────────────────────────────────────────────────

export type Parsed =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "token"; readonly value: TokenRef }
  | { readonly kind: "clear" }
  | { readonly kind: "invalid" };

const plain = /^-?(?:\d+\.?\d*|\.\d+)$/;
const sum = /^(-?(?:\d+\.?\d*|\.\d+))\s*([+\-*/])\s*(-?(?:\d+\.?\d*|\.\d+))$/;

/** What a person typed in a number field: a number (with "px" or one sum like 12+4),
 * a token ({space.4}), nothing (clear), or something that isn't a number. */
export function parseNumber(text: string): Parsed {
  const raw = text.trim().replace(/px$/i, "").trim();
  if (raw === "") return { kind: "clear" };
  if (tokenPath(raw)) return { kind: "token", value: raw as TokenRef };
  if (plain.test(raw)) return { kind: "number", value: Number(raw) };
  const parts = sum.exec(raw);
  if (parts) {
    const a = Number(parts[1]);
    const b = Number(parts[3]);
    const value =
      parts[2] === "+" ? a + b : parts[2] === "-" ? a - b : parts[2] === "*" ? a * b : a / b;
    if (Number.isFinite(value)) return { kind: "number", value: round(value) };
  }
  return { kind: "invalid" };
}

/** Rounds away float noise (0.1 + 0.2) without losing a designer's decimals. */
export function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function clamp(value: number, min = -Infinity, max = Infinity): number {
  return Math.min(max, Math.max(min, value));
}

/** One arrow press: ±step, ±10×step with Shift. */
export function stepNumber(
  value: number,
  direction: 1 | -1,
  big: boolean,
  options: { readonly step?: number; readonly min?: number; readonly max?: number } = {},
): number {
  const step = (options.step ?? 1) * (big ? 10 : 1);
  return clamp(round(value + direction * step), options.min, options.max);
}

/** Dragging a label: two pixels of travel per step. */
export function scrubNumber(
  start: number,
  dx: number,
  options: { readonly step?: number; readonly min?: number; readonly max?: number } = {},
): number {
  const step = options.step ?? 1;
  return clamp(round(start + Math.trunc(dx / 2) * step), options.min, options.max);
}

/** How a number or token shows in its field. */
export function formatDim(value: unknown): string {
  if (typeof value === "number") return String(round(value));
  const path = tokenPath(value);
  return path ?? "";
}

// ─── Box sides and corners ──────────────────────────────────────────────────

export type Four = readonly [Dim, Dim, Dim, Dim];

/** Padding as [top, right, bottom, left]. */
export function expandSides(value: unknown): Four | undefined {
  if (typeof value === "number" || tokenPath(value)) {
    const one = value as Dim;
    return [one, one, one, one];
  }
  if (!Array.isArray(value)) return undefined;
  if (value.length === 2) return [value[0], value[1], value[0], value[1]] as Four;
  // CSS order: top, sides, bottom.
  if (value.length === 3) return [value[0], value[1], value[2], value[1]] as Four;
  if (value.length === 4) return value as unknown as Four;
  return undefined;
}

/** The shortest form that says the same sides. */
export function packSides(sides: Four): Dim | readonly Dim[] {
  const [t, r, b, l] = sides;
  if (t === r && r === b && b === l) return t;
  if (t === b && r === l) return [t, r];
  if (r === l) return [t, r, b];
  return [t, r, b, l];
}

/**
 * Padding typed in one field as CSS writes it: one to four values ("20 72", "8 16 24")
 * read each by `read` (a number, a sum, or a dimension token by name). The whole text is
 * tried as one value first, so a spaced sum ("12 + 4") stays a sum. Answers the shortest
 * form, `null` to clear, or undefined for what isn't padding.
 */
export function parseSides(
  text: string,
  read: (part: string) => Dim | null | undefined,
): Dim | readonly Dim[] | null | undefined {
  const whole = read(text);
  if (whole !== undefined) return whole;
  const parts = text
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return undefined;
  const values = parts.map(read);
  if (values.some((value) => value === undefined || value === null)) return undefined;
  return packSides(expandSides(values) as Four);
}

/** Padding as its one field shows it: "16", "20 72", "space.4 72". */
export function formatSides(value: unknown): string {
  const sides = Array.isArray(value) ? value : [value];
  return sides.map(formatDim).join(" ").trim();
}

/** Corners as [top-left, top-right, bottom-right, bottom-left]. */
export function expandCorners(value: unknown): Four | undefined {
  if (typeof value === "number" || tokenPath(value)) {
    const one = value as Dim;
    return [one, one, one, one];
  }
  return Array.isArray(value) && value.length === 4 ? (value as unknown as Four) : undefined;
}

export function packCorners(corners: Four): Dim | readonly Dim[] {
  const [a, b, c, d] = corners;
  return a === b && b === c && c === d ? a : [a, b, c, d];
}

export function replaceAt(four: Four, index: number, value: Dim): Four {
  return four.map((item, at) => (at === index ? value : item)) as unknown as Four;
}

// ─── Size and position ──────────────────────────────────────────────────────

export type SizeMode = "fixed" | "hug" | "fill";

export function sizeMode(value: unknown): SizeMode | undefined {
  if (value === "hug" || value === "fill") return value;
  if (typeof value === "number" || tokenPath(value)) return "fixed";
  return undefined;
}

export const pins = ["top", "right", "bottom", "left"] as const;
export type Pin = (typeof pins)[number];
export type Placement = "flow" | "free" | "top" | "bottom";

/** Where a layer sits: in its parent's layout, free (pinned by edges), or stuck to an edge. */
export function placementOf(node: Node): Placement {
  const record = node as Record<string, unknown>;
  if (pins.some((pin) => record[pin] !== undefined)) return "free";
  if (record.sticky === "top" || record.sticky === "bottom") return record.sticky;
  return "flow";
}

/** Where a layer is drawn in its parent, unscaled: its pins' frame of reference. */
export type DrawnPlace = {
  readonly top: number;
  readonly left: number;
  readonly w: number;
  readonly h: number;
};

/**
 * The fields that move a layer to a placement, clearing the others. Turning free pins it
 * top and left where it is drawn now, and a side that filled its parent keeps its drawn
 * size, so nothing jumps; unmeasured, it pins at the parent's corner.
 */
export function placementFields(
  to: Placement,
  node: Node,
  drawn?: DrawnPlace,
): Readonly<Record<string, Dim | string | null>> {
  const record = node as Record<string, unknown>;
  const clearPins = Object.fromEntries(pins.map((pin) => [pin, null]));
  if (to === "flow") return { ...clearPins, sticky: null };
  if (to === "top" || to === "bottom") return { ...clearPins, sticky: to };
  const kept = pins.some((pin) => record[pin] !== undefined);
  if (kept) return { sticky: null };
  if (!drawn) return { sticky: null, top: 0, left: 0 };
  return {
    sticky: null,
    top: Math.round(drawn.top),
    left: Math.round(drawn.left),
    ...(record.w === "fill" && { w: Math.round(drawn.w) }),
    ...(record.h === "fill" && { h: Math.round(drawn.h) }),
  };
}

// ─── Colours and tokens ─────────────────────────────────────────────────────

/** "#FFF", "fff", "#ffffffff" → "#ffffff"; rgb()/hsl() and names pass through; else undefined. */
export function normalizeColor(text: string): string | undefined {
  const raw = text.trim();
  if (!raw) return undefined;
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(raw);
  if (hex) {
    let digits = (hex[1] ?? "").toLowerCase();
    if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join("");
    if (digits.length === 8 && digits.endsWith("ff")) digits = digits.slice(0, 6);
    return `#${digits}`;
  }
  const compact = raw.replace(/\s+/g, " ");
  return isColorLiteral(compact) ? compact : undefined;
}

/** Two colours are the same paint (case, short hex and an opaque alpha aside). */
export function sameColor(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = normalizeColor(a);
  const right = normalizeColor(b);
  if (!left || !right) return false;
  return left.replace(/\s/g, "").toLowerCase() === right.replace(/\s/g, "").toLowerCase();
}

export type ColorToken = {
  readonly name: string;
  readonly ref: TokenRef;
  readonly values: Readonly<Record<string, string>>;
};

/** The file's colour tokens, each with its value in every mode. */
export function colorTokens(tokens: Tokens): readonly ColorToken[] {
  return Object.entries(tokens.set)
    .filter(([, token]) => token.type === "color")
    .map(([name]) => ({
      name,
      ref: `{${name}}` as TokenRef,
      values: Object.fromEntries(
        tokens.modes.map((mode) => [mode, String(tokenValue(tokens, name, mode) ?? "transparent")]),
      ),
    }));
}

/** A token's name as a person reads it: "color.text-muted" → "text-muted". */
export function tokenLabel(path: string): string {
  return path.replace(/^(color|type|space|radius|shadow|font)\./, "");
}

/** Colour tokens whose value in `mode` is this colour, best first: one value in every
 * mode, then any but "on-…" tokens, then by name. */
export function matchingTokens(
  list: readonly ColorToken[],
  color: unknown,
  mode: string,
): readonly ColorToken[] {
  return list
    .filter((token) => sameColor(token.values[mode], color))
    .sort(
      (a, b) =>
        distinctValues(a) - distinctValues(b) ||
        Number(isOnToken(a)) - Number(isOnToken(b)) ||
        a.name.localeCompare(b.name),
    );
}

/** "on-accent" and the like are for what sits on another colour: suggested last. */
function isOnToken(token: ColorToken): boolean {
  return /(^|[.-])on-/.test(token.name);
}

function distinctValues(token: ColorToken): number {
  return new Set(Object.values(token.values)).size;
}

export function searchTokens(list: readonly ColorToken[], query: string): readonly ColorToken[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((token) => {
    const hay = `${token.name} ${Object.values(token.values).join(" ")}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

/** What a colour field shows: a token, a raw colour, a gradient, or nothing. */
export type ColorShown =
  | {
      readonly kind: "token";
      readonly path: string;
      readonly values: Readonly<Record<string, string>>;
    }
  | { readonly kind: "raw"; readonly value: string }
  | { readonly kind: "gradient"; readonly value: string }
  | { readonly kind: "none" };

export function colorShown(value: unknown, tokens: Tokens): ColorShown {
  if (typeof value !== "string" || value === "") return { kind: "none" };
  const path = tokenPath(value);
  if (path) {
    const values = Object.fromEntries(
      tokens.modes.map((mode) => [mode, String(tokenValue(tokens, path, mode) ?? "transparent")]),
    );
    return { kind: "token", path, values };
  }
  if (/gradient\(/i.test(value)) return { kind: "gradient", value };
  return { kind: "raw", value };
}

/** A raw colour's words: hex without "#" upper-cased, as design tools show it. */
export function colorWords(value: string): string {
  const hex = normalizeColor(value);
  if (hex?.startsWith("#")) return hex.slice(1).toUpperCase();
  return value;
}

// ─── Type ───────────────────────────────────────────────────────────────────

const weightNames: Record<number, string> = {
  100: "Thin",
  200: "Extra light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semibold",
  700: "Bold",
  800: "Extra bold",
  900: "Black",
};
export const weights = Object.keys(weightNames).map(Number);

export function weightName(weight: number): string {
  return weightNames[weight] ?? String(weight);
}

/** "Inter 15/1.5 · Medium". */
export function describeTypography(type: Typography | undefined): string {
  if (!type) return "";
  const size = typeof type.size === "number" ? String(type.size) : "";
  const leading = typeof type.leading === "number" ? `/${type.leading}` : "";
  const weight = typeof type.weight === "number" ? ` · ${weightName(type.weight)}` : "";
  return [type.family ?? "", `${size}${leading}`].filter(Boolean).join(" ") + weight;
}

export type TypeToken = {
  readonly name: string;
  readonly ref: TokenRef;
  readonly value: Typography | undefined;
};

export function typeTokens(tokens: Tokens, mode: string): readonly TypeToken[] {
  return Object.entries(tokens.set)
    .filter(([, token]) => token.type === "typography")
    .map(([name]) => {
      const found = tokenValue(tokens, name, mode);
      const value =
        typeof found === "object" && found !== null
          ? resolveTypography(tokens, found, mode)
          : undefined;
      return { name, ref: `{${name}}` as TokenRef, value };
    });
}

function resolveTypography(tokens: Tokens, type: Typography, mode: string): Typography {
  const read = (value: unknown) => {
    const path = tokenPath(value);
    return path ? tokenValue(tokens, path, mode) : value;
  };
  return {
    ...(type.family !== undefined && { family: String(read(type.family)) }),
    ...(type.size !== undefined && { size: read(type.size) as number }),
    ...(type.weight !== undefined && { weight: read(type.weight) as number }),
    ...(type.leading !== undefined && { leading: read(type.leading) as number }),
    ...(type.tracking !== undefined && { tracking: read(type.tracking) as number }),
  };
}

export function tokensOfType(tokens: Tokens, type: string): readonly string[] {
  return Object.entries(tokens.set)
    .filter(([, token]) => token.type === type)
    .map(([name]) => name);
}

// ─── Screens and states ─────────────────────────────────────────────────────

export type Device = {
  readonly id: string;
  readonly label: string;
  readonly w: number;
  readonly h: number | "hug";
};

export const devices: readonly Device[] = [
  { id: "phone", label: "Phone", w: 390, h: 844 },
  { id: "phone-small", label: "Small phone", w: 360, h: 800 },
  { id: "tablet", label: "Tablet", w: 834, h: 1194 },
  { id: "desk", label: "Desk", w: 1440, h: 900 },
  { id: "desk-page", label: "Desk page", w: 1440, h: "hug" },
];

export function deviceOf(w: number, h: number | "hug"): string {
  return devices.find((device) => device.w === w && device.h === h)?.id ?? "custom";
}

/** A new state's ID: from its name, unique among the screen's states. */
export function newStateId(screen: Screen, name: string): string {
  const stem =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "state";
  const taken = new Set(["default", ...(screen.states ?? []).map((state) => state.id)]);
  let id = stem;
  for (let n = 2; taken.has(id); n++) id = `${stem}-${n}`;
  return id;
}

/** "State 2", "State 3"…: the first free name. */
export function newStateName(screen: Screen): string {
  const names = new Set((screen.states ?? []).map((state) => state.name));
  let n = (screen.states?.length ?? 0) + 1;
  while (names.has(`State ${n}`)) n++;
  return `State ${n}`;
}

/** Fields a state changes on this layer, compared with Default. */
export function changedInState(
  base: Node | undefined,
  node: Node,
  names: readonly FieldName[],
): ReadonlySet<FieldName> {
  if (!base) return new Set(names);
  const a = base as Record<string, unknown>;
  const b = node as Record<string, unknown>;
  return new Set(names.filter((name) => !sameValue(a[name], b[name])));
}
