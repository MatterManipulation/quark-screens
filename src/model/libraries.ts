// Design libraries: any file's saved Version linked into another as an embedded snapshot of
// its own tokens, components and motions (never its libraries'). Linking, unlinking, copying a linked
// component into the file and pulling an update are pure: the tool layer reads the library's
// file and Version, and checks the result as it checks any edit.

import { usedComponents } from "./components.js";
import {
  componentIdPattern,
  copyFromKit,
  copyMotionsFromKit,
  kitClosure,
  kitIdPattern,
  type LibraryResult,
  libraryComponentId,
  motionsFromKit,
  motionTokenRefs,
  ownToken,
  refused,
  rewriteLocal,
  rewriteLocalMotions,
  rewriteMotions,
  rewriteOf,
  settleAssets,
  tokensFromKit,
  usedFromKit,
} from "./library-parts.js";
import { splitLibraryId } from "./library-view.js";
import { usedMotions } from "./motions.js";
import { refsIn } from "./refs.js";
import { type Asset, type DesignFile, type LinkedLibrary, limits, type Token } from "./types.js";

export { kitIdPattern, type LibraryResult } from "./library-parts.js";
export {
  type BrokenLibraryItem,
  keepRemovedFromLibrary,
  type LibraryUpdate,
  libraryUpdateDiff,
} from "./library-update.js";
export {
  type ComponentProvenance,
  componentProvenance,
  effectiveComponents,
  effectiveMotions,
  effectiveTokens,
  libraryComponentId,
  motionProvenance,
  ownParts,
  splitLibraryId,
  type TokenProvenance,
  tokenProvenance,
  withLibraries,
} from "./library-view.js";

const listed = (items: readonly string[]) =>
  items.length > 4
    ? `${items.slice(0, 4).join(", ")} and ${items.length - 4} more`
    : items.join(", ");

/** What linking carries: the embedded library and the pictures and fonts it uses. */
export type LibrarySnapshot = {
  readonly library: LinkedLibrary;
  readonly assets: Readonly<Record<string, Asset>>;
  /** The source's modes as it declares them: its first holds its tokens' plain values. */
  readonly modes?: readonly string[];
};

export type LibraryMeta = {
  readonly file: string;
  readonly title: string;
  readonly rev: number;
  readonly note?: string;
};

/** What the tool layer read for one `link_library` op: the snapshot, or why it couldn't. */
export type LinkSource = LibrarySnapshot | { readonly refused: string };

/**
 * A library from `source` at one Version: only its own tokens, components and motions, its
 * instances of its own components and canvas layers of its own motions renamed `<kit>.<id>`,
 * and the pictures and fonts they use (each tagged with the kit, without its alias, so names
 * never clash with the file's own). Refused when its components draw components or play
 * motions of a library it links itself: those would name a kit the linking file doesn't have.
 */
export function snapshotLibrary(source: DesignFile, meta: LibraryMeta, kit: string): LinkSource {
  const own = Object.keys(source.components ?? {});
  const ownMotions = source.motions ?? {};
  const foreign = Object.entries(source.components ?? {}).flatMap(([id, component]) => [
    ...[...usedComponents([component.root, component.props])]
      .filter((used) => !Object.hasOwn(source.components ?? {}, used))
      .map((used) => `${id} draws ${used}`),
    ...[...usedMotions([component.root, component.props])]
      .filter((used) => !Object.hasOwn(ownMotions, used))
      .map((used) => `${id} plays ${used}`),
  ]);
  if (foreign.length)
    return {
      refused: `from: ${meta.title}'s components use another library's (${listed(foreign)}); a library carries only its own components and motions. Copy those into ${meta.title} first.`,
    };
  const map = new Map(own.map((id) => [id, libraryComponentId(kit, id)]));
  const motionMap = new Map(Object.keys(ownMotions).map((id) => [id, libraryComponentId(kit, id)]));
  const components = rewriteMotions(rewriteOf(source.components ?? {}, map), motionMap);
  const tokens = source.tokens.set;
  const pictures = [...refsIn([tokens, components], source).pictures].sort();
  const assets: Record<string, Asset> = {};
  for (const id of pictures) {
    const asset = source.assets?.[id];
    if (!asset) continue;
    const { alias: _alias, kit: _kit, ...plain } = asset;
    assets[id] = { ...plain, kit };
  }
  const library: LinkedLibrary = {
    file: meta.file,
    title: meta.title,
    rev: meta.rev,
    ...(meta.note && { note: meta.note }),
    ...(Object.keys(tokens).length && { tokens }),
    ...(own.length && { components }),
    ...(Object.keys(ownMotions).length && { motions: ownMotions }),
    ...(Object.keys(assets).length && { assets: Object.keys(assets) }),
  };
  return { library, assets, modes: source.tokens.modes };
}

