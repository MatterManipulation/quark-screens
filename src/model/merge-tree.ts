// Pure helpers for per-layer three-way tree merging: indexing, LCS child-order diffing,
// record/field merging, subtree touch detection, and atomic tree diffing.
import { layerPartId, wantsPart } from "./merge-parts.js";
import { joinRuns } from "./runs.js";
import type { Node, RunValue } from "./types.js";

export type Only = ((part: string) => boolean) | undefined;

const structural = new Set(["id", "type", "children"]);
export const json = (value: unknown) => JSON.stringify(value);
export const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && a !== null && json(a) === json(b));

export type Indexed = {
  readonly node: Node;
  readonly parent: string | null;
  readonly index: number;
  readonly children: readonly string[];
};

export type TreeIndex = ReadonlyMap<string, Indexed>;

export function indexTree(root: Node): TreeIndex {
  const map = new Map<string, Indexed>();
  const walk = (node: Node, parent: string | null, index: number) => {
    const kids = node.children ?? [];
    map.set(node.id, {
      node,
      parent,
      index,
      children: kids.map((child) => child.id),
    });
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child) walk(child, node.id, i);
    }
  };
  walk(root, null, 0);
  return map;
}

export function fieldKeys(node: Node): string[] {
  return Object.keys(node).filter((key) => !structural.has(key));
}

export function ownFieldsSame(a: Node, b: Node): boolean {
  if (a.type !== b.type) return false;
  const keys = new Set([...fieldKeys(a), ...fieldKeys(b)]);
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  for (const key of keys) if (!same(ra[key], rb[key])) return false;
  return true;
}

/** Longest common subsequence of two string arrays, returned as the set of IDs kept in order. */
function lcsSet(a: readonly string[], b: readonly string[]): Set<string> {
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return new Set();
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i] as number[];
    const next = dp[i + 1] as number[];
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) row[j] = (next[j + 1] ?? 0) + 1;
      else row[j] = Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const keep = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      const id = a[i];
      if (id !== undefined) keep.add(id);
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) i++;
    else j++;
  }
  return keep;
}

/** Children that stayed under the same parent in `side`, but moved out of `base`'s relative order. */
export function reorderedIn(baseIdx: TreeIndex, sideIdx: TreeIndex): Set<string> {
  const moved = new Set<string>();
  for (const [parentId, baseParent] of baseIdx) {
    const sideParent = sideIdx.get(parentId);
    if (!sideParent) continue;
    const inSide = new Set(sideParent.children);
    const inBase = new Set(baseParent.children);
    const baseCommon = baseParent.children.filter((id) => inSide.has(id));
    const sideCommon = sideParent.children.filter((id) => inBase.has(id));
    if (baseCommon.length <= 1) continue;
    if (baseCommon.every((id, idx) => sideCommon[idx] === id)) continue;
    const fixed = lcsSet(baseCommon, sideCommon);
    for (const id of sideCommon) if (!fixed.has(id)) moved.add(id);
  }
  return moved;
}

/** Preceding sibling of `id` in `side` among siblings also present in `among`. */
export function anchorBefore(
  sideIdx: TreeIndex,
  id: string,
  among: ReadonlySet<string>,
): string | null {
  const entry = sideIdx.get(id);
  if (!entry || entry.parent === null) return null;
  const siblings = sideIdx.get(entry.parent)?.children ?? [];
  for (let i = entry.index - 1; i >= 0; i--) {
    const prev = siblings[i];
    if (prev !== undefined && among.has(prev)) return prev;
  }
  return null;
}

/** Three-way merge of a shallow record (`refs`, `data`, `props`, `breakpoints`). */
export function mergeRecord<V>(
  base: Readonly<Record<string, V>> | undefined,
  ours: Readonly<Record<string, V>> | undefined,
  theirs: Readonly<Record<string, V>> | undefined,
  wanted: boolean,
): { readonly value: Readonly<Record<string, V>> | undefined; readonly clashed: boolean } {
  const b = base ?? {};
  const o = ours ?? {};
  const t = theirs ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])];
  const out: Record<string, V> = {};
  let clashed = false;
  for (const key of keys) {
    const bv = b[key];
    const ov = o[key];
    const tv = t[key];
    const oursChanged = !same(bv, ov);
    const theirsChanged = !same(bv, tv);
    let chosen: V | undefined;
    if (oursChanged && wanted) {
      if (theirsChanged && !same(ov, tv)) clashed = true;
      chosen = ov;
    } else {
      chosen = tv;
    }
    if (chosen !== undefined) out[key] = chosen;
  }
  return { value: Object.keys(out).length > 0 ? out : undefined, clashed };
}

