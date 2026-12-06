// Three-way merge of one screen: its own fields (per field), its layer tree, and its states
// (per state ID, per metadata field, and per layer edit). Also lists atomic screen changes.
import { mergeTree } from "./merge-layers.js";
import { screenFieldPartId, statePartId, wantsPart } from "./merge-parts.js";
import {
  type AtomChange,
  indexTree,
  mergeRecord,
  type Only,
  same,
  treeAtoms,
} from "./merge-tree.js";
import { applyDelta, diffNode, pruneDelta } from "./states.js";
import type { Destination, Node, NodeDelta, Picks, Screen, ScreenState } from "./types.js";

const screenScalarFields = [
  "name",
  "w",
  "h",
  "x",
  "y",
  "mode",
  "ends",
  "ready",
  "ref",
  "refNotes",
  "widths",
  "insets",
  "under",
] as const;

const stateScalarFields = ["name", "ends", "keyboard", "under"] as const;

/** Layer IDs in `candidates` (deleted in Default on the other side) that `side` edited in a state. */
function stateTouchedLayers(
  base: Screen,
  side: Screen,
  candidates: ReadonlySet<string>,
  only?: Only,
): Set<string> {
  const touched = new Set<string>();
  if (candidates.size === 0) return touched;
  const baseStates = new Map((base.states ?? []).map((s) => [s.id, s]));
  for (const s of side.states ?? []) {
    const bs = baseStates.get(s.id);
    // Compare state deltas materialized on `side.root` (where `candidates` still exist).
    const before = bs ? applyDelta(side.root, pruneDelta(side.root, bs.delta)) : side.root;
    const after = applyDelta(side.root, pruneDelta(side.root, s.delta));
    if (same(before, after)) continue;
    const atoms = treeAtoms(before, after, side.id, s.id);
    const sideIdx = indexTree(side.root);
    for (const atom of atoms) {
      if (only && !wantsPart(only, atom.id)) continue;
      const slash = atom.id.indexOf("/");
      if (slash < 0) continue;
      const tail = atom.id.slice(slash + 1);
      const dot = tail.indexOf(".");
      const layerId = dot >= 0 ? tail.slice(0, dot) : tail;
      // Direct edit to a candidate layer or to a child inside a candidate layer.
      let cur: string | null = layerId;
      while (cur !== null) {
        if (candidates.has(cur)) touched.add(cur);
        cur = sideIdx.get(cur)?.parent ?? null;
      }
      // Also check new layers added inside a candidate parent in the state.
      const afterParent = indexTree(after).get(layerId)?.parent ?? null;
      let p = afterParent;
      while (p !== null) {
        if (candidates.has(p)) touched.add(p);
        p = sideIdx.get(p)?.parent ?? null;
      }
    }
  }
  return touched;
}

function mergeStateMeta(
  screenId: string,
  base: ScreenState,
  ours: ScreenState,
  theirs: ScreenState,
  only: Only,
  clashParts: string[],
): Omit<ScreenState, "delta"> {
  const pickScalar = <K extends (typeof stateScalarFields)[number]>(key: K): ScreenState[K] => {
    const part = statePartId(screenId, base.id, key);
    const b = base[key];
    const o = ours[key];
    const t = theirs[key];
    if (!same(b, o) && wantsPart(only, part)) {
      if (!same(b, t) && !same(o, t)) clashParts.push(part);
      return o;
    }
    return t;
  };
  const name = pickScalar("name");
  const ends = pickScalar("ends");
  const keyboard = pickScalar("keyboard");
  const under = pickScalar("under");
  const dataPart = statePartId(screenId, base.id, "data");
  const data = mergeRecord<string>(base.data, ours.data, theirs.data, wantsPart(only, dataPart));
  if (data.clashed) clashParts.push(dataPart);
  return {
    id: theirs.id,
    name,
    ...(ends && { ends }),
    ...(keyboard !== undefined && { keyboard }),
    ...(data.value && { data: data.value as Picks }),
    ...(under && { under }),
  };
}