/** The modes a library's tokens tell apart: the ones it `declared` (its first holds the plain
 * values, so no token names it) and any a token gives a value for; none when no token does. */
export function libraryModes(
  library: LinkedLibrary,
  declared: readonly string[] = [],
): readonly string[] {
  const named = Object.values(library.tokens ?? {}).flatMap((token) =>
    Object.keys(token.modes ?? {}),
  );
  return named.length ? [...new Set([...declared, ...named])] : [];
}

/**
 * The file with `library` linked as `kit`, or its link moved to this snapshot, and the
 * library's modes the file lacks added after its own while they fit. Local tokens that
 * override the library's stay as they are; pictures only the old snapshot carried go.
 */
export function applyLibraryLink(
  doc: DesignFile,
  kit: string,
  library: LinkedLibrary,
  assets: Readonly<Record<string, Asset>>,
  declared?: readonly string[],
): LibraryResult {
  if (!kitIdPattern.test(kit))
    return refused("id: name the library with lowercase letters, digits or -, like matter.");
  const linked = doc.libraries ?? {};
  if (!Object.hasOwn(linked, kit) && Object.keys(linked).length >= limits.libraries)
    return refused(`A file links up to ${limits.libraries} libraries.`);
  const carried: Record<string, Asset> = { ...doc.assets };
  for (const [id, asset] of Object.entries(assets))
    if (!Object.hasOwn(carried, id)) carried[id] = { ...asset, kit };
  const own = doc.tokens.modes;
  const lacking = libraryModes(library, declared).filter((mode) => !own.includes(mode));
  const modes = own.length + lacking.length <= limits.modes ? [...own, ...lacking] : own;
  const next: DesignFile = {
    ...doc,
    ...(modes !== own && { tokens: { ...doc.tokens, modes } }),
    libraries: { ...linked, [kit]: library },
    ...(Object.keys(carried).length && { assets: carried }),
  };
  return { ok: true, doc: settleAssets(next) };
}

/**
 * The file without `kit`. `"used"` first copies what the file still uses into it (tokens by
 * name, components and motions under free IDs with their instances and canvas layers
 * renamed); `"none"` refuses while anything uses it.
 */
export function unlinkLibrary(doc: DesignFile, kit: string, keep: "used" | "none"): LibraryResult {
  const library = doc.libraries?.[kit];
  if (!library) return refused(`id: ${kit} isn't a library this file links.`);
  const components = kitClosure(library, kit, usedFromKit(doc, kit));
  const copies = copyFromKit(doc, library, components);
  const motions = motionsFromKit(doc, kit, Object.values(copies.components));
  const tokens = tokensFromKit(doc, kit, [
    Object.values(copies.components),
    motionTokenRefs(library, motions),
  ]);
  if (keep === "none" && (components.length || motions.length || tokens.length))
    return refused(
      `${library.title} is still used: ${listed([...components, ...motions, ...tokens.map((name) => `{${name}}`)])}. Unlink with keep "used" to copy them into this file.`,
    );
  const { [kit]: _gone, ...rest } = doc.libraries ?? {};
  const motionCopies = copyMotionsFromKit(doc, library, motions);
  const rewritten = rewriteLocalMotions(rewriteLocal(doc, copies.map), motionCopies.map);
  const set: Record<string, Token> = { ...doc.tokens.set };
  for (const name of tokens) {
    const token = library.tokens?.[name];
    if (token) set[name] = ownToken(token, doc.tokens.modes);
  }
  const { libraries: _libraries, ...plain } = rewritten;
  const ownComponents = {
    ...rewritten.components,
    ...rewriteMotions(copies.components, motionCopies.map),
  };
  const ownMotions = { ...doc.motions, ...motionCopies.motions };
  const next: DesignFile = {
    ...plain,
    tokens: { ...doc.tokens, set },
    ...(Object.keys(ownComponents).length && { components: ownComponents }),
    ...(Object.keys(ownMotions).length && { motions: ownMotions }),
    ...(Object.keys(rest).length && { libraries: rest }),
  };
  return { ok: true, doc: settleAssets(next) };
}

/**
 * A linked component (and the kit's components it draws, and the kit's motions they play)
 * copied into the file under `localId` (else a free ID from its own), with the file's
 * instances of it pointing at the copy.
 */