/** Three-way merge of a two-level record (`at`, `over`). */
function mergeNestedRecord(
  base: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
  ours: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
  theirs: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
  wanted: boolean,
): {
  readonly value: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
  readonly clashed: boolean;
} {
  const b = base ?? {};
  const o = ours ?? {};
  const t = theirs ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])];
  const out: Record<string, Readonly<Record<string, unknown>>> = {};
  let clashed = false;
  for (const key of keys) {
    const merged = mergeRecord(b[key], o[key], t[key], wanted);
    if (merged.clashed) clashed = true;
    if (merged.value) out[key] = merged.value;
  }
  return { value: Object.keys(out).length > 0 ? out : undefined, clashed };
}

export function mergeNodeFields(
  baseNode: Node,
  oursNode: Node,
  theirsNode: Node,
  screenId: string,
  stateId: string | undefined,
  only: Only,
  clashParts: string[],
): Node {
  const keys = new Set([...fieldKeys(baseNode), ...fieldKeys(oursNode), ...fieldKeys(theirsNode)]);
  const b = baseNode as Record<string, unknown>;
  const o = oursNode as Record<string, unknown>;
  const t = theirsNode as Record<string, unknown>;
  const out: Record<string, unknown> = { id: theirsNode.id, type: theirsNode.type };
  let changed = false;

  for (const key of keys) {
    const part = layerPartId(screenId, theirsNode.id, { state: stateId, field: key });
    const wanted = wantsPart(only, part);
    const bv = b[key];
    const ov = o[key];
    const tv = t[key];
    let chosen: unknown;

    if (key === "props") {
      const merged = mergeRecord(
        bv as Readonly<Record<string, unknown>> | undefined,
        ov as Readonly<Record<string, unknown>> | undefined,
        tv as Readonly<Record<string, unknown>> | undefined,
        wanted,
      );
      if (merged.clashed) clashParts.push(part);
      chosen = merged.value;
    } else if (key === "at" || key === "over") {
      const merged = mergeNestedRecord(
        bv as Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
        ov as Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
        tv as Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
        wanted,
      );
      if (merged.clashed) clashParts.push(part);
      chosen = merged.value;
    } else {
      const oursChanged = !same(bv, ov);
      const theirsChanged = !same(bv, tv);
      if (oursChanged && wanted) {
        if (theirsChanged && !same(ov, tv)) clashParts.push(part);
        chosen = ov;
      } else {
        chosen = tv;
      }
    }

    if (chosen !== undefined) out[key] = chosen;
    if (!same(chosen, tv)) changed = true;
  }

  // Keep `runs` and `text` coherent when one side edited plain text and the other had styled runs.
  if (out.type === "text" && Array.isArray(out.runs)) {
    const joined = joinRuns(out.runs as readonly RunValue[]);
    if (joined !== out.text) {
      delete out.runs;
      changed = true;
    }
  }
  return changed ? (out as Node) : theirsNode;
}

/** Whether `side` edited, moved, or added anything inside `rootId`'s base subtree. */
export function subtreeTouched(
  rootId: string,
  baseIdx: TreeIndex,
  sideIdx: TreeIndex,
  sideReordered: ReadonlySet<string>,
  removedInOther: ReadonlySet<string>,
  extraTouched?: ReadonlySet<string>,
): boolean {
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id) continue;
    if (extraTouched?.has(id)) return true;
    const b = baseIdx.get(id);
    const s = sideIdx.get(id);
    if (!b || !s) continue;
    if (!ownFieldsSame(b.node, s.node)) return true;
    if (b.parent !== s.parent || sideReordered.has(id)) return true;
    for (const childId of s.children) {
      if (!baseIdx.has(childId)) return true;
      const childBase = baseIdx.get(childId);
      if (childBase && childBase.parent !== id) return true;
    }
    for (const childId of b.children) {
      // Only descend into children deleted alongside `rootId`, never rescued children.
      if (removedInOther.has(childId) && sideIdx.get(childId)?.parent === id) stack.push(childId);
    }
  }
  return false;
}