/** Whether `ours` changed state `o` since `b` in any way `only` selects. */
function oursWantsState(
  screenId: string,
  baseRoot: Node,
  oursRoot: Node,
  b: ScreenState,
  o: ScreenState,
  only: Only,
): boolean {
  if (same(b, o)) return false;
  if (!only || wantsPart(only, statePartId(screenId, b.id))) return true;
  for (const key of stateScalarFields) {
    if (!same(b[key], o[key]) && wantsPart(only, statePartId(screenId, b.id, key))) return true;
  }
  if (!same(b.data, o.data) && wantsPart(only, statePartId(screenId, b.id, "data"))) return true;
  const bTree = applyDelta(oursRoot, pruneDelta(oursRoot, b.delta));
  const oTree = applyDelta(oursRoot, pruneDelta(oursRoot, o.delta));
  if (treeAtoms(bTree, oTree, screenId, b.id).some((atom) => wantsPart(only, atom.id))) return true;
  // Also check against baseRoot in case ours edited a layer whose root changed.
  const bBase = applyDelta(baseRoot, pruneDelta(baseRoot, b.delta));
  const oBase = applyDelta(baseRoot, pruneDelta(baseRoot, o.delta));
  return treeAtoms(bBase, oBase, screenId, b.id).some((atom) => wantsPart(only, atom.id));
}

/** Merge a screen's states per state ID, per metadata field, and per layer edit. */
function mergeStates(
  base: Screen,
  ours: Screen,
  theirs: Screen,
  mergedRoot: Node,
  resurrectedDefault: ReadonlySet<string>,
  only: Only,
  clashParts: string[],
): readonly ScreenState[] | undefined {
  const baseMap = new Map((base.states ?? []).map((s) => [s.id, s]));
  const oursMap = new Map((ours.states ?? []).map((s) => [s.id, s]));
  const theirsMap = new Map((theirs.states ?? []).map((s) => [s.id, s]));
  const theirsOrder = (theirs.states ?? []).map((s) => s.id);
  const oursOrder = (ours.states ?? []).map((s) => s.id);

  const merged = new Map<string, ScreenState>();
  const allStateIds = new Set([...baseMap.keys(), ...oursMap.keys(), ...theirsMap.keys()]);

  for (const id of allStateIds) {
    const b = baseMap.get(id);
    const o = oursMap.get(id);
    const t = theirsMap.get(id);
    const part = statePartId(base.id, id);

    if (b && o && t) {
      const meta = mergeStateMeta(base.id, b, o, t, only, clashParts);
      // Materialize each side's delta over `mergedRoot` so Default edits never cause duplicate state clashes.
      const bTree = applyDelta(mergedRoot, pruneDelta(mergedRoot, b.delta));
      const oTree = applyDelta(mergedRoot, pruneDelta(mergedRoot, o.delta));
      let tTree = applyDelta(mergedRoot, pruneDelta(mergedRoot, t.delta));
      // Layers resurrected from `theirs`'s Default delete had their state overrides pruned on
      // `theirs`; restore `bTree`'s state values on them so they don't raise a duplicate state clash.
      if (resurrectedDefault.size > 0) {
        const bIdx = indexTree(bTree);
        const patch = (node: Node): Node => {
          const kids = node.children?.map(patch);
          const baseStateNode = resurrectedDefault.has(node.id)
            ? bIdx.get(node.id)?.node
            : undefined;
          if (baseStateNode) {
            const { children: _c, ...own } = baseStateNode;
            return { ...own, ...(kids && { children: kids }) } as Node;
          }
          return kids?.some((c, i) => c !== node.children?.[i])
            ? { ...node, children: kids }
            : node;
        };
        tTree = patch(tTree);
      }
      const tree = mergeTree(bTree, oTree, tTree, { screenId: base.id, stateId: id, only });
      for (const c of tree.clashParts) clashParts.push(c);
      const delta: NodeDelta = diffNode(mergedRoot, tree.root);
      merged.set(id, { ...meta, delta });
    } else if (b && !o && t) {
      if (wantsPart(only, part)) {
        if (!same(b, t)) clashParts.push(part);
      } else {
        merged.set(id, { ...t, delta: pruneDelta(mergedRoot, t.delta) });
      }
    } else if (b && o && !t) {
      if (oursWantsState(base.id, base.root, ours.root, b, o, only)) {
        clashParts.push(part);
        merged.set(id, { ...o, delta: pruneDelta(mergedRoot, o.delta) });
      }
    } else if (!b && o && !t) {
      if (wantsPart(only, part)) merged.set(id, { ...o, delta: pruneDelta(mergedRoot, o.delta) });
    } else if (!b && !o && t) {
      merged.set(id, { ...t, delta: pruneDelta(mergedRoot, t.delta) });
    } else if (!b && o && t) {
      if (same(o, t)) {
        merged.set(id, { ...o, delta: pruneDelta(mergedRoot, o.delta) });
      } else if (wantsPart(only, part)) {
        clashParts.push(part);
        merged.set(id, { ...o, delta: pruneDelta(mergedRoot, o.delta) });
      } else {
        merged.set(id, { ...t, delta: pruneDelta(mergedRoot, t.delta) });
      }
    }
  }

  if (merged.size === 0) return undefined;
  const list = theirsOrder.filter((id) => merged.has(id));
  const placed = new Set(list);
  const unplaced = [...merged.keys()]
    .filter((id) => !placed.has(id))
    .sort((a, b) => oursOrder.indexOf(a) - oursOrder.indexOf(b));
  for (const id of unplaced) {
    const idx = oursOrder.indexOf(id);
    let after = -1;
    for (let k = idx - 1; k >= 0; k--) {
      const prior = oursOrder[k];
      if (prior !== undefined) {
        const pos = list.indexOf(prior);
        if (pos >= 0) {
          after = pos;
          break;
        }
      }
    }
    list.splice(after < 0 ? 0 : after + 1, 0, id);
  }
  return list.flatMap((id) => {
    const state = merged.get(id);
    return state ? [state] : [];
  });
}

