// The token panel's edits as the model's own ops: each change is one `tokens` op (with the
// screen ops a mode change needs), so it is one undo step and the board redraws at once.
// No React here.

import { changedComponents, drawnTree, screensUsing } from "../../../src/model/components.js";
import type { Op } from "../../../src/model/edit.js";
import {
  effectiveComponents,
  tokenProvenance,
  withLibraries,
} from "../../../src/model/library-view.js";
import { applyDelta } from "../../../src/model/states.js";
import { ownValue, tokenPath, tokenUses } from "../../../src/model/tokens.js";
import {
  type Components,
  type DesignFile,
  limits,
  type Token,
  type Tokens,
  type TokenType,
  type TokenValue,
  type Typography,
} from "../../../src/model/types.js";
import { tokenNamePattern } from "../../../src/model/validate.js";

export type Change = { readonly ops: readonly Op[]; readonly label: string };
export type Checked = { readonly ok: true; readonly change: Change } | ProblemText;
export type ProblemText = { readonly ok: false; readonly problem: string };

export const no = (problem: string): ProblemText => ({ ok: false, problem });

// ─── Reading ────────────────────────────────────────────────────────────────

/**
 * A token's own value in a mode, as drawing reads it (`ownValue`): that mode's, its one value,
 * the file's first mode's, else its own first mode's (a library token's modes may differ).
 */
export function ownIn(tokens: Tokens, token: Token, mode: string): TokenValue | undefined {
  return ownValue(tokens, token, mode);
}

/** One value for every mode (drawn once across the columns), or a value per mode. */
export function isShared(token: Token): boolean {
  return token.modes === undefined;
}

const groupWords: Readonly<Record<string, string>> = {
  color: "Colours",
  type: "Type styles",
  font: "Fonts",
  weight: "Weights",
  space: "Space",
  radius: "Corners",
  size: "Sizes",
  shadow: "Shadows",
  opacity: "Opacity",
};

export type TokenGroup = {
  readonly key: string;
  readonly title: string;
  readonly names: readonly string[];
};

/** Tokens by the first part of their name, in the order a design system is read. */
export function groupTokens(tokens: Tokens, query = ""): readonly TokenGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const order = Object.keys(groupWords);
  const groups = new Map<string, string[]>();
  for (const [name, token] of Object.entries(tokens.set)) {
    if (words.length) {
      const hay = `${name} ${JSON.stringify(token.value ?? token.modes ?? "")}`.toLowerCase();
      if (!words.every((word) => hay.includes(word))) continue;
    }
    const key = name.includes(".") ? (name.split(".")[0] ?? name) : "other";
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  const rank = (key: string) => {
    const at = order.indexOf(key);
    return at < 0 ? order.length : at;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([key, names]) => ({
      key,
      title: groupWords[key] ?? (key === "other" ? "Other" : key[0]?.toUpperCase() + key.slice(1)),
      names: [...names].sort(byNatural),
    }));
}

const byNatural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

type Counts = ReadonlyMap<string, number>;
type Kept = { readonly components: Components | undefined; readonly counts: Counts };
/** Each screen's and component's counts, kept while it and the components it draws stay the same. */
const counted = new WeakMap<object, Kept>();

function countsOf(
  part: object,
  components: Components | undefined,
  isSame: (kept: Kept) => boolean,
  roots: () => readonly unknown[],
): Counts {
  const kept = counted.get(part);
  if (kept && isSame(kept)) {
    counted.set(part, { components, counts: kept.counts });
    return kept.counts;
  }
  const uses = tokenUses(
    roots().map((root) => ({ screen: "", root })),
    new Set(),
  );
  const counts = new Map(
    [...uses].map(([name, list]) => [name, new Set(list.map((use) => use.layer)).size]),
  );
  counted.set(part, { components, counts });
  return counts;
}

/** How many layers use each token: the layers each screen and state draws (instances
 * expanded, so overrides count), and each component's root and variants. */
export function layerUses(doc: DesignFile): Counts {
  const view = withLibraries(doc);
  const components = effectiveComponents(doc);
  const redrawn = new Map<Components | undefined, ReadonlySet<string>>();
  /** The screens that draw a component changed since `before`. */
  const redrawnSince = (before: Components | undefined) => {
    const screens =
      redrawn.get(before) ??
      screensUsing(view, changedComponents(before && { components: before }, view));
    redrawn.set(before, screens);
    return screens;
  };
  const parts = [
    ...view.pages
      .flatMap((page) => page.screens)
      .map((screen) =>
        countsOf(
          screen,
          components,
          (kept) => !redrawnSince(kept.components).has(screen.id),
          () => [
            drawnTree(view, screen),
            ...(screen.states ?? []).map((state) => drawnTree(view, screen, state.id)),
          ],
        ),
      ),
    ...Object.values(components ?? {}).map((component) =>
      countsOf(
        component,
        undefined,
        () => true,
        () => [
          component.root,
          ...Object.values(component.props ?? {}).flatMap((prop) =>
            prop.kind === "variant"
              ? Object.values(prop.deltas ?? {}).map((delta) => applyDelta(component.root, delta))
              : [],
          ),
        ],
      ),
    ),
  ];
  const total = new Map<string, number>();
  for (const counts of parts)
    for (const [name, count] of counts) total.set(name, (total.get(name) ?? 0) + count);
  return total;
}

