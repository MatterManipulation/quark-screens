// The file's tokens: the set's shape, each value as its type takes it, and each alias
// chain resolved in every mode the way drawing resolves it.
import { type Context, record, report } from "./check-context.js";
import {
  checker,
  dimOk,
  familyPattern,
  finite,
  idPattern,
  isColorLiteral,
  tokenNamePattern,
} from "./field-check.js";
import { fields } from "./fields.js";
import { resolveToken, tokenPath, tokenRefsIn } from "./tokens.js";
import { limits, type Token, type Tokens, tokenTypes } from "./types.js";

export function checkTokens(context: Context, tokens: unknown): tokens is Tokens {
  if (!record(tokens) || !Array.isArray(tokens.modes) || !record(tokens.set)) {
    report(context, "tokens", "tokens: give { modes: [names], set: { name: token } }.");
    return false;
  }
  const modes = tokens.modes;
  if (
    !modes.length ||
    modes.length > limits.modes ||
    new Set(modes).size !== modes.length ||
    !modes.every((mode) => typeof mode === "string" && idPattern.test(mode))
  ) {
    report(
      context,
      "tokens/modes",
      `modes: give 1 to ${limits.modes} unique mode names, like light and dark.`,
    );
    return false;
  }
  const entries = Object.entries(tokens.set);
  if (entries.length > limits.tokens)
    report(context, "tokens", `Keep up to ${limits.tokens} tokens.`);
  for (const [name, token] of entries) {
    const at = `tokens/${name}`;
    if (!tokenNamePattern.test(name) || name.length > 120) {
      report(context, at, "Name tokens with dotted lowercase words, like color.text or space.4.");
      continue;
    }
    if (!record(token) || !(tokenTypes as readonly string[]).includes(String(token.type))) {
      report(context, at, `type: use one of ${tokenTypes.join(", ")}.`);
      continue;
    }
    const values = token.modes;
    if (token.value === undefined && !record(values)) {
      report(context, at, "Give value, or modes with a value per mode.");
      continue;
    }
    if (record(values))
      for (const mode of Object.keys(values))
        if (!modes.includes(mode))
          report(context, at, `modes: ${mode} isn't one of the file's modes.`);
    for (const value of [token.value, ...(record(values) ? Object.values(values) : [])]) {
      if (value === undefined) continue;
      const problem = tokenValueProblem(token.type as Token["type"], value);
      if (problem) report(context, at, problem);
    }
  }
  return true;
}

export function tokenValueProblem(type: Token["type"], value: unknown): string | undefined {
  if (tokenPath(value)) return;
  switch (type) {
    case "color":
      return typeof value === "string" && isColorLiteral(value)
        ? undefined
        : "value: give a colour.";
    case "dimension":
    case "number":
      return finite(value) ? undefined : "value: give a number.";
    case "fontWeight":
      return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1000
        ? undefined
        : "value: give 100 to 900.";
    case "fontFamily":
      return typeof value === "string" && familyPattern.test(value)
        ? undefined
        : "value: give a font family name.";
    case "shadow":
      return checker(fields.shadow)(value) ? "value: give a shadow." : undefined;
    case "typography": {
      if (!record(value)) return "value: give { family, size, weight, leading, tracking }.";
      const extra = Object.keys(value).find(
        (key) => !["family", "size", "weight", "leading", "tracking"].includes(key),
      );
      if (extra) return `value: ${extra} isn't part of a type style.`;
      if (value.family !== undefined && checker(fields.family)(value.family))
        return "value.family: give a font family.";
      for (const key of ["size", "leading", "tracking"] as const)
        if (value[key] !== undefined && !dimOk(value[key]))
          return `value.${key}: give px or a token.`;
      if (value.weight !== undefined && checker(fields.weight)(value.weight))
        return "value.weight: give 100 to 900.";
      return;
    }
  }
}

/** Token types that may stand in for one another along an alias chain. */
const aliasable: Readonly<Record<Token["type"], readonly Token["type"][]>> = {
  color: ["color"],
  dimension: ["dimension", "number"],
  number: ["number", "dimension"],
  fontFamily: ["fontFamily"],
  fontWeight: ["fontWeight", "number"],
  typography: ["typography"],
  shadow: ["shadow"],
};

const chainText = (chain: readonly string[]) => chain.map((name) => `{${name}}`).join(" → ");

/** Resolve a token in every mode the way drawing does; report a cycle, a gap or a type change. */
export function aliasProblem(tokens: Tokens, name: string): string | undefined {
  const token = tokens.set[name];
  // One of no known type was refused by its own check.
  if (!token || !Object.hasOwn(aliasable, String(token.type))) return;
  for (const mode of tokens.modes) {
    const found = resolveToken(tokens, name, mode);
    if (!found.ok) {
      const last = found.chain.at(-1) ?? name;
      if (found.reason === "cycle")
        return `{${name}} loops in ${mode}: ${chainText(found.chain)}. Give one of them a plain value in ${mode}.`;
      if (found.reason === "missing")
        return `{${name}} refers to {${last}}, which isn't in the file (${chainText(found.chain)}).`;
      return `{${name}} has no value in ${mode} (${chainText(found.chain)}).`;
    }
    const other = found.chain.find((step) => {
      const type = tokens.set[step]?.type;
      return type !== undefined && !aliasable[token.type].includes(type);
    });
    if (other !== undefined)
      return `{${name}} is a ${token.type} token but refers to {${other}}, a ${tokens.set[other]?.type} token (${chainText(found.chain)}).`;
    const problem = tokenValueProblem(token.type, found.value);
    if (problem) return `{${name}} in ${mode}: ${problem}`;
    const inside =
      token.type === "shadow" ? insideShadowProblem(tokens, found.value, mode) : undefined;
    if (inside) return `{${name}} in ${mode}: ${inside}`;
  }
}

/** A shadow may name a colour (and lengths) by token inside it; each must resolve in the mode. */
function insideShadowProblem(tokens: Tokens, value: unknown, mode: string): string | undefined {
  if (typeof value !== "string") return;
  for (const path of tokenRefsIn(value)) {
    const type = tokens.set[path]?.type;
    if (type === undefined) return `{${path}} isn't in the file.`;
    if (type !== "color" && type !== "dimension" && type !== "number")
      return `{${path}} is a ${type} token; inside a shadow give a colour, dimension or number token.`;
    if (!resolveToken(tokens, path, mode).ok) return `{${path}} has no value in ${mode}.`;
  }
}