export function detachLibraryComponent(
  doc: DesignFile,
  fullId: string,
  localId?: string,
): LibraryResult<{ readonly file: DesignFile; readonly id: string }> {
  const split = splitLibraryId(fullId);
  const library = split ? doc.libraries?.[split.kit] : undefined;
  if (!split || !library?.components?.[split.id])
    return refused(`component: ${fullId} isn't a linked component of this file.`);
  if (localId !== undefined && Object.hasOwn(doc.components ?? {}, localId))
    return refused(`as: ${localId} is already a component of this file.`);
  if (localId !== undefined && !componentIdPattern.test(localId))
    return refused("as: use 1 to 64 letters, digits, - or _.");
  const helpers = kitClosure(library, split.kit, [fullId]).filter((id) => id !== fullId);
  const named = new Map(localId === undefined ? [] : [[fullId, localId]]);
  const copies = copyFromKit(doc, library, [fullId, ...helpers], named);
  const id = copies.map.get(fullId) ?? fullId;
  const rewritten = rewriteLocal(doc, new Map([[fullId, id]]));
  // Its motions come along as the file's own, so the copy plays without the library.
  const motions = copyMotionsFromKit(
    doc,
    library,
    motionsFromKit({ ...doc, pages: [], components: {} }, split.kit, copies.components),
  );
  const ownMotions = { ...doc.motions, ...motions.motions };
  return {
    ok: true,
    doc: {
      file: {
        ...rewritten,
        components: {
          ...rewritten.components,
          ...rewriteMotions(copies.components, motions.map),
        },
        ...(Object.keys(ownMotions).length && { motions: ownMotions }),
      },
      id,
    },
  };
}

type LibraryOp =
  | { readonly op: "link_library"; readonly id: string }
  | { readonly op: "unlink_library"; readonly id: string; readonly keep?: "used" | "none" };

const isLibraryOp = (op: { readonly op: string }): op is LibraryOp =>
  op.op === "link_library" || op.op === "unlink_library";

/**
 * A `link_library` or `unlink_library` step applied, with a note of what it brought or
 * copied in; undefined for any other op.
 */
export function applyLibraryOp(
  file: DesignFile,
  op: { readonly op: string },
  source: LinkSource | undefined,
  notes: string[],
  fail: (at: string, message: string) => never,
): DesignFile | undefined {
  if (!isLibraryOp(op)) return undefined;
  if (op.op === "link_library") {
    if (!source) return fail("link_library", "from: name a design file to link.");
    if ("refused" in source) return fail("link_library", source.refused);
    const linked = applyLibraryLink(file, op.id, source.library, source.assets, source.modes);
    if (!linked.ok) return fail("link_library", linked.problem);
    const { library } = source;
    const ids = Object.keys(library.components ?? {}).map((id) => libraryComponentId(op.id, id));
    const tokens = Object.keys(library.tokens ?? {}).length;
    const motions = Object.keys(library.motions ?? {}).map((id) => libraryComponentId(op.id, id));
    const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
    const played = motions.length
      ? `, ${counted(motions.length, "motion")} (${listed(motions)})`
      : "";
    const lacking = libraryModes(library, source.modes).filter(
      (mode) => !file.tokens.modes.includes(mode),
    );
    const added = lacking.filter((mode) => linked.doc.tokens.modes.includes(mode));
    const modes = added.length
      ? ` Added its mode${added.length > 1 ? "s" : ""} ${added.join(", ")}.`
      : lacking.length
        ? ` Its modes ${lacking.join(", ")} aren't this file's: a file has up to ${limits.modes}.`
        : "";
    notes.push(
      `Linked ${library.title} (Version ${library.rev}) as ${op.id}: ${counted(ids.length, "component")}${ids.length ? ` (${listed(ids)})` : ""}${played} and ${counted(tokens, "token")}.${modes}`,
    );
    return linked.doc;
  }
  const unlinked = unlinkLibrary(file, op.id, op.keep ?? "used");
  if (!unlinked.ok) return fail("unlink_library", unlinked.problem);
  const copied = [
    ...Object.keys(unlinked.doc.components ?? {}).filter(
      (id) => !Object.hasOwn(file.components ?? {}, id),
    ),
    ...Object.keys(unlinked.doc.motions ?? {}).filter(
      (id) => !Object.hasOwn(file.motions ?? {}, id),
    ),
    ...Object.keys(unlinked.doc.tokens.set)
      .filter((name) => !Object.hasOwn(file.tokens.set, name))
      .map((name) => `{${name}}`),
  ];
  if (copied.length) notes.push(`Copied into this file: ${listed(copied)}.`);
  return unlinked.doc;
}
