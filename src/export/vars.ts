// Token variables in printed CSS. Colours and shadows are printed as `var(--name)` so a mode
// is one switch of variables; sizes, type and numbers print as the renderer resolves them
// (the cascade adds a mode rule wherever one of those differs by mode).
import { shadowCss } from "../model/style.js";
import {
  makeResolver,
  type Resolver,
  replaceTokenRefs,
  tokenPath,
  tokenValue,
} from "../model/tokens.js";
import type { Tokens } from "../model/types.js";
import { cssVar } from "./names.js";

const asVariable = (tokens: Tokens, name: string): boolean => {
  const type = tokens.set[name]?.type;
  return type === "color" || type === "shadow";
};

/** A token's value as a CSS variable holds it in a mode, or undefined if it doesn't resolve. */
export function variableValue(tokens: Tokens, name: string, mode: string): string | undefined {
  const value = tokenValue(tokens, name, mode);
  if (typeof value !== "string") return undefined;
  return tokens.set[name]?.type === "shadow" ? shadowCss(inside(tokens, value, mode)) : value;
}

/** Tokens inside a shadow: a colour as its variable (so it follows the mode), a length as px. */
function inside(tokens: Tokens, value: string, mode: string): string {
  return replaceTokenRefs(value, (path) => {
    const found = tokenValue(tokens, path, mode);
    if (asVariable(tokens, path) && typeof found === "string") return `var(${cssVar(path)})`;
    return typeof found === "number" ? `${found}px` : String(found ?? "transparent");
  });
}

/** Every colour and shadow token's variable in one mode. */
export function modeVariables(tokens: Tokens, mode: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of Object.keys(tokens.set)) {
    if (!asVariable(tokens, name)) continue;
    const value = variableValue(tokens, name, mode);
    if (value !== undefined) out[cssVar(name)] = value;
  }
  return out;
}

/**
 * The renderer's resolver, but colour and shadow tokens give their variable. A token that
 * doesn't resolve gives what the renderer's does, so fallbacks act the same.
 */
export function variableResolver(tokens: Tokens, mode: string): Resolver {
  const real = makeResolver(tokens, mode);
  const value = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(value);
    if (typeof input !== "string") return real.value(input);
    const whole = tokenPath(input);
    if (whole !== undefined)
      return asVariable(tokens, whole) && typeof real.value(input) === "string"
        ? `var(${cssVar(whole)})`
        : real.value(input);
    return input.includes("{") ? inside(tokens, input, mode) : input;
  };
  const dropShadow = (input: unknown): unknown => {
    if (typeof input !== "string") return real.value(input);
    const whole = tokenPath(input);
    if (whole !== undefined) {
      const found = tokenValue(tokens, whole, mode);
      return typeof found === "string"
        ? found.includes("{")
          ? inside(tokens, found, mode)
          : found
        : real.value(input);
    }
    return input.includes("{") ? inside(tokens, input, mode) : input;
  };
  return { mode, value, dropShadow, typography: real.typography, picture: real.picture };
}