/** Tokens whose own values point at `name`, wholly or inside a type style or shadow. */
export function dependents(tokens: Tokens, name: string): readonly string[] {
  return Object.entries(tokens.set)
    .filter(([other, token]) => other !== name && valuesOf(token).some((v) => mentions(v, name)))
    .map(([other]) => other);
}

/** A token and every token that points at it, near or far: what it may not point at. */
export function loopsOf(tokens: Tokens, name: string): ReadonlySet<string> {
  const seen = new Set([name]);
  const queue = [name];
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const other of dependents(tokens, next))
      if (!seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
  return seen;
}

function valuesOf(token: Token): readonly TokenValue[] {
  return [...(token.value === undefined ? [] : [token.value]), ...Object.values(token.modes ?? {})];
}

function mentions(value: TokenValue, name: string): boolean {
  const text = typeof value === "object" ? Object.values(value).join(" ") : String(value);
  return text.includes(`{${name}}`);
}

// ─── Values ─────────────────────────────────────────────────────────────────

const label = (name: string) => name;

/** Set a token's value in one mode; a shared token takes it in every mode. */
export function setValue(
  tokens: Tokens,
  name: string,
  mode: string | undefined,
  value: TokenValue,
): Change | undefined {
  const token = tokens.set[name];
  if (!token) return undefined;
  const next: Token =
    mode === undefined || isShared(token)
      ? withValues(token, { value })
      : withValues(token, {
          modes: Object.fromEntries(
            tokens.modes.flatMap((item) => {
              const own = item === mode ? value : ownIn(tokens, token, item);
              return own === undefined ? [] : [[item, own]];
            }),
          ),
        });
  if (JSON.stringify(next) === JSON.stringify(token)) return undefined;
  const where = mode !== undefined && !isShared(token) ? ` in ${mode}` : "";
  return {
    ops: [{ op: "tokens", set: { [name]: next } }],
    label: `Change ${label(name)}${where}`,
  };
}

export function withValues(
  token: Token,
  values: { readonly value?: TokenValue; readonly modes?: Readonly<Record<string, TokenValue>> },
): Token {
  return {
    type: token.type,
    ...(values.value !== undefined && { value: values.value }),
    ...(values.modes !== undefined && { modes: values.modes }),
    ...(token.note !== undefined && { note: token.note }),
  };
}

/** Give a shared token a value per mode (each starts as the shared one). */
export function splitByMode(tokens: Tokens, name: string): Change | undefined {
  const token = tokens.set[name];
  if (!token || !isShared(token) || token.value === undefined) return undefined;
  const value = token.value;
  const modes = Object.fromEntries(tokens.modes.map((mode) => [mode, value]));
  return {
    ops: [{ op: "tokens", set: { [name]: withValues(token, { modes }) } }],
    label: `Vary ${label(name)} by mode`,
  };
}

/** One value for every mode: the first mode's. */
export function joinModes(tokens: Tokens, name: string): Change | undefined {
  const token = tokens.set[name];
  const first = tokens.modes[0];
  if (!token || isShared(token) || first === undefined) return undefined;
  const value = ownIn(tokens, token, first);
  if (value === undefined) return undefined;
  return {
    ops: [{ op: "tokens", set: { [name]: withValues(token, { value }) } }],
    label: `Use one ${label(name)} in every mode`,
  };
}

// ─── Names ──────────────────────────────────────────────────────────────────

/** Why a token name can't be used, or undefined when it can. */
export function nameProblem(tokens: Tokens, name: string, own?: string): string | undefined {
  if (!name) return "Give the token a name.";
  if (!tokenNamePattern.test(name) || name.length > 120)
    return "Use dotted lowercase words, like color.text or space.4.";
  if (name !== own && Object.hasOwn(tokens.set, name)) return `${name} is already a token.`;
}

