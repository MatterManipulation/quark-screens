// Inspect: one layer as a builder reads it. Each value as written, the token chain it
// resolves through and what it draws in a mode, where it comes from (the layer, a state, a
// width, the component, an override, a prop), the CSS the one resolver gives it, and the
// tokens as CSS variables. The window's Inspect panel and the agent's `read spec` share it.

import { ownerOf } from "./components.js";
import { withLibraries } from "./library-view.js";
import { findNode, findParent, stateTree } from "./states.js";
import { type Css, nodeCss, shadowCss } from "./style.js";
import { aliasChain, makeResolver, ownValue, tokenPath } from "./tokens.js";
import type { DesignFile, Node, PropValue, Screen, TokenValue, Typography } from "./types.js";
import { activeBreakpoints, insetsOf, shownAt, widthLabel } from "./widths.js";

export type SpecValue = {
  readonly field: string;
  /** As written: `{color.text}`, 16, "fill". */
  readonly value: unknown;
  /** The token named and each alias after it (`color.text`, `color.ink`), for a token value. */
  readonly chain?: readonly string[];
  /** What this mode draws, where it differs from what is written. */
  readonly resolved?: unknown;
  /** "layer", "state Failed", "width tablet", "component Dock", "override", "prop title", "words' default". */
  readonly from: string;
};

export type LayerSpec = {
  readonly layer: string;
  readonly type: string;
  readonly mode: string;
  readonly component?: { readonly id: string; readonly name: string };
  /** An instance's property values, its own or the defaults. */
  readonly props?: Readonly<Record<string, PropValue>>;
  readonly values: readonly SpecValue[];
  readonly css: Css;
  /** Every token the layer draws with, aliases included. */
  readonly tokens: readonly string[];
  /** Names of the screen's states that change this layer. */
  readonly states: readonly string[];
};

export type SpecView = {
  readonly layer: string;
  readonly mode: string;
  readonly state?: string;
  readonly width?: number;
};

/** Keys that are structure, not values a builder reads. */
const structural = new Set(["id", "type", "children", "of", "props", "over", "at", "name"]);
const json = (value: unknown) => JSON.stringify(value);
const embedded = /\{([^{}]+)\}/g;
const fieldOf = (fields: object | undefined, field: string) =>
  (fields as Readonly<Record<string, unknown>> | undefined)?.[field];

/** Where a field's value comes from, nearest first: width, state, then the instance. */
function sourceOf(
  file: DesignFile,
  screen: Screen,
  view: SpecView,
  field: string,
  shown: { readonly width?: Node; readonly state?: Node; readonly base?: Node },
): string {
  const { width, state, base } = shown;
  if (view.width !== undefined && json(fieldOf(width, field)) !== json(fieldOf(state, field))) {
    // The breakpoint whose change wins at this width: the widest one that sets the field.
    const changes = fieldOf(state, "at") as Readonly<Record<string, object>> | undefined;
    const named = activeBreakpoints(file, screen.w, view.width)
      .filter((name) => fieldOf(changes?.[name], field) !== undefined)
      .at(-1);
    return `width ${named ?? widthLabel(file, view.width)}`;
  }
  if (view.state && json(fieldOf(state, field)) !== json(fieldOf(base, field))) {
    const name = screen.states?.find((item) => item.id === view.state)?.name ?? view.state;
    return `state ${name}`;
  }
  const raw = stateTree(screen, view.state);
  const owner = ownerOf(view.layer);
  if (owner) {
    const instance = findNode(raw, owner.instance);
    const component = file.components?.[String(instance?.of ?? "")];
    const name = component?.name ?? String(instance?.of ?? "component");
    if (fieldOf(instance?.over?.[owner.inner], field) !== undefined) return "override";
    const prop = Object.entries(component?.props ?? {}).find(
      ([, item]) =>
        ((item.kind === "text" && field === "text") ||
          (item.kind === "icon" && field === "icon") ||
          (item.kind === "toggle" && (field === "hidden" || field === "params")) ||
          (item.kind === "number" && field === "params") ||
          (item.kind === "variant" && field === "params")) &&
        "layer" in item &&
        item.layer === owner.inner,
    );
    if (prop && instance?.props?.[prop[0]] !== undefined) return `prop ${prop[0]}`;
    return `component ${name}`;
  }
  const own = findNode(raw, view.layer);
  if (own?.type === "instance" && fieldOf(own, field) === undefined) {
    const name = file.components?.[String(own.of)]?.name ?? String(own.of);
    return `component ${name}`;
  }
  return "layer";
}