/** Whether `ours` touched `rootId`'s removed subtree in a way that `only` selects. */
export function oursWantsSubtree(
  rootId: string,
  baseIdx: TreeIndex,
  oursIdx: TreeIndex,
  oursReordered: ReadonlySet<string>,
  removedInTheirs: ReadonlySet<string>,
  screenId: string,
  stateId: string | undefined,
  only: Only,
  extraTouched?: ReadonlySet<string>,
): boolean {
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id) continue;
    if (extraTouched?.has(id)) return true;
    const b = baseIdx.get(id);
    const o = oursIdx.get(id);
    if (!b || !o) continue;
    const whole = layerPartId(screenId, id, { state: stateId });
    if (b.node.type !== o.node.type && wantsPart(only, whole)) return true;
    const rb = b.node as Record<string, unknown>;
    const ro = o.node as Record<string, unknown>;
    for (const key of new Set([...fieldKeys(b.node), ...fieldKeys(o.node)])) {
      if (
        !same(rb[key], ro[key]) &&
        wantsPart(only, layerPartId(screenId, id, { state: stateId, field: key }))
      )
        return true;
    }
    if (
      (b.parent !== o.parent || oursReordered.has(id)) &&
      wantsPart(only, layerPartId(screenId, id, { state: stateId, field: "place" }))
    )
      return true;
    for (const childId of o.children) {
      if (
        !baseIdx.has(childId) &&
        wantsPart(only, layerPartId(screenId, childId, { state: stateId }))
      )
        return true;
      const childBase = baseIdx.get(childId);
      if (
        childBase &&
        childBase.parent !== id &&
        wantsPart(only, layerPartId(screenId, childId, { state: stateId, field: "place" }))
      )
        return true;
    }
    for (const childId of b.children) {
      if (removedInTheirs.has(childId) && oursIdx.get(childId)?.parent === id) stack.push(childId);
    }
  }
  return false;
}

/**
 * Three-way merge of relative sibling order for children staying under the same parent in all
 * three trees, via pairwise order constraints (no LCS tie-break ambiguity on opposite moves).
 */
export function mergeCommonOrder(
  baseKids: readonly string[],
  oursKids: readonly string[],
  theirsKids: readonly string[],
  common: ReadonlySet<string>,
  oursReordered: ReadonlySet<string>,
  screenId: string,
  stateId: string | undefined,
  only: Only,
): { readonly order: readonly string[]; readonly clashes: readonly string[] } {
  const bOrder = baseKids.filter((id) => common.has(id));
  const oOrder = oursKids.filter((id) => common.has(id));
  const tOrder = theirsKids.filter((id) => common.has(id));
  if (bOrder.length <= 1) return { order: tOrder, clashes: [] };

  const sameList = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((id, i) => b[i] === id);
  const placePart = (id: string) => layerPartId(screenId, id, { state: stateId, field: "place" });

  if (sameList(bOrder, oOrder)) return { order: tOrder, clashes: [] };
  if (sameList(oOrder, tOrder)) return { order: oOrder, clashes: [] };

  const oPos = new Map(oOrder.map((id, i) => [id, i]));
  const tPos = new Map(tOrder.map((id, i) => [id, i]));

  const edges = new Map<string, Set<string>>(bOrder.map((id) => [id, new Set<string>()]));
  const indeg = new Map<string, number>(bOrder.map((id) => [id, 0]));
  const oursTouched = new Set<string>();
  const theirsTouched = new Set<string>();

  for (let i = 0; i < bOrder.length; i++) {
    for (let j = i + 1; j < bOrder.length; j++) {
      const u = bOrder[i] as string;
      const v = bOrder[j] as string;
      const oFlip = (oPos.get(u) ?? 0) > (oPos.get(v) ?? 0);
      const tFlip = (tPos.get(u) ?? 0) > (tPos.get(v) ?? 0);
      if (oFlip) {
        oursTouched.add(u);
        oursTouched.add(v);
      }
      if (tFlip) {
        theirsTouched.add(u);
        theirsTouched.add(v);
      }
      const wantFlip =
        oFlip && (!only || wantsPart(only, placePart(u)) || wantsPart(only, placePart(v)));
      const flipped = (wantFlip && !tFlip) || (tFlip && !oFlip) || (oFlip && tFlip);
      const from = flipped ? v : u;
      const to = flipped ? u : v;
      edges.get(from)?.add(to);
      indeg.set(to, (indeg.get(to) ?? 0) + 1);
    }
  }

  const ready = bOrder.filter((id) => (indeg.get(id) ?? 0) === 0);
  const out: string[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => (oPos.get(a) ?? 0) - (oPos.get(b) ?? 0));
    const cur = ready.shift() as string;
    out.push(cur);
    for (const next of edges.get(cur) ?? []) {
      const d = (indeg.get(next) ?? 0) - 1;
      indeg.set(next, d);
      if (d === 0) ready.push(next);
    }
  }

  if (out.length === bOrder.length) return { order: out, clashes: [] };

  const placed = new Set(out);
  const stuck = bOrder.filter((id) => !placed.has(id));
  const both = stuck.filter((id) => oursTouched.has(id) && theirsTouched.has(id));
  const reordered = stuck.filter((id) => oursReordered.has(id));
  const culprits = both.length > 0 ? both : reordered.length > 0 ? reordered : stuck.slice(0, 1);
  const clashes = culprits.filter((id) => wantsPart(only, placePart(id))).map(placePart);
  return { order: clashes.length > 0 ? oOrder : tOrder, clashes };
}

