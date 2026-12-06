// The file's tokens in the W3C design-tokens format (one file per mode, aliases kept), and
// as CSS variables per mode. The DTCG files are the source the native platforms print from.
import { leadingCss, shadowCss } from "../model/style.js";
import { tokenPath, tokenValue } from "../model/tokens.js";
import type { Token, Tokens, TokenValue, Typography } from "../model/types.js";
import { cssVar } from "./names.js";
import { modeVariables } from "./vars.js";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
type Group = { [key: string]: Json | Group };

/** A token's own value in a mode, before aliases are followed (as the resolver reads it). */
function ownValue(tokens: Tokens, token: Token, mode: string): TokenValue | undefined {
  return token.modes?.[mode] ?? token.value ?? token.modes?.[tokens.modes[0] ?? ""];
}

const isRef = (value: unknown): value is string => tokenPath(value) !== undefined;
const px = (value: unknown): Json =>
  isRef(value) ? value : typeof value === "number" ? `${value}px` : String(value);

/** "0 4 12 0 #0003, inset 0 1 0 0 red" → DTCG shadow objects, or undefined if not that shape. */
export function shadowParts(value: string): Json | undefined {
  const layers = value.split(/,(?![^(]*\))/).map((layer) => layer.trim());
  const parsed = layers.map((layer) => {
    const words = layer.match(/[^\s(]+(?:\([^)]*\))?/g) ?? [];
    const inset = words[0] === "inset";
    const rest = inset ? words.slice(1) : words;
    const lengths = rest.filter((word) => /^-?\d*\.?\d+(px)?$/.test(word));
    const colour = rest.filter((word) => !lengths.includes(word));
    if (lengths.length < 2 || lengths.length > 4 || colour.length !== 1) return undefined;
    const [x = "0", y = "0", blur = "0", spread = "0"] = lengths.map(
      (word) => `${Number.parseFloat(word)}px`,
    );
    return {
      color: colour[0] as string,
      offsetX: x,
      offsetY: y,
      blur,
      spread,
      ...(inset && { inset: true }),
    };
  });
  if (parsed.some((layer) => layer === undefined)) return undefined;
  return parsed.length === 1 ? (parsed[0] as Json) : (parsed as Json);
}

function typography(type: Typography): Json {
  const size = type.size;
  const leading = type.leading;
  // DTCG line height is a multiple of the size; Screens takes px from 5 up.
  const lineHeight =
    typeof leading === "number" && leading >= 5 && typeof size === "number"
      ? Math.round((leading / size) * 1000) / 1000
      : leading;
  return {
    ...(type.family !== undefined && { fontFamily: type.family }),
    ...(size !== undefined && { fontSize: px(size) }),
    ...(type.weight !== undefined && { fontWeight: type.weight }),
    ...(lineHeight !== undefined && {
      lineHeight: isRef(lineHeight) ? lineHeight : (lineHeight as number),
    }),
    ...(type.tracking !== undefined && {
      letterSpacing: isRef(type.tracking) ? type.tracking : `${type.tracking}em`,
    }),
  };
}

/** A token's DTCG value, or undefined when DTCG has no way to carry it. */
function dtcgValue(type: Token["type"], value: TokenValue): Json | undefined {
  if (isRef(value)) return value;
  switch (type) {
    case "dimension":
      return px(value);
    case "shadow":
      return typeof value === "string" ? shadowParts(value) : undefined;
    case "typography":
      return typeof value === "object" ? typography(value) : undefined;
    default:
      return value as Json;
  }
}

export type DtcgSet = { readonly json: Group; readonly skipped: readonly string[] };

/** One mode's tokens as nested DTCG groups; names that can't nest or values it can't carry are skipped. */
export function dtcgTokens(tokens: Tokens, mode: string): DtcgSet {
  const json: Group = {};
  const skipped: string[] = [];
  for (const [name, token] of Object.entries(tokens.set)) {
    const own = ownValue(tokens, token, mode);
    const value = own === undefined ? undefined : dtcgValue(token.type, own);
    const path = name.split(".");
    let group: Group | undefined = json;
    for (const key of path.slice(0, -1)) {
      const next: Json | Group | undefined = group?.[key];
      if (next !== undefined && (typeof next !== "object" || next === null || "$value" in next)) {
        group = undefined;
        break;
      }
      if (next === undefined) group[key] = {};
      group = group[key] as Group;
    }
    const last = path.at(-1) ?? name;
    if (value === undefined || !group || group[last] !== undefined) {
      skipped.push(name);
      continue;
    }
    group[last] = {
      $type: token.type,
      $value: value,
      ...(token.note && { $description: token.note }),
    };
  }
  return { json, skipped };
}

/** A token as one CSS value, for the variables file. */
function cssValue(tokens: Tokens, name: string, mode: string): string | undefined {
  const token = tokens.set[name];
  const value = tokenValue(tokens, name, mode);
  if (!token || value === undefined) return undefined;
  if (typeof value === "number") return token.type === "dimension" ? `${value}px` : String(value);
  if (typeof value === "string")
    return token.type === "shadow"
      ? shadowCss(value)
      : token.type === "fontFamily"
        ? `"${value}"`
        : value;
  const type = value as Typography;
  const read = (part: unknown) =>
    isRef(part) ? tokenValue(tokens, tokenPath(part) ?? "", mode) : part;
  const size = read(type.size);
  const family = read(type.family);
  if (typeof size !== "number" || typeof family !== "string") return undefined;
  const leading = read(type.leading);
  const line = typeof leading === "number" ? `/${leadingCss(leading)}` : "";
  return `${read(type.weight) ?? 400} ${size}px${line} "${family}"`;
}

/** CSS variables per mode: the first mode on :root as well, each under [data-mode]. */
export function tokensCss(tokens: Tokens): string {
  const blocks = tokens.modes.map((mode, index) => {
    // Colours and shadows exactly as the printed screens use them.
    const used = modeVariables(tokens, mode);
    const lines = Object.keys(tokens.set).flatMap((name) => {
      const key = cssVar(name);
      const value = used[key] ?? cssValue(tokens, name, mode);
      return value === undefined ? [] : [`  ${key}: ${value};`];
    });
    const selector = `${index === 0 ? ":root,\n" : ""}[data-mode=${JSON.stringify(mode)}]`;
    return `${selector} {\n${lines.join("\n")}\n}`;
  });
  return `/* Design tokens by mode. The screens switch with data-mode. */\n${blocks.join("\n\n")}\n`;
}
