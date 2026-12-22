// Fine-grained partial Keep expansion: turns a screen or breakpoints part into atomic
// screen-field, layer, layer-field, state, state-field and breakpoint parts with their needs.
import { pageOf, screenById } from "./edit.js";
import { splitLibraryId, tokenProvenance } from "./library-view.js";
import { linkKey } from "./merge.js";
import { breakpointPartId, clashTitle, layerPartId, parsePartId } from "./merge-parts.js";
import { screenAtomChanges } from "./merge-screens.js";
import { indexTree } from "./merge-tree.js";
import type { KeepPlan, Part } from "./partial.js";
import { findNode, stateTree } from "./states.js";
import type { DesignFile, Node } from "./types.js";

/** All descendant layer IDs of `layerId` inside `root` (including `layerId` itself). */
function subtreeSet(root: Node | undefined, layerId: string): Set<string> {
  const out = new Set<string>([layerId]);
  if (!root) return out;
  const idx = indexTree(root);
  const stack = [layerId];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur) continue;
    for (const child of idx.get(cur)?.children ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

type Helpers = {
  readonly refsIn: (
    value: unknown,
    file: DesignFile,
  ) => {
    tokens: Set<string>;
    components: Set<string>;
    pictures: Set<string>;
    motions: Set<string>;
  };
  readonly standsIn: (
    base: DesignFile,
    at: { readonly screen: string; readonly state?: string; readonly layer?: string },
  ) => boolean;
  readonly withNeeds: (parts: readonly Part[], chosen: Iterable<string>) => Set<string>;
  readonly takeParts: (
    base: DesignFile,
    proposed: DesignFile,
    ids: ReadonlySet<string>,
  ) => DesignFile;
};

/** Atomic parts of one existing screen with their needs. */
function expandedScreenParts(
  base: DesignFile,
  proposed: DesignFile,
  screenId: string,
  topIds: ReadonlySet<string>,
  helpers: Helpers,
): readonly Part[] {
  const baseScreen = screenById(base, screenId);
  const propScreen = screenById(proposed, screenId);
  const basePage = pageOf(base, screenId)?.id;
  const propPage = pageOf(proposed, screenId)?.id;
  if (!baseScreen || !propScreen || !basePage || !propPage) return [];
  const atoms = screenAtomChanges(baseScreen, propScreen, { base: basePage, proposed: propPage });
  const atomIds = new Set(atoms.map((a) => a.id));
  const validNeed = (need: string) => topIds.has(need) || atomIds.has(need);
  const baseLinks = base.links ?? [];
  const propLinkKeys = new Set((proposed.links ?? []).map(linkKey));

  return atoms.map((atom) => {
    const needs: string[] = [];
    const need = (id: string) => {
      if (validNeed(id)) needs.push(id);
    };
    // A linked component or token comes with its library's part.
    const needComponent = (id: string) => {
      need(`component:${id}`);
      const kit = splitLibraryId(id)?.kit;
      if (kit !== undefined) need(`library:${kit}`);
    };
    const needMotion = (id: string) => {
      need(`motion:${id}`);
      const kit = splitLibraryId(id)?.kit;
      if (kit !== undefined) need(`library:${kit}`);
    };
    const needToken = (name: string) => {
      need(`token:${name}`);
      const from = tokenProvenance(proposed, name);
      if (from?.kind === "library") need(`library:${from.kit}`);
    };
    if (atom.newParent) need(atom.newParent);
    if (atom.value !== undefined) {
      const refs = helpers.refsIn(atom.value, proposed);
      for (const name of refs.tokens) needToken(name);
      for (const id of refs.components) needComponent(id);
      for (const id of refs.pictures) need(`picture:${id}`);
      for (const id of refs.motions) needMotion(id);
    }
    const parsed = parsePartId(atom.id);
    // Retargeting an instance's `.of` (or editing its props/over) brings its component along.
    if (parsed.kind === "layer" && parsed.field === "of" && typeof atom.value === "string") {
      needComponent(atom.value);
    } else if (parsed.kind === "layer" && (parsed.field === "props" || parsed.field === "over")) {
      const node = findNode(stateTree(propScreen, parsed.state), parsed.layer);
      if (node?.type === "instance" && typeof node.of === "string") needComponent(node.of);
    } else if (
      parsed.kind === "layer" &&
      parsed.field === "motion" &&
      typeof atom.value === "string"
    ) {
      const node = findNode(stateTree(propScreen, parsed.state), parsed.layer);
      if (node?.type === "canvas") needMotion(atom.value);
    } else if (
      parsed.kind === "layer" &&
      (parsed.field === "params" || parsed.field === "stillAt")
    ) {
      const node = findNode(stateTree(propScreen, parsed.state), parsed.layer);
      if (node?.type === "canvas" && typeof node.motion === "string") needMotion(node.motion);
    }
    if (parsed.kind === "screen" && parsed.field === "page" && validNeed(`page:${propPage}`)) {
      needs.push(`page:${propPage}`);
    }
    if (
      parsed.kind === "screen" &&
      parsed.field === "under" &&
      propScreen.under &&
      !helpers.standsIn(base, propScreen.under) &&
      validNeed(`screen:${propScreen.under.screen}`)
    ) {
      needs.push(`screen:${propScreen.under.screen}`);
    }
    if (parsed.kind === "layer" && atom.change === "removed") {
      const baseTree = stateTree(baseScreen, parsed.state);
      const propTree = stateTree(propScreen, parsed.state);
      const gone = subtreeSet(baseTree, parsed.layer);
      // Rescued children moved out of the deleted frame must move before the frame goes.
      for (const childId of gone) {
        if (childId === parsed.layer) continue;
        if (findNode(propTree, childId)) {
          const moveNeed = layerPartId(screenId, childId, { state: parsed.state, field: "place" });
          if (validNeed(moveNeed)) needs.push(moveNeed);
        }
      }
      for (const link of baseLinks) {
        if (
          link.from.screen === screenId &&
          link.from.layer !== undefined &&
          gone.has(link.from.layer) &&
          !propLinkKeys.has(linkKey(link))
        ) {
          const id = `link:${linkKey(link)}`;
          if (validNeed(id)) needs.push(id);
        }
      }
    }
    return {
      id: atom.id,
      kind: "screen",
      name: clashTitle(atom.id, proposed, base),
      change: atom.change,
      needs: [...new Set(needs)].filter((need) => need !== atom.id),
    };
  });
}

function expandedBreakpointParts(base: DesignFile, proposed: DesignFile): readonly Part[] {
  const b = base.breakpoints ?? {};
  const p = proposed.breakpoints ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(p)])].filter((k) => b[k] !== p[k]);
  return keys.map((key) => ({
    id: breakpointPartId(key),
    kind: "other",
    name: `Widths · ${key}`,
    change: b[key] === undefined ? "added" : p[key] === undefined ? "removed" : "changed",
    needs: [],
  }));
}

