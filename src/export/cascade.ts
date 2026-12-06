// How one layer's CSS is printed so a browser's cascade gives back exactly what the renderer
// draws in every state and mode: a base rule (colours as token variables), a patch per mode,
// a patch per state, and a combined rule for anything the first three don't explain.
import type { Css } from "../model/style.js";

/** Declarations as printed: kebab-case property → value. */
export type Decls = Readonly<Record<string, string>>;
/** What a rule changes: values set, and properties put back to the reset layer. */
export type Patch = { readonly set: Decls; readonly reset: readonly string[] };

const unitless = new Set([
  "aspectRatio",
  "flex",
  "flexGrow",
  "flexShrink",
  "fontWeight",
  "lineClamp",
  "lineHeight",
  "opacity",
  "order",
  "scale",
  "WebkitLineClamp",
  "zIndex",
  "zoom",
]);

export function kebab(prop: string): string {
  const out = prop.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
  return /^(webkit|moz|ms)-/.test(out) ? `-${out}` : out;
}

/** A style object as the browser gets it from React: numbers take px unless unitless. */
export function decls(css: Css): Decls {
  const out: Record<string, string> = {};
  for (const [prop, value] of Object.entries(css)) {
    if (value === undefined || value === "") continue;
    out[kebab(prop)] =
      typeof value === "number" && value !== 0 && !unitless.has(prop)
        ? `${value}px`
        : String(value);
  }
  return out;
}

export function diff(from: Decls, to: Decls): Patch {
  const set: Record<string, string> = {};
  for (const [prop, value] of Object.entries(to)) if (from[prop] !== value) set[prop] = value;
  return { set, reset: Object.keys(from).filter((prop) => !(prop in to)) };
}

export const isEmpty = (patch: Patch): boolean =>
  patch.reset.length === 0 && Object.keys(patch.set).length === 0;

export function apply(base: Decls, patch: Patch | undefined): Decls {
  if (!patch) return base;
  const out: Record<string, string> = {};
  for (const [prop, value] of Object.entries(base))
    if (!patch.reset.includes(prop)) out[prop] = value;
  return { ...out, ...patch.set };
}

/** Token variables replaced by their values in one mode. */
export function withVars(input: Decls, vars: Readonly<Record<string, string>>): Decls {
  const out: Record<string, string> = {};
  for (const [prop, value] of Object.entries(input))
    out[prop] = value.includes("var(--")
      ? value.replace(/var\((--[A-Za-z0-9_-]+)\)/g, (whole, name: string) => vars[name] ?? whole)
      : value;
  return out;
}

export type LayerStyles = {
  /** By state: the CSS with colours as variables. */
  readonly shared: Readonly<Record<string, Decls>>;
  /** By state, then mode: the CSS the renderer draws. */
  readonly drawn: Readonly<Record<string, Readonly<Record<string, Decls>>>>;
};

export type LayerRules = {
  readonly base: Decls;
  readonly modes: Readonly<Record<string, Patch>>;
  readonly states: Readonly<Record<string, Patch>>;
  readonly both: readonly {
    readonly state: string;
    readonly mode: string;
    readonly patch: Patch;
  }[];
};

/**
 * Rules for one layer over the states it shows in (the first is the base) and the modes.
 * The print order is base, modes, states, both; a state's rule wins over a mode's.
 */
export function layerRules(
  styles: LayerStyles,
  states: readonly string[],
  modes: readonly string[],
  vars: Readonly<Record<string, Readonly<Record<string, string>>>>,
): LayerRules {
  const first = states[0] ?? "default";
  const base = styles.shared[first] ?? {};
  const modePatches: Record<string, Patch> = {};
  for (const mode of modes) {
    const patch = diff(withVars(base, vars[mode] ?? {}), styles.drawn[first]?.[mode] ?? {});
    if (!isEmpty(patch)) modePatches[mode] = patch;
  }
  const statePatches: Record<string, Patch> = {};
  for (const state of states.slice(1)) {
    const patch = diff(base, styles.shared[state] ?? {});
    if (!isEmpty(patch)) statePatches[state] = patch;
  }
  const both: { state: string; mode: string; patch: Patch }[] = [];
  for (const state of states)
    for (const mode of modes) {
      const cascaded = withVars(
        apply(apply(base, modePatches[mode]), statePatches[state]),
        vars[mode] ?? {},
      );
      const patch = diff(cascaded, styles.drawn[state]?.[mode] ?? {});
      if (!isEmpty(patch)) both.push({ state, mode, patch });
    }
  return { base, modes: modePatches, states: statePatches, both };
}

/** What the printed rules give in a state and mode, as the browser would cascade them. */
export function cascade(
  rules: LayerRules,
  state: string,
  mode: string,
  vars: Readonly<Record<string, string>>,
): Decls {
  const combined = rules.both.find((item) => item.state === state && item.mode === mode);
  return apply(
    withVars(apply(apply(rules.base, rules.modes[mode]), rules.states[state]), vars),
    combined?.patch,
  );
}

const body = (patch: Patch, indent: string) =>
  // Resets first: a shorthand put back after a longhand would undo the longhand.
  [
    ...patch.reset.map((prop) => `${indent}${prop}: revert-layer;`),
    ...Object.entries(patch.set).map(([prop, value]) => `${indent}${prop}: ${value};`),
  ].join("\n");

export function rule(selector: string, patch: Patch): string {
  return `${selector} {\n${body(patch, "  ")}\n}`;
}

export const declsRule = (selector: string, set: Decls): string =>
  rule(selector, { set, reset: [] });
