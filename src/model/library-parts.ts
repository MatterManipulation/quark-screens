// What linking, unlinking, detaching and pulling an update share: instance and canvas
// rewrites, free component and motion IDs, copies of a library's components and motions into
// the file, and which carried pictures still belong to whom.
import { usedComponents } from "./components.js";
import {
  effectiveTokens,
  libraryComponentId,
  splitLibraryId,
  tokenProvenance,
} from "./library-view.js";
import { cssMotions, usedMotions } from "./motions.js";
import { refsIn } from "./refs.js";
import { aliasChain } from "./tokens.js";
import type { Asset, Component, DesignFile, LinkedLibrary, Motion, Token } from "./types.js";

export type LibraryResult<T = DesignFile> =
  | { readonly ok: true; readonly doc: T }
  | { readonly ok: false; readonly problem: string };

export const refused = (problem: string): { readonly ok: false; readonly problem: string } => ({
  ok: false,
  problem,
});

/** A kit ID: what `<kit>.` prefixes, so never a dot or a slash. */
export const kitIdPattern = /^[a-z][a-z0-9-]{0,31}$/;
export const componentIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * `value` with every instance whose `of` is in `map` pointing at its new ID instead, and
 * every state or variant change that sets an instance's `of`.
 */
export function rewriteOf<T>(value: T, map: ReadonlyMap<string, string>): T {
  if (!map.size) return value;
  const walk = (item: unknown, changes = false): unknown => {
    if (Array.isArray(item)) {
      const next = item.map((inner) => walk(inner));
      return next.some((inner, index) => inner !== item[index]) ? next : item;
    }
    if (typeof item !== "object" || item === null) return item;
    const record = item as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(record)) {
      const next =
        key === "of" && (changes || record.type === "instance") && typeof inner === "string"
          ? (map.get(inner) ?? inner)
          : walk(inner, key === "set");
      if (next !== inner) changed = true;
      out[key] = next;
    }
    return changed ? out : item;
  };
  return walk(value) as T;
}

/**
 * `value` with every canvas layer whose `motion` is in `map` playing its new ID instead, and
 * every state or variant change and instance override that sets one (a change's layer type
 * isn't known there, so a CSS loop's name is never taken for a motion).
 */
export function rewriteMotions<T>(value: T, map: ReadonlyMap<string, string>): T {
  if (!map.size) return value;
  // `overrides`: `item` is an instance's `over`, each of its values a change to one layer.
  const walk = (item: unknown, changes = false, overrides = false): unknown => {
    if (Array.isArray(item)) {
      const next = item.map((inner) => walk(inner));
      return next.some((inner, index) => inner !== item[index]) ? next : item;
    }
    if (typeof item !== "object" || item === null) return item;
    const record = item as Record<string, unknown>;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(record)) {
      const named =
        !overrides &&
        key === "motion" &&
        typeof inner === "string" &&
        (record.type === "canvas" || (changes && !cssMotions.has(inner)));
      const next = named
        ? (map.get(inner as string) ?? inner)
        : overrides
          ? walk(inner, true)
          : walk(inner, key === "set", key === "over");
      if (next !== inner) changed = true;
      out[key] = next;
    }
    return changed ? out : item;
  };
  return walk(value) as T;
}

/**
 * What the file itself holds that may name tokens, components and pictures: its own motions'
 * tokens as `{name}` references too.
 */
export function localContent(doc: DesignFile): unknown {
  const motionTokens = Object.values(doc.motions ?? {}).flatMap((motion) =>
    (motion.tokens ?? []).map((name) => `{${name}}`),
  );
  return [doc.pages, doc.components, doc.tokens.set, motionTokens];
}

/** The file's own pages and components with `map` applied to their instances. */
export function rewriteLocal(doc: DesignFile, map: ReadonlyMap<string, string>): DesignFile {
  if (!map.size) return doc;
  const pages = rewriteOf(doc.pages, map);
  const components = rewriteOf(doc.components, map);
  return {
    ...doc,
    pages,
    ...(components && { components }),
  };
}

/** The file's own pages and components with `map` applied to their canvas layers. */
export function rewriteLocalMotions(doc: DesignFile, map: ReadonlyMap<string, string>): DesignFile {
  if (!map.size) return doc;
  const pages = rewriteMotions(doc.pages, map);
  const components = rewriteMotions(doc.components, map);
  return {
    ...doc,
    pages,
    ...(components && { components }),
  };
}

