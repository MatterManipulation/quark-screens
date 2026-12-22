// How a file reads with its linked libraries: tokens in one flat namespace under the file's
// own (a local token of the same name wins), components and motions under `<kit>.<id>` beside
// the file's own. Memoised per file object, so a file without libraries reads exactly as before and a
// linked one keeps one stable token set and component set for drawing caches.
import type { Components, DesignFile, LinkedLibrary, Motions, Tokens } from "./types.js";

/** A linked component's ID in the file that links it. */
export const libraryComponentId = (kit: string, id: string) => `${kit}.${id}`;

/** `matter.button` → { kit: "matter", id: "button" }; undefined for a local ID. */
export function splitLibraryId(
  id: string,
): { readonly kit: string; readonly id: string } | undefined {
  const dot = id.indexOf(".");
  return dot > 0 && dot < id.length - 1
    ? { kit: id.slice(0, dot), id: id.slice(dot + 1) }
    : undefined;
}

const tokensCache = new WeakMap<object, Tokens>();
/** By the libraries, then the file's own components: moving a layer changes neither. */
const componentsCache = new WeakMap<object, WeakMap<object, Components>>();
const NO_COMPONENTS: Components = {};
const motionsCache = new WeakMap<object, Motions | undefined>();
const viewCache = new WeakMap<object, DesignFile>();
/** Resolved views by the file they were made from, so provenance reads the file's own parts. */
const rawOf = new WeakMap<object, object>();

const linked = (doc: Pick<DesignFile, "libraries">): readonly [string, LinkedLibrary][] =>
  Object.entries(doc.libraries ?? {});

/** The file's tokens with every library's beneath its own: the set drawing resolves against. */
export function effectiveTokens(doc: Pick<DesignFile, "tokens" | "libraries">): Tokens {
  if (rawOf.has(doc)) return doc.tokens;
  const libraries = linked(doc).filter(([, library]) => library.tokens);
  if (!libraries.length) return doc.tokens;
  const cached = tokensCache.get(doc);
  if (cached) return cached;
  const set = Object.assign(
    {},
    ...libraries.map(([, library]) => library.tokens),
    doc.tokens.set,
  ) as Tokens["set"];
  const tokens: Tokens = { modes: doc.tokens.modes, set };
  tokensCache.set(doc, tokens);
  return tokens;
}

/** The file's components with every library's as `<kit>.<id>`. */
export function effectiveComponents(
  doc: Pick<DesignFile, "components" | "libraries">,
): Components | undefined {
  if (rawOf.has(doc)) return doc.components;
  const libraries = linked(doc).filter(([, library]) => library.components);
  if (!libraries.length) return doc.components;
  const own = doc.components ?? NO_COMPONENTS;
  const byOwn = componentsCache.get(doc.libraries ?? doc) ?? new WeakMap<object, Components>();
  const cached = byOwn.get(own);
  if (cached) return cached;
  const prefixed = libraries.flatMap(([kit, library]) =>
    Object.entries(library.components ?? {}).map(
      ([id, component]) => [libraryComponentId(kit, id), component] as const,
    ),
  );
  const components: Components = { ...Object.fromEntries(prefixed), ...own };
  byOwn.set(own, components);
  componentsCache.set(doc.libraries ?? doc, byOwn);
  return components;
}

/** The file's motions with every library's as `<kit>.<id>`. */
export function effectiveMotions(
  doc: Pick<DesignFile, "motions" | "libraries">,
): Motions | undefined {
  if (rawOf.has(doc)) return doc.motions;
  const libraries = linked(doc).filter(([, library]) => library.motions);
  if (!libraries.length) return doc.motions;
  if (motionsCache.has(doc)) return motionsCache.get(doc);
  const prefixed = libraries.flatMap(([kit, library]) =>
    Object.entries(library.motions ?? {}).map(
      ([id, motion]) => [libraryComponentId(kit, id), motion] as const,
    ),
  );
  const motions: Motions = { ...Object.fromEntries(prefixed), ...doc.motions };
  motionsCache.set(doc, motions);
  return motions;
}

/**
 * The file as everything that draws, checks, inspects or exports it reads it: its tokens,
 * components and motions with the libraries' merged in. Never stored: edits and merges take the file itself.
 */
export function withLibraries(doc: DesignFile): DesignFile {
  if (rawOf.has(doc) || !doc.libraries) return doc;
  const cached = viewCache.get(doc);
  if (cached) return cached;
  const components = effectiveComponents(doc);
  const motions = effectiveMotions(doc);
  const view: DesignFile = {
    ...doc,
    tokens: effectiveTokens(doc),
    ...(components && { components }),
    ...(motions && { motions }),
  };
  rawOf.set(view, doc);
  viewCache.set(doc, view);
  return view;
}

/** The file a resolved view was made from (the file itself otherwise). */
export function ownParts<T extends object>(doc: T): T {
  return (rawOf.get(doc) as T | undefined) ?? doc;
}

export type TokenProvenance =
  | { readonly kind: "local" }
  | { readonly kind: "library"; readonly kit: string }
  /** The file's own token of the same name wins over the library's. */
  | { readonly kind: "overrides"; readonly kit: string };

/** Where a token's value comes from; undefined when neither the file nor a library has it. */
export function tokenProvenance(
  doc: Pick<DesignFile, "tokens" | "libraries">,
  name: string,
): TokenProvenance | undefined {
  const own = ownParts(doc);
  // The last library holding it wins among libraries, as effectiveTokens merges them.
  const kit = linked(own)
    .filter(([, library]) => library.tokens && Object.hasOwn(library.tokens, name))
    .at(-1)?.[0];
  if (Object.hasOwn(own.tokens.set, name))
    return kit === undefined ? { kind: "local" } : { kind: "overrides", kit };
  return kit === undefined ? undefined : { kind: "library", kit };
}

export type ComponentProvenance =
  | { readonly kind: "local" }
  | { readonly kind: "library"; readonly kit: string; readonly sourceId: string };

/** Where a component comes from; undefined when the file can't draw it. */
export function componentProvenance(
  doc: Pick<DesignFile, "components" | "libraries">,
  id: string,
): ComponentProvenance | undefined {
  const own = ownParts(doc);
  if (own.components && Object.hasOwn(own.components, id)) return { kind: "local" };
  const split = splitLibraryId(id);
  const library = split && own.libraries?.[split.kit];
  return split && library?.components && Object.hasOwn(library.components, split.id)
    ? { kind: "library", kit: split.kit, sourceId: split.id }
    : undefined;
}

/** Where a motion comes from; undefined when the file can't draw it. */
export function motionProvenance(
  doc: Pick<DesignFile, "motions" | "libraries">,
  id: string,
): ComponentProvenance | undefined {
  const own = ownParts(doc);
  if (own.motions && Object.hasOwn(own.motions, id)) return { kind: "local" };
  const split = splitLibraryId(id);
  const library = split && own.libraries?.[split.kit];
  return split && library?.motions && Object.hasOwn(library.motions, split.id)
    ? { kind: "library", kit: split.kit, sourceId: split.id }
    : undefined;
}
