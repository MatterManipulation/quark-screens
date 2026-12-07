// Pulling a newer Version of a linked library: which screens it changes, what the file still
// uses that the new Version no longer has, and the file with those kept as its own so no
// screen breaks.
import { instanceProblems } from "./component-check.js";
import { changedComponents, drawnTree, ownerOf, screensUsing } from "./components.js";
import {
  copyFromKit,
  copyMotionsFromKit,
  kitClosure,
  localContent,
  motionsFromKit,
  motionTokenRefs,
  ownToken,
  rewriteLocal,
  rewriteLocalMotions,
  rewriteMotions,
  settleAssets,
  tokensFromKit,
  usedFromKit,
} from "./library-parts.js";
import {
  effectiveComponents,
  effectiveMotions,
  effectiveTokens,
  splitLibraryId,
  tokenProvenance,
  withLibraries,
} from "./library-view.js";
import { usedMotions } from "./motions.js";
import { refsIn } from "./refs.js";
import { applyDelta, findNode, stateTree } from "./states.js";
import { resolveToken } from "./tokens.js";
import type { Asset, DesignFile, Node, Token } from "./types.js";

export type BrokenLibraryItem =
  /** A component the file draws that the new Version removed. */
  | { readonly kind: "component"; readonly id: string; readonly name: string }
  /** An instance sets a variant, property or inner layer the component no longer has. */
  | {
      readonly kind: "variant";
      readonly id: string;
      readonly name: string;
      readonly problem: string;
    }
  /** A token the file uses that only this library gave it. */
  | { readonly kind: "token"; readonly id: string }
  /** A motion the file plays that the new Version removed. */
  | { readonly kind: "motion"; readonly id: string; readonly name: string };

export type LibraryUpdate = {
  /** Screens the update changes, by ID. */
  readonly screens: readonly string[];
  readonly broken: readonly BrokenLibraryItem[];
};

const json = (value: unknown) => JSON.stringify(value);

/**
 * Every tree the file's own parts draw: each screen in Default and in every state, each of its
 * own components in Default and in every variant, so an instance a state or variant switches
 * is checked as it is drawn.
 */
function ownTrees(doc: DesignFile): Node[] {
  const trees: Node[] = [];
  for (const page of doc.pages)
    for (const screen of page.screens) {
      trees.push(screen.root);
      for (const state of screen.states ?? []) trees.push(stateTree(screen, state.id));
    }
  for (const component of Object.values(doc.components ?? {})) {
    trees.push(component.root);
    for (const prop of Object.values(component.props ?? {}))
      if (prop.kind === "variant")
        for (const delta of Object.values(prop.deltas ?? {}))
          trees.push(applyDelta(component.root, delta));
  }
  return trees;
}

/** Every instance node in `value`. */
function instancesIn(value: unknown, into: Node[] = []): Node[] {
  if (Array.isArray(value)) for (const item of value) instancesIn(item, into);
  else if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (record.type === "instance" && typeof record.of === "string") into.push(value as Node);
    for (const inner of Object.values(record)) instancesIn(inner, into);
  }
  return into;
}

/** Token names whose value in some mode differs between the two files. */
function changedTokens(current: DesignFile, next: DesignFile): Set<string> {
  const before = effectiveTokens(current);
  const after = effectiveTokens(next);
  const names = new Set([...Object.keys(before.set), ...Object.keys(after.set)]);
  const modes = [...new Set([...before.modes, ...after.modes])];
  return new Set(
    [...names].filter((name) =>
      modes.some(
        (mode) => json(resolveToken(before, name, mode)) !== json(resolveToken(after, name, mode)),
      ),
    ),
  );
}

/** The kit's motions whose definition differs between the two files (added, removed, changed). */
function changedMotions(current: DesignFile, next: DesignFile, kit: string): Set<string> {
  const before = effectiveMotions(current) ?? {};
  const after = effectiveMotions(next) ?? {};
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  return new Set(
    [...ids].filter(
      (id) => splitLibraryId(id)?.kit === kit && json(before[id]) !== json(after[id]),
    ),
  );
}