/** `base`, else `base-2`, `base-3`…: an ID none of `taken` has, fit for a component. */
export function freeId(base: string, taken: ReadonlySet<string>): string {
  const clean = componentIdPattern.test(base) ? base : "component";
  if (!taken.has(clean)) return clean;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${clean.slice(0, 64 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A library's components `ids` stand on, theirs included: the closure inside the kit. */
export function kitClosure(library: LinkedLibrary, kit: string, ids: Iterable<string>): string[] {
  const out = new Set<string>();
  const queue = [...ids];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const split = splitLibraryId(id);
    const component = split?.kit === kit ? library.components?.[split.id] : undefined;
    if (!component || out.has(id)) continue;
    out.add(id);
    queue.push(...usedComponents([component.root, component.props]));
  }
  return [...out];
}

/**
 * Copies of a kit's components (`<kit>.<id>` each) as the file's own, under free IDs, their
 * instances of each other pointing at the copies. `named` fixes the ID of a copy.
 */
export function copyFromKit(
  doc: DesignFile,
  library: LinkedLibrary,
  ids: readonly string[],
  named: ReadonlyMap<string, string> = new Map(),
): { readonly components: Record<string, Component>; readonly map: Map<string, string> } {
  const taken = new Set([...Object.keys(doc.components ?? {}), ...named.values()]);
  const map = new Map<string, string>();
  for (const id of ids) {
    const fixed = named.get(id);
    const local = fixed ?? freeId(splitLibraryId(id)?.id ?? id, taken);
    taken.add(local);
    map.set(id, local);
  }
  const components: Record<string, Component> = {};
  for (const [id, local] of map) {
    const component = library.components?.[splitLibraryId(id)?.id ?? ""];
    if (component) components[local] = rewriteOf(component, map);
  }
  return { components, map };
}

/** A library token as the file's own: only the file's modes, and a value whatever they are. */
export function ownToken(token: Token, modes: readonly string[]): Token {
  if (!token.modes) return token;
  const kept = Object.entries(token.modes).filter(([mode]) => modes.includes(mode));
  const first = Object.values(token.modes)[0];
  const value = token.value ?? (kept.length ? undefined : first);
  const { modes: _all, value: _value, ...rest } = token;
  return {
    ...rest,
    ...(value !== undefined && { value }),
    ...(kept.length && { modes: Object.fromEntries(kept) }),
  };
}

/**
 * Each carried picture belongs to a library that lists it, else to the file once its own
 * layers use it, else it goes. Pictures the file brought itself are never touched.
 */
export function settleAssets(doc: DesignFile): DesignFile {
  if (!doc.assets) return doc;
  const libraries = Object.entries(doc.libraries ?? {});
  const used = refsIn(localContent(doc), doc).pictures;
  let changed = false;
  const assets: Record<string, Asset> = {};
  for (const [id, asset] of Object.entries(doc.assets)) {
    if (asset.kit === undefined) {
      assets[id] = asset;
      continue;
    }
    const owner = libraries.find(([, library]) => library.assets?.includes(id))?.[0];
    if (owner === asset.kit) {
      assets[id] = asset;
      continue;
    }
    changed = true;
    const { kit: _kit, ...plain } = asset;
    if (owner !== undefined) assets[id] = { ...plain, kit: owner };
    else if (used.has(id)) assets[id] = plain;
  }
  if (!changed) return doc;
  if (Object.keys(assets).length) return { ...doc, assets };
  const { assets: _none, ...rest } = doc;
  return rest;
}

/**
 * The kit's motions (`<kit>.<id>`) the file's own pages and components play, and `extra`
 * (components about to be copied in) too.
 */
export function motionsFromKit(doc: DesignFile, kit: string, extra: unknown = []): string[] {
  return [...usedMotions([doc.pages, doc.components, extra])].filter(
    (id) => splitLibraryId(id)?.kit === kit,
  );
}

/** What a motion plays: two motions alike in it draw the same whatever they are called. */
const motionPlay = (motion: Motion) =>
  JSON.stringify([
    motion.code,
    motion.fps ?? null,
    motion.stillAt ?? null,
    motion.tokens ?? [],
    motion.params ?? {},
  ]);

/**
 * Copies of a kit's motions (`<kit>.<id>` each) as the file's own, under IDs its motions
 * don't have yet; a motion the file already has one just like (an earlier copy) is reused.
 */
export function copyMotionsFromKit(
  doc: DesignFile,
  library: LinkedLibrary,
  ids: readonly string[],
): { readonly motions: Record<string, Motion>; readonly map: Map<string, string> } {
  const own = Object.entries(doc.motions ?? {});
  const taken = new Set(own.map(([id]) => id));
  const motions: Record<string, Motion> = {};
  const map = new Map<string, string>();
  for (const id of ids) {
    const base = splitLibraryId(id)?.id ?? id;
    const motion = library.motions?.[base];
    if (!motion) continue;
    const play = motionPlay(motion);
    const alike = own
      .filter(([, mine]) => motionPlay(mine) === play)
      .map(([local]) => local)
      .sort((a, b) => Number(b === base) - Number(a === base))[0];
    if (alike !== undefined) {
      map.set(id, alike);
      continue;
    }
    const local = freeId(base, taken);
    taken.add(local);
    map.set(id, local);
    motions[local] = motion;
  }
  return { motions, map };
}

/** The tokens a kit's motions read, as `{name}` references `tokensFromKit` follows. */
export function motionTokenRefs(library: LinkedLibrary, ids: readonly string[]): string[] {
  return ids.flatMap((id) =>
    (library.motions?.[splitLibraryId(id)?.id ?? ""]?.tokens ?? []).map((name) => `{${name}}`),
  );
}

/** The kit's components the file's own pages and components use directly. */
export function usedFromKit(doc: DesignFile, kit: string): string[] {
  return [...usedComponents([doc.pages, doc.components])].filter(
    (id) => splitLibraryId(id)?.kit === kit,
  );
}

/**
 * Tokens only `kit` gives the file (it wins for them) that the file's own parts or `extra`
 * use, aliases followed.
 */
export function tokensFromKit(doc: DesignFile, kit: string, extra: unknown = []): string[] {
  const tokens = effectiveTokens(doc);
  const named = refsIn([localContent(doc), extra], doc).tokens;
  const reached = new Set<string>();
  for (const name of named)
    for (const mode of tokens.modes)
      for (const step of aliasChain(tokens, name, mode)) reached.add(step);
  return [...reached].filter((name) => {
    const from = tokenProvenance(doc, name);
    return from?.kind === "library" && from.kit === kit;
  });
}

export { libraryComponentId };
