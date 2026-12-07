// One part of a proposal as it stands on one side (yours now, or the proposal's): a colour
// with its swatch, a screen or component to picture, a picture, or plain words.
// Plain values in and out, so Compare's rows and the clash choice are tested without a window.
import { pageOf, screenById } from "../../../src/model/edit.js";
import { fields, isFieldName } from "../../../src/model/fields.js";
import { effectiveComponents, effectiveTokens } from "../../../src/model/library-view.js";
import { linkKey } from "../../../src/model/merge.js";
import {
  clashTitle,
  fieldValueWords,
  layerLabel,
  parsePartId,
  placeWords,
} from "../../../src/model/merge-parts.js";
import type { PartKind } from "../../../src/model/partial.js";
import { findNode, stateTree } from "../../../src/model/states.js";
import { aliasChain, tokenValue } from "../../../src/model/tokens.js";
import type { DesignFile, Link, Screen, Typography } from "../../../src/model/types.js";
import { isColorLiteral, tokenPath } from "../../../src/model/validate.js";
import type { PartWire } from "../../../src/service.js";
import { colorWords, tokenLabel } from "../inspector/values.js";

export type Side =
  | {
      readonly kind: "color";
      readonly paint: string;
      readonly words: string;
      readonly via?: string;
    }
  | { readonly kind: "screen"; readonly screen: Screen; readonly state?: string }
  | { readonly kind: "picture"; readonly id: string }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "none"; readonly words: string };