/** Components (the file's and its libraries') whose canvas layers play any of `motions`. */
function componentsPlaying(doc: DesignFile, motions: ReadonlySet<string>): string[] {
  if (!motions.size) return [];
  return Object.entries(effectiveComponents(doc) ?? {})
    .filter(([, component]) =>
      [...usedMotions([component.root, component.props])].some((id) => motions.has(id)),
    )
    .map(([id]) => id);
}

/** Screens whose own canvas layers play any of `motions`. */
function screensPlaying(doc: DesignFile, motions: ReadonlySet<string>): string[] {
  if (!motions.size) return [];
  return doc.pages
    .flatMap((page) => page.screens)
    .filter((screen) =>
      [...usedMotions([screen.root, screen.states])].some((id) => motions.has(id)),
    )
    .map((screen) => screen.id);
}

/**
 * Screens whose own layers or drawn components name any of `tokens`, or play a motion (the
 * file's own or a library's) that reads one.
 */
function screensNaming(doc: DesignFile, tokens: ReadonlySet<string>): Set<string> {
  const view = withLibraries(doc);
  const reading = new Set(
    Object.entries(view.motions ?? {})
      .filter(([, motion]) => (motion.tokens ?? []).some((name) => tokens.has(name)))
      .map(([id]) => id),
  );
  const names = (value: unknown) =>
    [...refsIn(value, {}).tokens].some((name) => tokens.has(name)) ||
    (reading.size > 0 && [...usedMotions(value)].some((id) => reading.has(id)));
  const ids = new Set(
    Object.entries(view.components ?? {})
      .filter(([, component]) => names(component))
      .map(([id]) => id),
  );
  const screens = screensUsing(view, ids);
  for (const page of doc.pages)
    for (const screen of page.screens)
      if (names([screen.root, screen.states])) screens.add(screen.id);
  return screens;
}

/**
 * What moving `kit` from `current`'s snapshot to `next`'s does: the screens it changes, and
 * what the file uses that `next` no longer has (removed components, motions and tokens, and
 * instances whose variants, properties or inner layers are gone).
 */
export function libraryUpdateDiff(
  current: DesignFile,
  next: DesignFile,
  kit: string,
): LibraryUpdate {
  const before = effectiveComponents(current) ?? {};
  const after = effectiveComponents(next) ?? {};
  const inKit = (id: string) => splitLibraryId(id)?.kit === kit;
  const motions = changedMotions(current, next, kit);
  const changed = new Set([
    ...[...changedComponents({ components: before }, { components: after })].filter(inKit),
    ...componentsPlaying(current, motions),
    ...componentsPlaying(next, motions),
  ]);
  const tokens = changedTokens(current, next);
  const screens = new Set([
    ...screensPlaying(current, motions),
    ...screensPlaying(next, motions),
    ...screensUsing(withLibraries(current), changed),
    ...screensUsing(withLibraries(next), changed),
    ...screensNaming(current, tokens),
    ...screensNaming(next, tokens),
  ]);
  const broken: BrokenLibraryItem[] = [];
  const seen = new Set<string>();
  for (const id of usedFromKit(current, kit)) {
    if (Object.hasOwn(after, id)) continue;
    seen.add(id);
    broken.push({ kind: "component", id, name: before[id]?.name ?? id });
  }
  const variant = (id: string, problem: string) => {
    seen.add(id);
    broken.push({ kind: "variant", id, name: after[id]?.name ?? id, problem });
  };
  const open = (id: unknown): id is string =>
    typeof id === "string" && inKit(id) && !seen.has(id) && Object.hasOwn(after, id);
  for (const node of instancesIn(ownTrees(current))) {
    const problem = open(node.of)
      ? instanceProblems(node as Record<string, unknown>, after).problems[0]
      : undefined;
    if (problem !== undefined) variant(String(node.of), problem);
  }
  // A link pressed on a layer inside a linked instance needs that layer to stay.
  const byId = new Map(current.pages.flatMap((page) => page.screens).map((s) => [s.id, s]));
  for (const { from } of current.links ?? []) {
    const owner = from.layer === undefined ? undefined : ownerOf(from.layer);
    const screen = byId.get(from.screen);
    if (!owner || !screen || from.layer === undefined) continue;
    const id = findNode(stateTree(screen, from.state), owner.instance)?.of;
    if (!open(id)) continue;
    const had = findNode(drawnTree(current, screen, from.state), from.layer);
    if (had && !findNode(drawnTree(next, screen, from.state), from.layer))
      variant(id, `links: ${from.layer} isn't a layer inside ${after[id]?.name ?? id} any more.`);
  }
  const nextMotions = effectiveMotions(next) ?? {};
  for (const id of motionsFromKit(current, kit))
    if (!Object.hasOwn(nextMotions, id))
      broken.push({ kind: "motion", id, name: effectiveMotions(current)?.[id]?.name ?? id });
  const nextTokens = effectiveTokens(next).set;
  for (const name of refsIn(localContent(current), current).tokens) {
    const from = tokenProvenance(current, name);
    if (from?.kind === "library" && from.kit === kit && !Object.hasOwn(nextTokens, name))
      broken.push({ kind: "token", id: name });
  }
  const order = new Map(current.pages.flatMap((page) => page.screens).map((s, i) => [s.id, i]));
  return {
    screens: [...screens].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    broken,
  };
}

