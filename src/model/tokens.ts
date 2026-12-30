import { pictureIn } from "./picture-modes.js";
import type { Token, Tokens, TokenValue, Typography } from "./types.js";

const tokenNameSource = "[a-z0-9][a-z0-9_-]*(?:\\.[a-z0-9_-]+)*";
export const tokenNamePattern = new RegExp(`^${tokenNameSource}$`, "i");
const refPattern = new RegExp(`^\\{(${tokenNameSource})\\}$`, "i");
const embeddedRefPattern = new RegExp(`\\{(${tokenNameSource})\\}`, "gi");

/** The token a value refers to as a whole (`{color.text}`), if it is a reference. */
export function tokenPath(value: unknown): string | undefined {
  return typeof value === "string" ? refPattern.exec(value)?.[1] : undefined;
}

/** Every token reference (`{color.text}`) inside a string; non-names like `{ }` are left alone. */
export function tokenRefsIn(text: string): string[] {
  if (!text.includes("{")) return [];
  const refs: string[] = [];
  for (const match of text.matchAll(embeddedRefPattern))
    if (match[1] !== undefined) refs.push(match[1]);
  return refs;
}

/** Replace every token reference (`{color.text}`) inside a string; leave non-names as written. */
export function replaceTokenRefs(text: string, replace: (path: string) => string): string {
  if (!text.includes("{")) return text;
  return text.replace(embeddedRefPattern, (_, path: string) => replace(path));
}

/**
 * A token's own value in a mode, before aliases: that mode's, else its one value, else the
 * file's first mode's, else its own first mode's (a linked library's token may name modes
 * the file doesn't have).
 */
export function ownValue(tokens: Tokens, token: Token, mode: string): TokenValue | undefined {
  return (
    token.modes?.[mode] ??
    token.value ??
    token.modes?.[tokens.modes[0] ?? ""] ??
    (token.modes ? Object.values(token.modes)[0] : undefined)
  );
}

export type Resolution =
  | { readonly ok: true; readonly value: TokenValue; readonly chain: readonly string[] }
  | {
      readonly ok: false;
      readonly reason: "cycle" | "missing" | "empty";
      readonly chain: readonly string[];
    };

/**
 * The one way a token resolves in a mode: follow aliases with the per-mode fallback.
 * Drawing, Inspect and validation all use it, so what is accepted is what is drawn.
 */
export function resolveToken(tokens: Tokens, name: string, mode: string): Resolution {
  const chain: string[] = [];
  for (let current = name; ; ) {
    if (chain.includes(current)) return { ok: false, reason: "cycle", chain: [...chain, current] };
    chain.push(current);
    const token: Token | undefined = tokens.set[current];
    if (!token) return { ok: false, reason: "missing", chain };
    const value = ownValue(tokens, token, mode);
    if (value === undefined) return { ok: false, reason: "empty", chain };
    const next = tokenPath(value);
    if (next === undefined) return { ok: true, value, chain };
    current = next;
  }
}

/** The value a token has in a mode, following aliases; undefined if it doesn't resolve. */
export function tokenValue(tokens: Tokens, name: string, mode: string): TokenValue | undefined {
  const found = resolveToken(tokens, name, mode);
  return found.ok ? found.value : undefined;
}

/** Every alias step from a token to its final value, for Inspect and the token table. */
export function aliasChain(tokens: Tokens, name: string, mode: string): readonly string[] {
  const { chain } = resolveToken(tokens, name, mode);
  return chain.length > 1 && chain.at(-1) === chain[0] ? chain.slice(0, -1) : chain;
}

export type Resolver = {
  readonly mode: string;
  /** A field value with every token reference replaced by its value in this mode. */
  readonly value: (value: unknown) => unknown;
  /** Contour shadow value: expands shadow tokens (keeping colour variables) so drop-shadow() can strip spread/split commas. */
  readonly dropShadow?: (value: unknown) => unknown;
  readonly typography: (value: unknown) => Typography | undefined;
  /** The picture ID a picture layer's `src` draws in this mode. */
  readonly picture: (src: unknown) => string | undefined;
};

export function makeResolver(tokens: Tokens, mode: string): Resolver {
  const cache = new Map<string, unknown>();
  const resolveRef = (path: string): unknown => {
    if (cache.has(path)) return cache.get(path);
    const found = tokenValue(tokens, path, mode);
    cache.set(path, found);
    return found;
  };
  // Tokens inside a gradient or shadow string.
  const inside = (input: string): string =>
    replaceTokenRefs(input, (path) => {
      const found = resolveRef(path);
      return typeof found === "number" ? `${found}px` : String(found ?? "transparent");
    });
  const value = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(value);
    if (typeof input !== "string") return input;
    const whole = tokenPath(input);
    if (whole !== undefined) {
      const found = resolveRef(whole);
      // A shadow token may hold a colour token inside it: resolved in this mode, one level deep.
      return typeof found === "string" && found.includes("{") ? inside(found) : found;
    }
    return input.includes("{") ? inside(input) : input;
  };
  const typography = (input: unknown): Typography | undefined => {
    const found = value(input);
    if (typeof found !== "object" || found === null || Array.isArray(found)) return undefined;
    const type = found as Typography;
    return {
      ...(type.family !== undefined && { family: String(value(type.family)) }),
      ...(type.size !== undefined && { size: value(type.size) as number }),
      ...(type.weight !== undefined && { weight: value(type.weight) as number }),
      ...(type.leading !== undefined && { leading: value(type.leading) as number }),
      ...(type.tracking !== undefined && { tracking: value(type.tracking) as number }),
    };
  };
  const picture = (src: unknown) => pictureIn(src, mode, tokens.modes);
  return { mode, value, typography, picture };
}

/** Where each token is used, by screen and layer, for the token table and safe renames. */
export function tokenUses(
  roots: readonly { readonly screen: string; readonly root: unknown }[],
  /** Layers already read, passed over: states share most of a screen's. */
  seen?: Set<unknown>,
): Map<string, { screen: string; layer: string }[]> {
  const uses = new Map<string, { screen: string; layer: string }[]>();
  const visit = (screen: string, node: unknown) => {
    if (typeof node !== "object" || node === null || seen?.has(node)) return;
    seen?.add(node);
    const record = node as Record<string, unknown>;
    for (const [key, field] of Object.entries(record)) {
      if (key === "children") continue;
      const text =
        typeof field === "string"
          ? field
          : Array.isArray(field)
            ? field
                .map((item) =>
                  typeof item === "string"
                    ? item
                    : item &&
                        typeof item === "object" &&
                        typeof (item as { color?: unknown }).color === "string"
                      ? (item as { color: string }).color
                      : "",
                )
                .join(" ")
            : "";
      for (const name of tokenRefsIn(text)) {
        const list = uses.get(name) ?? [];
        list.push({ screen, layer: String(record.id) });
        uses.set(name, list);
      }
    }
    if (Array.isArray(record.children)) for (const child of record.children) visit(screen, child);
  };
  for (const { screen, root } of roots) visit(screen, root);
  return uses;
}