export type MergedScreen = {
  readonly screen: Screen;
  readonly page: string;
  readonly clashParts: readonly string[];
};

/** Three-way merge of an existing screen (present in base, ours, and theirs). */
export function mergeScreen(
  base: Screen,
  ours: Screen,
  theirs: Screen,
  pages: { readonly base: string; readonly ours: string; readonly theirs: string },
  only?: Only,
): MergedScreen {
  if (same(base, ours) && pages.base === pages.ours) {
    return { screen: theirs, page: pages.theirs, clashParts: [] };
  }

  const clashParts: string[] = [];
  const pickField = <K extends (typeof screenScalarFields)[number]>(key: K): Screen[K] => {
    const part = screenFieldPartId(base.id, key);
    const b = base[key];
    const o = ours[key];
    const t = theirs[key];
    if (!same(b, o) && wantsPart(only, part)) {
      if (!same(b, t) && !same(o, t)) clashParts.push(part);
      return o;
    }
    return t;
  };

  let targetPage = pages.theirs;
  const pagePart = screenFieldPartId(base.id, "page");
  if (pages.base !== pages.ours && wantsPart(only, pagePart)) {
    if (pages.base !== pages.theirs && pages.ours !== pages.theirs) clashParts.push(pagePart);
    targetPage = pages.ours;
  }

  const name = pickField("name");
  const w = pickField("w");
  const h = pickField("h");
  const x = pickField("x");
  const y = pickField("y");
  const mode = pickField("mode");
  const ends = pickField("ends");
  const ready = pickField("ready");
  const ref = pickField("ref");
  const refNotes = pickField("refNotes");
  const widths = pickField("widths");
  const insets = pickField("insets");
  const under = pickField("under") as Destination | undefined;

  const refsPart = screenFieldPartId(base.id, "refs");
  const refs = mergeRecord<string>(base.refs, ours.refs, theirs.refs, wantsPart(only, refsPart));
  if (refs.clashed) clashParts.push(refsPart);
  const dataPart = screenFieldPartId(base.id, "data");
  const data = mergeRecord<string>(base.data, ours.data, theirs.data, wantsPart(only, dataPart));
  if (data.clashed) clashParts.push(dataPart);

  // Detect Default delete vs state override before merging Default so state edits aren't silently pruned.
  const baseIdx = indexTree(base.root);
  const oursIdx = indexTree(ours.root);
  const theirsIdx = indexTree(theirs.root);
  const removedByOurs = new Set([...baseIdx.keys()].filter((id) => !oursIdx.has(id)));
  const removedByTheirs = new Set([...baseIdx.keys()].filter((id) => !theirsIdx.has(id)));
  const theirsExtraTouched = stateTouchedLayers(base, theirs, removedByOurs);
  const oursExtraTouched = stateTouchedLayers(base, ours, removedByTheirs, only);

  const tree = mergeTree(base.root, ours.root, theirs.root, {
    screenId: base.id,
    only,
    oursExtraTouched,
    theirsExtraTouched,
  });
  for (const c of tree.clashParts) clashParts.push(c);

  const mergedIdx = indexTree(tree.root);
  const resurrectedDefault = new Set([...removedByTheirs].filter((id) => mergedIdx.has(id)));
  const states = mergeStates(base, ours, theirs, tree.root, resurrectedDefault, only, clashParts);

  const next: Screen = {
    id: base.id,
    name,
    w,
    h,
    x,
    y,
    root: tree.root,
    ...(states && states.length > 0 && { states }),
    ...(mode !== undefined && { mode }),
    ...(ends && { ends }),
    ...(ready && { ready }),
    ...(ref !== undefined && { ref }),
    ...(refs.value && { refs: refs.value }),
    ...(refNotes !== undefined && { refNotes }),
    ...(widths !== undefined && { widths }),
    ...(insets !== undefined && { insets }),
    ...(data.value && { data: data.value as Picks }),
    ...(under !== undefined && { under }),
  };

  return {
    screen: same(next, theirs) ? theirs : next,
    page: targetPage,
    clashParts,
  };
}