export type AtomChange = {
  readonly id: string;
  readonly change: "added" | "changed" | "removed";
  readonly value: unknown;
  /** Parent layer ID that is newly added in `proposed` (so keeping this layer brings it). */
  readonly newParent?: string;
};

/** Every atomic layer/field change between two trees. */
export function treeAtoms(
  baseRoot: Node,
  proposedRoot: Node,
  screenId: string,
  stateId: string | undefined,
): AtomChange[] {
  const atoms: AtomChange[] = [];
  const baseIdx = indexTree(baseRoot);
  const propIdx = indexTree(proposedRoot);
  const propReordered = reorderedIn(baseIdx, propIdx);
  const removed = new Set([...baseIdx.keys()].filter((id) => !propIdx.has(id)));
  const added = new Set([...propIdx.keys()].filter((id) => !baseIdx.has(id)));

  for (const [id, entry] of propIdx) {
    const b = baseIdx.get(id);
    const parentNeed =
      entry.parent && added.has(entry.parent)
        ? layerPartId(screenId, entry.parent, { state: stateId })
        : undefined;
    if (!b) {
      const { children: _children, ...own } = entry.node;
      atoms.push({
        id: layerPartId(screenId, id, { state: stateId }),
        change: "added",
        value: own,
        ...(parentNeed && { newParent: parentNeed }),
      });
      continue;
    }
    if (b.node.type !== entry.node.type) {
      const { children: _children, ...own } = entry.node;
      atoms.push({
        id: layerPartId(screenId, id, { state: stateId }),
        change: "changed",
        value: own,
        ...(parentNeed && { newParent: parentNeed }),
      });
      continue;
    }
    if (b.parent !== entry.parent || propReordered.has(id)) {
      atoms.push({
        id: layerPartId(screenId, id, { state: stateId, field: "place" }),
        change: "changed",
        value: undefined,
        ...(parentNeed && { newParent: parentNeed }),
      });
    }
    const keys = new Set([...fieldKeys(b.node), ...fieldKeys(entry.node)]);
    const rb = b.node as Record<string, unknown>;
    const rp = entry.node as Record<string, unknown>;
    for (const key of keys) {
      if (!same(rb[key], rp[key])) {
        atoms.push({
          id: layerPartId(screenId, id, { state: stateId, field: key }),
          change: "changed",
          value: rp[key],
        });
      }
    }
  }

  for (const id of removed) {
    const parent = baseIdx.get(id)?.parent;
    if (parent !== null && parent !== undefined && removed.has(parent)) continue;
    atoms.push({
      id: layerPartId(screenId, id, { state: stateId }),
      change: "removed",
      value: undefined,
    });
  }
  return atoms;
}