function tokensIn(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) for (const item of value) tokensIn(item, into);
  else if (typeof value === "string")
    for (const match of value.matchAll(embedded)) into.add(match[1] ?? "");
}

/** One layer of a screen as drawn in a state, mode and width; undefined if it isn't there. */
export function layerSpec(
  input: DesignFile,
  screen: Screen,
  view: SpecView,
): LayerSpec | undefined {
  const file = withLibraries(input);
  const mode = screen.mode ?? view.mode;
  const base = shownAt(file, screen, {});
  const inState = view.state ? shownAt(file, screen, { state: view.state }) : base;
  const drawn =
    view.width !== undefined && view.width !== screen.w
      ? shownAt(file, screen, { state: view.state, width: view.width })
      : inState;
  const node = findNode(drawn, view.layer);
  if (!node) return undefined;
  const shown = {
    width: node,
    state: findNode(inState, view.layer),
    base: findNode(base, view.layer),
  };
  const resolver = makeResolver(file.tokens, mode);
  const used = new Set<string>();
  const specOf = (field: string, value: unknown, from: string): SpecValue => {
    const whole = tokenPath(value);
    const resolved = resolver.value(value);
    const named = new Set<string>();
    tokensIn(value, named);
    if (value && typeof value === "object" && !Array.isArray(value))
      for (const inner of Object.values(value)) tokensIn(inner, named);
    const chain = whole ? aliasChain(file.tokens, whole, mode) : undefined;
    for (const name of [...named, ...(chain ?? [])])
      for (const step of aliasChain(file.tokens, name, mode)) used.add(step);
    return {
      field,
      value,
      ...(chain && { chain }),
      ...(json(resolved) !== json(value) && { resolved }),
      from,
    };
  };
  const values = Object.entries(node)
    .filter(([field]) => !structural.has(field))
    .map(([field, value]) => specOf(field, value, sourceOf(file, screen, view, field, shown)));
  // Words with no colour of their own take the file's text colour.
  const words = node.type === "text" || node.type === "field";
  if (words && node.color === undefined && file.tokens.set["color.text"])
    values.push(specOf("color", "{color.text}", "words' default"));

  const parent = findParent(drawn, view.layer);
  const css = nodeCss(node, {
    resolve: resolver,
    parent: parent ? (parent.dir === "row" ? "row" : "column") : undefined,
    insets: insetsOf(screen, view.width ?? screen.w),
  });
  const owner = ownerOf(view.layer);
  const raw = stateTree(screen, view.state);
  const instance = findNode(raw, owner ? owner.instance : view.layer);
  const componentId = instance?.type === "instance" ? String(instance.of) : undefined;
  const component = componentId ? file.components?.[componentId] : undefined;
  const props =
    !owner && component?.props
      ? Object.fromEntries(
          Object.entries(component.props).flatMap(([name, prop]) =>
            prop.kind === "slot" ? [] : [[name, instance?.props?.[name] ?? prop.default] as const],
          ),
        )
      : undefined;
  const states = (screen.states ?? [])
    .filter(
      (state) =>
        json(findNode(shownAt(file, screen, { state: state.id }), view.layer)) !== json(shown.base),
    )
    .map((state) => state.name);
  return {
    layer: view.layer,
    type: node.type,
    mode,
    ...(componentId && { component: { id: componentId, name: component?.name ?? componentId } }),
    ...(props && Object.keys(props).length > 0 && { props }),
    values,
    css,
    tokens: [...used],
    states,
  };
}

const unitless = new Set([
  "fontWeight",
  "opacity",
  "flexGrow",
  "flexShrink",
  "zIndex",
  "lineHeight",
  "WebkitLineClamp",
]);

/** `WebkitBoxOrient` → `-webkit-box-orient`. */
function kebab(prop: string): string {
  const plain = prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return plain.startsWith("webkit-") ? `-${plain}` : plain;
}

/** A CSS class name from a layer ID (`dock/label` → `dock-label`). */
export function className(layer: string): string {
  const clean = layer.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-zA-Z_]/.test(clean) ? clean : `layer-${clean}`;
}

/** The resolved CSS as plain text a builder pastes. */
export function cssText(css: Css, selector: string): string {
  const lines = Object.entries(css).map(([prop, value]) => {
    const text =
      typeof value === "number" && !unitless.has(prop) && value !== 0
        ? `${value}px`
        : String(value);
    return `  ${kebab(prop)}: ${text};`;
  });
  return `.${selector} {\n${lines.join("\n")}\n}`;
}