/** Plan a Keep when `chosen` or `mine` names layer, field, state, screen-field or breakpoint parts. */
export function planExpandedKeep(
  base: DesignFile,
  proposed: DesignFile,
  topParts: readonly Part[],
  expanded: ReadonlySet<string>,
  expandBreakpoints: boolean,
  chosen: readonly string[] | undefined,
  mine: readonly string[],
  helpers: Helpers,
): KeepPlan {
  const topIds = new Set(topParts.map((part) => part.id));
  const byScreen = new Map<string, readonly Part[]>();
  for (const screenId of expanded) {
    byScreen.set(screenId, expandedScreenParts(base, proposed, screenId, topIds, helpers));
  }
  const bpParts = expandBreakpoints ? expandedBreakpointParts(base, proposed) : [];
  const parts: Part[] = topParts.flatMap((part) => {
    if (expandBreakpoints && part.id === "breakpoints") return [...bpParts];
    const parsed = parsePartId(part.id);
    if (parsed.kind === "screen" && !parsed.field && byScreen.has(parsed.screen)) {
      return [...(byScreen.get(parsed.screen) ?? [])];
    }
    const needs = part.needs.flatMap((need) => {
      const np = parsePartId(need);
      if (np.kind === "screen" && !np.field && byScreen.has(np.screen))
        return (byScreen.get(np.screen) ?? []).map((atom) => atom.id);
      // A width this part uses comes with it width by width once widths are split up.
      if (need === "breakpoints" && expandBreakpoints) return bpParts.map((bp) => bp.id);
      return [need];
    });
    return [{ ...part, needs: [...new Set(needs)] }];
  });

  const partIds = new Set(parts.map((part) => part.id));
  const expandIds = (ids: readonly string[], isMine: boolean): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (partIds.has(id)) out.push(id);
      const parsed = parsePartId(id);
      if (parsed.kind === "breakpoints" && !parsed.key && expandBreakpoints) {
        for (const bp of bpParts) out.push(bp.id);
      } else if (parsed.kind === "screen" && !parsed.field && byScreen.has(parsed.screen)) {
        // Whole `screen:<id>` covers EVERY atomic change on that screen (both in chosen and in mine).
        for (const atom of byScreen.get(parsed.screen) ?? []) out.push(atom.id);
      } else if (parsed.kind === "layer" && !parsed.field && byScreen.has(parsed.screen)) {
        const baseScreen = screenById(base, parsed.screen);
        const propScreen = screenById(proposed, parsed.screen);
        const descendants = isMine
          ? new Set([
              ...subtreeSet(
                baseScreen ? stateTree(baseScreen, parsed.state) : undefined,
                parsed.layer,
              ),
              ...subtreeSet(
                propScreen ? stateTree(propScreen, parsed.state) : undefined,
                parsed.layer,
              ),
            ])
          : new Set([parsed.layer]);
        for (const atom of byScreen.get(parsed.screen) ?? []) {
          const ap = parsePartId(atom.id);
          if (ap.kind !== "layer") continue;
          // In `mine` on a Default layer delete/resurrect clash, also settle state edits to that layer.
          const matchState = ap.state === parsed.state || (isMine && parsed.state === undefined);
          if (matchState && descendants.has(ap.layer)) out.push(atom.id);
        }
      } else if (parsed.kind === "state" && !parsed.field && byScreen.has(parsed.screen)) {
        for (const atom of byScreen.get(parsed.screen) ?? []) {
          const ap = parsePartId(atom.id);
          if (
            (ap.kind === "state" && ap.state === parsed.state) ||
            (ap.kind === "layer" && ap.state === parsed.state)
          )
            out.push(atom.id);
        }
      }
    }
    return [...new Set(out)];
  };

  const settled = new Set(expandIds(mine, true));
  const chosenIds = chosen === undefined ? parts.map((part) => part.id) : expandIds(chosen, false);
  const wanted = helpers.withNeeds(parts, chosenIds);
  const keep = new Set([...wanted].filter((id) => !settled.has(id)));
  const done = new Set([...keep, ...settled]);
  const rest = new Set(parts.map((part) => part.id).filter((id) => !done.has(id)));
  return {
    keep,
    rest,
    restBase: rest.size > 0 ? helpers.takeParts(base, proposed, done) : undefined,
  };
}