/**
 * `next` (the file with `kit`'s newer snapshot) with what it broke kept as the file's own:
 * removed components, and components whose instances set what the new Version dropped, are
 * copied in as they were and the file's instances point at the copies; removed motions the
 * file or those copies play, and removed tokens, are copied in as they were.
 */
export function keepRemovedFromLibrary(
  current: DesignFile,
  next: DesignFile,
  kit: string,
): DesignFile {
  const library = current.libraries?.[kit];
  if (!library) return next;
  const { broken } = libraryUpdateDiff(current, next, kit);
  const kept = broken
    .filter((item) => item.kind === "component" || item.kind === "variant")
    .map((item) => item.id);
  const copies = copyFromKit(next, library, kitClosure(library, kit, kept));
  const repoint = new Map([...copies.map].filter(([id]) => kept.includes(id)));
  // Removed motions the file or the kept components still play, as the file's own.
  const nextMotions = effectiveMotions(next) ?? {};
  const gone = motionsFromKit(current, kit, Object.values(copies.components)).filter(
    (id) => !Object.hasOwn(nextMotions, id),
  );
  const motionCopies = copyMotionsFromKit(next, library, gone);
  const rewritten = rewriteLocalMotions(rewriteLocal(next, repoint), motionCopies.map);
  const components = rewriteMotions(copies.components, motionCopies.map);
  // Removed tokens the file, the kept components or kept motions still name, aliases followed,
  // as the file's own.
  const nextTokens = effectiveTokens(next).set;
  const removed = tokensFromKit(current, kit, [
    Object.values(components),
    motionTokenRefs(library, gone),
  ]).filter((name) => !Object.hasOwn(nextTokens, name));
  const set: Record<string, Token> = { ...rewritten.tokens.set };
  for (const name of removed) {
    const token = library.tokens?.[name];
    if (token) set[name] = ownToken(token, next.tokens.modes);
  }
  // Pictures the old components drew come back as the file's own.
  const pictures = refsIn([components, set], current).pictures;
  const assets: Record<string, Asset> = { ...rewritten.assets };
  for (const id of pictures) {
    const asset = current.assets?.[id];
    if (asset && !Object.hasOwn(assets, id)) {
      const { kit: _kit, ...plain } = asset;
      assets[id] = plain;
    }
  }
  const ownComponents = { ...rewritten.components, ...components };
  const ownMotions = { ...rewritten.motions, ...motionCopies.motions };
  return settleAssets({
    ...rewritten,
    tokens: { ...rewritten.tokens, set },
    ...(Object.keys(ownComponents).length && { components: ownComponents }),
    ...(Object.keys(ownMotions).length && { motions: ownMotions }),
    ...(Object.keys(assets).length && { assets }),
  });
}