const variable = (name: string) => `--${name.replace(/[^a-zA-Z0-9_-]+/g, "-")}`;

function tokenCss(value: TokenValue, type: string): string {
  const ref = tokenPath(value);
  if (ref) return `var(${variable(ref)})`;
  if (typeof value === "number") return type === "dimension" ? `${value}px` : String(value);
  if (typeof value === "string")
    return value.replace(embedded, (_, name: string) => `var(${variable(name)})`);
  return "";
}

/** The tokens as CSS variables in one mode; an alias points at its target's variable. */
export function tokensCss(input: DesignFile, names: readonly string[], mode: string): string {
  const file = withLibraries(input);
  const lines = [...names].sort().flatMap((name) => {
    const token = file.tokens.set[name];
    if (!token) return [];
    const own = ownValue(file.tokens, token, mode);
    if (own === undefined) return [];
    if (typeof own === "object") {
      const type = own as Typography;
      const parts: [string, unknown, string][] = [
        ["family", type.family, "fontFamily"],
        ["size", type.size, "dimension"],
        ["weight", type.weight, "fontWeight"],
        ["leading", type.leading, "number"],
        ["tracking", type.tracking, "number"],
      ];
      return parts.flatMap(([key, value, kind]) =>
        value === undefined
          ? []
          : [`  ${variable(`${name}.${key}`)}: ${tokenCss(value as TokenValue, kind)};`],
      );
    }
    const text =
      token.type === "shadow" && typeof own === "string" && !tokenPath(own)
        ? shadowCss(own)
        : tokenCss(own, token.type);
    return [`  ${variable(name)}: ${text};`];
  });
  return `:root {\n${lines.join("\n")}\n}`;
}

/** A value in words: a type style as "Fraunces 32/1.08 500 -0.01em", a list spaced. */
export function valueWords(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join(" ");
  if (value && typeof value === "object") {
    const type = value as Typography;
    const size =
      type.size === undefined
        ? ""
        : `${type.size}${type.leading === undefined ? "" : `/${type.leading}`}`;
    const tracking = type.tracking === undefined ? "" : `${type.tracking}em`;
    return [type.family, size, type.weight, tracking]
      .filter((part) => part !== undefined && part !== "")
      .join(" ");
  }
  return String(value);
}

/** A value as one short line: written, then each alias, then what it draws. */
export function specLine(value: SpecValue): string {
  const written = valueWords(value.value);
  const steps = value.chain && value.chain.length > 1 ? value.chain.slice(1) : [];
  const drawn = value.resolved === undefined ? [] : [valueWords(value.resolved)];
  return [written, ...steps, ...drawn].join(" → ");
}

/**
 * The agent's compact spec: each value as one line across the file's modes, with where it
 * comes from when that isn't the layer itself, and the CSS of the first mode.
 */
export function specAnswer(
  input: DesignFile,
  screen: Screen,
  view: Omit<SpecView, "mode">,
): Record<string, unknown> | undefined {
  const file = withLibraries(input);
  const modes = screen.mode
    ? [screen.mode]
    : file.tokens.modes.length
      ? file.tokens.modes
      : ["light"];
  const specs = modes.flatMap((mode) => {
    const spec = layerSpec(file, screen, { ...view, mode });
    return spec ? [spec] : [];
  });
  const first = specs[0];
  if (!first) return undefined;
  const values = Object.fromEntries(
    first.values.map((value, index) => {
      const lines = specs.map((spec) => specLine(spec.values[index] ?? value));
      const same = lines.every((line) => line === lines[0]);
      const line = same
        ? (lines[0] ?? "")
        : `${specLine({ ...value, resolved: undefined })} → ${specs
            .map(
              (spec, at) =>
                `${json(spec.values[index]?.resolved ?? "").replace(/^"|"$/g, "")} ${modes[at]}`,
            )
            .join(", ")}`;
      return [value.field, value.from === "layer" ? line : `${line} · ${value.from}`];
    }),
  );
  return {
    layer: first.layer,
    type: first.type,
    ...(first.component && { component: first.component.name }),
    ...(first.props && { props: first.props }),
    values,
    ...(first.states.length > 0 && { states: first.states }),
    ...(first.tokens.length > 0 && { tokens: first.tokens }),
    css: cssText(first.css, className(first.layer)).replace(/\n\s*/g, " "),
    ...(modes.length > 1 && { cssMode: first.mode }),
  };
}