/** Every atomic change within an existing screen between `base` and `proposed`. */
export function screenAtomChanges(
  base: Screen,
  proposed: Screen,
  pages: { readonly base: string; readonly proposed: string },
): readonly AtomChange[] {
  const atoms: AtomChange[] = [];
  if (pages.base !== pages.proposed) {
    atoms.push({
      id: screenFieldPartId(base.id, "page"),
      change: "changed",
      value: pages.proposed,
    });
  }
  for (const key of screenScalarFields) {
    if (!same(base[key], proposed[key])) {
      atoms.push({ id: screenFieldPartId(base.id, key), change: "changed", value: proposed[key] });
    }
  }
  if (!same(base.refs, proposed.refs)) {
    atoms.push({ id: screenFieldPartId(base.id, "refs"), change: "changed", value: proposed.refs });
  }
  if (!same(base.data, proposed.data)) {
    atoms.push({ id: screenFieldPartId(base.id, "data"), change: "changed", value: proposed.data });
  }
  atoms.push(...treeAtoms(base.root, proposed.root, base.id, undefined));

  const baseStates = new Map((base.states ?? []).map((s) => [s.id, s]));
  const propStates = new Map((proposed.states ?? []).map((s) => [s.id, s]));
  for (const [id, ps] of propStates) {
    const bs = baseStates.get(id);
    if (!bs) {
      atoms.push({ id: statePartId(base.id, id), change: "added", value: ps });
      continue;
    }
    for (const key of stateScalarFields) {
      if (!same(bs[key], ps[key])) {
        atoms.push({ id: statePartId(base.id, id, key), change: "changed", value: ps[key] });
      }
    }
    if (!same(bs.data, ps.data)) {
      atoms.push({ id: statePartId(base.id, id, "data"), change: "changed", value: ps.data });
    }
    const bTree = applyDelta(proposed.root, pruneDelta(proposed.root, bs.delta));
    const pTree = applyDelta(proposed.root, pruneDelta(proposed.root, ps.delta));
    atoms.push(...treeAtoms(bTree, pTree, base.id, id));
  }
  for (const id of baseStates.keys()) {
    if (!propStates.has(id)) {
      atoms.push({ id: statePartId(base.id, id), change: "removed", value: undefined });
    }
  }
  return atoms;
}