/** Rename a token and every use of it: layers, states, components and other tokens. */
export function renameToken(doc: DesignFile, from: string, to: string): Checked {
  const tokens = doc.tokens;
  if (!tokens.set[from]) return no(`${from} isn't in the file.`);
  if (to === from) return no("Give it a new name.");
  const problem = nameProblem(tokens, to);
  if (problem) return no(problem);
  return {
    ok: true,
    change: { ops: [{ op: "rename_token", from, to }], label: `Rename ${from} to ${to}` },
  };
}

/** Put a token's own value in place of references to it, mode by mode. */
function inline(tokens: Tokens, dependent: Token, name: string, gone: Token): Token {
  const put = (value: TokenValue, mode: string): TokenValue => {
    const own = ownIn(tokens, gone, mode);
    if (own === undefined) return value;
    if (tokenPath(value) === name) return own;
    const text = (item: unknown) =>
      typeof item === "string" ? item.split(`{${name}}`).join(String(own)) : item;
    if (typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, tokenPath(v) === name ? own : text(v)]),
      ) as Typography;
    return text(value) as TokenValue;
  };
  const perMode = Object.fromEntries(
    tokens.modes.flatMap((mode) => {
      const own = ownIn(tokens, dependent, mode);
      return own === undefined ? [] : [[mode, put(own, mode)]];
    }),
  );
  const values = Object.values(perMode).map((value) => JSON.stringify(value));
  const first = Object.values(perMode)[0];
  if (isShared(dependent) && first !== undefined && new Set(values).size === 1)
    return withValues(dependent, { value: first });
  return withValues(dependent, { modes: perMode });
}

/** Delete a token no layer uses; tokens that pointed at it keep its value. */
export function deleteToken(
  doc: DesignFile,
  name: string,
  uses: ReadonlyMap<string, number>,
): Checked {
  const tokens = doc.tokens;
  const token = tokens.set[name];
  if (!token) return no(`${name} isn't in the file.`);
  if ((uses.get(name) ?? 0) > 0) return no(`Layers use ${name}.`);
  const kept = Object.fromEntries(
    dependents(tokens, name).map((other) => [
      other,
      inline(tokens, tokens.set[other] as Token, name, token),
    ]),
  );
  return {
    ok: true,
    change: { ops: [{ op: "tokens", set: { [name]: null, ...kept } }], label: `Delete ${name}` },
  };
}

/** Drop a local override so the token falls back to its linked library's value. */
export function resetTokenOverride(doc: DesignFile, name: string): Change | undefined {
  const from = tokenProvenance(doc, name);
  if (from?.kind !== "overrides") return undefined;
  return {
    ops: [{ op: "tokens", set: { [name]: null } }],
    label: `Reset ${name}`,
  };
}

// ─── New tokens ─────────────────────────────────────────────────────────────

/** What a person picks first when adding a token, and where its name starts. */
export const newKinds: readonly {
  readonly type: TokenType;
  readonly label: string;
  readonly stem: string;
}[] = [
  { type: "color", label: "Colour", stem: "color." },
  { type: "typography", label: "Type style", stem: "type." },
  { type: "dimension", label: "Size", stem: "space." },
  { type: "number", label: "Number", stem: "number." },
  { type: "fontFamily", label: "Font", stem: "font." },
  { type: "fontWeight", label: "Weight", stem: "weight." },
  { type: "shadow", label: "Shadow", stem: "shadow." },
];

/** A new token's first value: like its neighbours where the file has one. */
export function starterToken(tokens: Tokens, type: TokenType, grey: string): Token {
  const like = Object.values(tokens.set).find((token) => token.type === type);
  if (type === "color")
    return tokens.modes.length > 1
      ? { type, modes: Object.fromEntries(tokens.modes.map((mode) => [mode, grey])) }
      : { type, value: grey };
  if (like) {
    const first = tokens.modes[0] ?? "";
    const value = like.value ?? like.modes?.[first];
    if (value !== undefined) return { type, value };
  }
  const fallback: Record<TokenType, TokenValue> = {
    color: grey,
    dimension: 8,
    number: 1,
    fontFamily: "Inter",
    fontWeight: 400,
    typography: { family: "Inter", size: 15, weight: 400, leading: 1.5 },
    shadow: "0 2 8 0 rgba(0,0,0,0.2)",
  };
  return { type, value: fallback[type] };
}

export function addToken(tokens: Tokens, name: string, token: Token): Checked {
  const problem = nameProblem(tokens, name);
  if (problem) return no(problem);
  if (Object.keys(tokens.set).length >= limits.tokens)
    return no(`A file keeps up to ${limits.tokens} tokens.`);
  return {
    ok: true,
    change: { ops: [{ op: "tokens", set: { [name]: token } }], label: `Add ${name}` },
  };
}