/** The part's kind and key: `token:color.accent` → token, color.accent. */
export function splitPart(id: string): { readonly kind: string; readonly key: string } {
  const cut = id.indexOf(":");
  return cut < 0 ? { kind: id, key: "" } : { kind: id.slice(0, cut), key: id.slice(cut + 1) };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The state worth drawing for a screen both sides have: Default when its layers changed,
 * else the first state whose changes differ (a fix to "Failed" shows Failed).
 */
export function changedState(before: Screen | undefined, after: Screen | undefined) {
  if (!before || !after || !same(before.root, after.root)) return undefined;
  const was = new Map((before.states ?? []).map((state) => [state.id, state]));
  return (after.states ?? []).find((state) => !same(was.get(state.id), state));
}

/** A component drawn alone, as a small screen that holds one instance of it. */
export function componentScreen(id: string): Screen {
  return {
    id: `component-${id}`,
    name: id,
    w: 390,
    h: 240,
    x: 0,
    y: 0,
    root: {
      id: "root",
      type: "frame",
      pad: 16,
      justify: "center",
      children: [{ id: "it", type: "instance", of: id }],
    },
  };
}

function typeWords(type: Typography): string {
  const size = type.size !== undefined ? String(type.size) : "";
  const leading = type.leading !== undefined ? `/${type.leading}` : "";
  return [type.family, `${size}${leading}`, type.weight].filter(Boolean).join(" ");
}

function linkWords(link: Link, doc: DesignFile): string {
  if (link.to === null) return "Ends the flow";
  if (link.to === "back") return "Goes back";
  const screen = screenById(doc, link.to.screen);
  const state = screen?.states?.find((item) => item.id === (link.to as { state?: string }).state);
  return `Goes to ${[screen?.name ?? link.to.screen, state?.name].filter(Boolean).join(" · ")}`;
}

const gone: Side = { kind: "none", words: "Not there" };
const removed: Side = { kind: "none", words: "Removed" };
const cleared: Side = { kind: "none", words: "Cleared" };

/** Plain-word heading for a clashing part ID in the clash dialog. */
export function clashHeading(
  id: string,
  current: DesignFile,
  proposed: DesignFile,
  parts: readonly PartWire[],
  fallback?: string,
): string {
  const parsed = parsePartId(id);
  if (
    parsed.kind === "layer" ||
    parsed.kind === "state" ||
    (parsed.kind === "screen" && parsed.field) ||
    (parsed.kind === "breakpoints" && parsed.key)
  )
    return clashTitle(id, current, proposed, fallback);
  return parts.find((part) => part.id === id)?.name ?? clashTitle(id, current, proposed, fallback);
}

function screenMetaWords(
  doc: DesignFile,
  screen: Screen,
  other: DesignFile,
  otherScreen: Screen,
): string | undefined {
  const bits: string[] = [];
  const pA = pageOf(doc, screen.id);
  const pB = pageOf(other, screen.id);
  if (pA?.id !== pB?.id) bits.push(`Page: ${pA?.name ?? "Unknown"}`);
  if (screen.name !== otherScreen.name) bits.push(`Name: ${screen.name}`);
  if (screen.w !== otherScreen.w || screen.h !== otherScreen.h)
    bits.push(`Size: ${screen.w} × ${screen.h}`);
  if (screen.mode !== otherScreen.mode) bits.push(`Mode: ${screen.mode ?? "Default"}`);
  if (!same(screen.refs, otherScreen.refs))
    bits.push(`References: ${Object.keys(screen.refs ?? {}).join(", ") || "None"}`);
  if (!same(screen.widths, otherScreen.widths))
    bits.push(`Widths: ${(screen.widths ?? []).join(", ") || "Default"}`);
  if (!same(screen.under, otherScreen.under))
    bits.push(
      `Under: ${screen.under ? (screenById(doc, screen.under.screen)?.name ?? screen.under.screen) : "None"}`,
    );
  return bits.length > 0 ? bits.join(" · ") : undefined;
}

function layerSide(doc: DesignFile, part: string, mode: string): Side {
  const parsed = parsePartId(part);
  if (parsed.kind !== "layer") return gone;
  const screen = screenById(doc, parsed.screen);
  if (!screen) return removed;
  const tree = stateTree(screen, parsed.state);
  const node = findNode(tree, parsed.layer);
  if (!node) return removed;

  if (!parsed.field) {
    if (node.type === "image" && typeof node.src === "string" && doc.assets?.[node.src])
      return { kind: "picture", id: node.src };
    if (node.type === "text" && typeof node.text === "string" && node.text.trim())
      return { kind: "words", words: node.text };
    const name = layerLabel(node, node.id, { components: effectiveComponents(doc) });
    const count = node.children?.length ?? 0;
    return {
      kind: "words",
      words: count > 0 ? `${name} (${count} ${count === 1 ? "layer" : "layers"})` : name,
    };
  }

  if (parsed.field === "place")
    return { kind: "words", words: placeWords(doc, screen, tree, parsed.layer) };

  const raw = (node as Record<string, unknown>)[parsed.field];
  if (raw === undefined) return cleared;

  if (isFieldName(parsed.field)) {
    const spec = fields[parsed.field];
    if (spec.kind === "color" || spec.kind === "paint") {
      const path = tokenPath(raw);
      if (path) {
        const resolved = tokenValue(effectiveTokens(doc), path, mode);
        if (typeof resolved === "string" && isColorLiteral(resolved)) {
          const shown = withMode(differsByMode(doc, path) ? mode : undefined);
          return {
            kind: "color",
            paint: resolved,
            words: shown(colorWords(resolved)),
            via: tokenLabel(path),
          };
        }
        return { kind: "words", words: tokenLabel(path) };
      }
      if (typeof raw === "string" && isColorLiteral(raw))
        return { kind: "color", paint: raw, words: colorWords(raw) };
      return { kind: "words", words: String(raw) };
    }
    if (spec.kind === "asset") {
      const id =
        typeof raw === "string"
          ? raw
          : typeof raw === "object" && raw !== null
            ? ((raw as Record<string, string>)[mode] ??
              Object.values(raw as Record<string, string>)[0])
            : undefined;
      if (id && doc.assets?.[id]) return { kind: "picture", id };
    }
  }

  const words = fieldValueWords(doc, parsed.field, raw, mode);
  return words !== undefined ? { kind: "words", words } : cleared;
}

/** Whether a token's value differs between the file's modes, so a value needs its mode named. */
export function differsByMode(doc: DesignFile, name: string): boolean {
  const tokens = effectiveTokens(doc);
  const values = tokens.modes.map((mode) => JSON.stringify(tokenValue(tokens, name, mode)));
  return new Set(values).size > 1;
}

function tokenSide(doc: DesignFile, name: string, mode: string): Side {
  const tokens = effectiveTokens(doc);
  const token = tokens.set[name];
  if (!token) return gone;
  // "light 2F5FD0": a value that differs by mode says which mode it is for.
  const value = tokenValue(tokens, name, mode);
  const shown = withMode(value !== undefined && differsByMode(doc, name) ? mode : undefined);
  const chain = aliasChain(tokens, name, mode);
  const via = chain.length > 1 ? chain.slice(1).map(tokenLabel).join(" → ") : undefined;
  if (token.type === "color" && typeof value === "string")
    return { kind: "color", paint: value, words: shown(colorWords(value)), ...(via && { via }) };
  const words =
    value === undefined
      ? "Doesn't resolve"
      : typeof value === "object"
        ? typeWords(value)
        : token.type === "dimension" && typeof value === "number"
          ? `${value} px`
          : String(value);
  return { kind: "words", words: shown(via ? `${words} · ${via}` : words) };
}

const withMode = (mode: string | undefined) => (words: string) =>
  mode ? `${mode} ${words}` : words;

function screenFieldSide(doc: DesignFile, screen: Screen, field: string): Side {
  if (field === "page")
    return { kind: "words", words: `Page: ${pageOf(doc, screen.id)?.name ?? "Unknown"}` };
  if (field === "name") return { kind: "words", words: screen.name };
  if (field === "w") return { kind: "words", words: `${screen.w} px` };
  if (field === "h") return { kind: "words", words: screen.h === "hug" ? "Hug" : `${screen.h} px` };
  if (field === "x") return { kind: "words", words: `${screen.x} px` };
  if (field === "y") return { kind: "words", words: `${screen.y} px` };
  if (field === "mode") return { kind: "words", words: screen.mode ?? "Default" };
  if (field === "ends") return { kind: "words", words: screen.ends ? "Ends flow" : "Continues" };
  if (field === "ready") return { kind: "words", words: screen.ready ? "Ready" : "Not ready" };
  if (field === "ref")
    return screen.ref && doc.assets?.[screen.ref] ? { kind: "picture", id: screen.ref } : cleared;
  if (field === "refs")
    return screen.refs ? { kind: "words", words: Object.keys(screen.refs).join(", ") } : cleared;
  if (field === "widths")
    return screen.widths?.length
      ? { kind: "words", words: screen.widths.map((w) => `${w} px`).join(", ") }
      : cleared;
  if (field === "insets")
    return screen.insets
      ? { kind: "words", words: `${screen.insets[0]} px top, ${screen.insets[1]} px bottom` }
      : cleared;
  if (field === "data")
    return screen.data
      ? {
          kind: "words",
          words: Object.entries(screen.data)
            .map(([k, v]) => `${k}: ${v}`)
            .join(", "),
        }
      : cleared;
  if (field === "under")
    return screen.under
      ? { kind: "words", words: screenById(doc, screen.under.screen)?.name ?? screen.under.screen }
      : cleared;
  return cleared;
}

/** What one side holds of a part, in `mode`; `other` is the other side, to find what changed. */
export function partSide(doc: DesignFile, part: string, mode: string, other?: DesignFile): Side {
  const parsed = parsePartId(part);
  if (parsed.kind === "breakpoints" && parsed.key) {
    const width = doc.breakpoints?.[parsed.key];
    return width !== undefined ? { kind: "words", words: `${width} px` } : removed;
  }
  const { kind, key } = splitPart(part);
  switch (kind) {
    case "layer":
      return layerSide(doc, part, mode);
    case "state": {
      if (parsed.kind !== "state") return gone;
      const screen = screenById(doc, parsed.screen);
      const state = screen?.states?.find((item) => item.id === parsed.state);
      if (!screen || !state) return removed;
      if (parsed.field === "name") return { kind: "words", words: state.name };
      if (parsed.field === "ends")
        return { kind: "words", words: state.ends ? "Ends flow" : "Continues" };
      if (parsed.field === "keyboard")
        return { kind: "words", words: state.keyboard ? "Keyboard shown" : "Keyboard hidden" };
      if (parsed.field === "data")
        return state.data
          ? {
              kind: "words",
              words: Object.entries(state.data)
                .map(([k, v]) => `${k}: ${v}`)
                .join(", "),
            }
          : cleared;
      if (parsed.field === "under")
        return state.under
          ? {
              kind: "words",
              words: screenById(doc, state.under.screen)?.name ?? state.under.screen,
            }
          : cleared;
      return { kind: "screen", screen, state: state.id };
    }
    case "screen": {
      const screenId = parsed.kind === "screen" ? parsed.screen : key;
      const screen = screenById(doc, screenId);
      if (!screen) return other ? removed : gone;
      if (parsed.kind === "screen" && parsed.field)
        return screenFieldSide(doc, screen, parsed.field);
      const otherScreen = other ? screenById(other, screenId) : undefined;
      if (
        other &&
        otherScreen &&
        same(screen.root, otherScreen.root) &&
        same(screen.states, otherScreen.states)
      ) {
        const meta = screenMetaWords(doc, screen, other, otherScreen);
        if (meta) return { kind: "words", words: meta };
      }
      const state = other ? changedState(otherScreen, screen) : undefined;
      return { kind: "screen", screen, ...(state && { state: state.id }) };
    }
    case "token":
      return tokenSide(doc, key, mode);
    case "component":
      return effectiveComponents(doc)?.[key]
        ? { kind: "screen", screen: componentScreen(key) }
        : gone;
    case "link": {
      const link = (doc.links ?? []).find((item) => linkKey(item) === key);
      return link ? { kind: "words", words: linkWords(link, doc) } : gone;
    }
    case "picture":
      return doc.assets?.[key] ? { kind: "picture", id: key } : gone;
    case "page": {
      const page = doc.pages.find((item) => item.id === key);
      return page ? { kind: "words", words: page.name } : gone;
    }
    case "data": {
      const set = doc.data?.[key];
      return set ? { kind: "words", words: `Samples ${Object.keys(set).join(", ")}` } : gone;
    }
    case "check": {
      const check = doc.checks?.find((item) => item.id === key);
      return check ? { kind: "words", words: check.says } : gone;
    }
    case "journey": {
      const journey = doc.journeys?.find((item) => item.id === key);
      return journey ? { kind: "words", words: `${journey.steps.length} steps` } : gone;
    }
    case "brief":
      return doc.brief
        ? { kind: "words", words: doc.brief.goals[0] ?? doc.brief.tone ?? "The brief" }
        : gone;
    case "start": {
      const screen = doc.start && screenById(doc, doc.start.screen);
      return screen ? { kind: "words", words: `Starts on ${screen.name}` } : gone;
    }
    case "breakpoints": {
      const list = Object.entries(doc.breakpoints ?? {});
      return list.length
        ? { kind: "words", words: list.map(([name, w]) => `${name} ${w}`).join(", ") }
        : gone;
    }
    case "modes":
      return { kind: "words", words: doc.tokens.modes.join(", ") };
    default:
      return gone;
  }
}

/** The groups Compare lists after the screens, in reading order, with their titles. */
export const groupTitles: Readonly<Record<Exclude<PartKind, "screen">, string>> = {
  token: "Tokens",
  component: "Components",
  link: "Links",
  picture: "Pictures",
  page: "Pages",
  other: "Also",
};

/** Names of the chosen parts that bring each unchosen one along. */
export function broughtBy(
  parts: readonly PartWire[],
  chosen: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const out = new Map<string, string[]>();
  const visit = (from: PartWire, id: string, seen: Set<string>) => {
    if (seen.has(id)) return;
    seen.add(id);
    const part = byId.get(id);
    if (!part) return;
    if (!chosen.has(id)) out.set(id, [...new Set([...(out.get(id) ?? []), from.name])]);
    for (const need of part.needs) visit(from, need, seen);
  };
  for (const part of parts)
    if (chosen.has(part.id)) for (const need of part.needs) visit(part, need, new Set());
  return out;
}
