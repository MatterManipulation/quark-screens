// Three-way merge of a layer tree per layer ID, per field, and per placement (parent + sibling order).
import { layerPartId, wantsPart } from "./merge-parts.js";
import {
  anchorBefore,
  indexTree,
  mergeCommonOrder,
  mergeNodeFields,
  type Only,
  oursWantsSubtree,
  ownFieldsSame,
  reorderedIn,
  same,
  subtreeTouched,
} from "./merge-tree.js";
import type { Node } from "./types.js";

export type MergedTree = {
  readonly root: Node;
  readonly clashParts: readonly string[];
};

export type MergeTreeOptions = {
  readonly screenId: string;
  readonly stateId?: string;
  readonly only?: Only;
  /** Layers touched by `ours` in a screen state (for Default delete-vs-state-edit detection). */
  readonly oursExtraTouched?: ReadonlySet<string>;
  /** Layers touched by `theirs` in a screen state (for Default delete-vs-state-edit detection). */
  readonly theirsExtraTouched?: ReadonlySet<string>;
};

/** Insert `unplaced` IDs into `list` after their nearest preceding sibling in `sideKids`. */
function insertAnchored(
  list: string[],
  unplaced: readonly string[],
  sideKids: readonly string[],
): void {
  const sorted = [...unplaced].sort((a, b) => {
    const ai = sideKids.indexOf(a);
    const bi = sideKids.indexOf(b);
    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
  });
  for (const id of sorted) {
    const idx = sideKids.indexOf(id);
    let at = list.length;
    if (idx >= 0) {
      let after = -1;
      for (let k = idx - 1; k >= 0; k--) {
        const prior = sideKids[k];
        if (prior === undefined) continue;
        const pos = list.indexOf(prior);
        if (pos >= 0) {
          after = pos;
          break;
        }
      }
      at = after < 0 ? 0 : after + 1;
    }
    list.splice(at, 0, id);
  }
}

/** Three-way merge of a layer tree per layer ID, per field, and per placement. */
export function mergeTree(
  baseRoot: Node,
  oursRoot: Node,
  theirsRoot: Node,
  options: MergeTreeOptions,
): MergedTree {
  const { screenId, stateId, only, oursExtraTouched, theirsExtraTouched } = options;
  const hasExtra = (oursExtraTouched?.size ?? 0) > 0 || (theirsExtraTouched?.size ?? 0) > 0;
  if (!hasExtra && same(baseRoot, oursRoot)) return { root: theirsRoot, clashParts: [] };
  if (!hasExtra && same(baseRoot, theirsRoot) && !only) return { root: oursRoot, clashParts: [] };

  const baseIdx = indexTree(baseRoot);
  const oursIdx = indexTree(oursRoot);
  const theirsIdx = indexTree(theirsRoot);
  const oursReordered = reorderedIn(baseIdx, oursIdx);
  const theirsReordered = reorderedIn(baseIdx, theirsIdx);

  const clashParts: string[] = [];
  const clashSet = new Set<string>();
  const addClash = (part: string) => {
    if (!clashSet.has(part)) {
      clashSet.add(part);
      clashParts.push(part);
    }
  };

  if (baseRoot.id !== oursRoot.id || baseRoot.id !== theirsRoot.id) {
    const oursChanged =
      !same(baseRoot, oursRoot) &&
      wantsPart(only, layerPartId(screenId, oursRoot.id, { state: stateId }));
    const theirsChanged = !same(baseRoot, theirsRoot);
    if (oursChanged) {
      if (theirsChanged && !same(oursRoot, theirsRoot))
        addClash(layerPartId(screenId, oursRoot.id, { state: stateId }));
      return { root: oursRoot, clashParts };
    }
    return { root: theirsRoot, clashParts };
  }

  const rootId = baseRoot.id;
  const removedByOurs = new Set<string>();
  const removedByTheirs = new Set<string>();
  for (const id of baseIdx.keys()) {
    if (!oursIdx.has(id)) removedByOurs.add(id);
    if (!theirsIdx.has(id)) removedByTheirs.add(id);
  }

  const nodes = new Map<string, Node>();
  const fromOursPlace = new Set<string>();
  const resolvedParent = new Map<string, string | null>();

  // 1. Removals on ours (only layers actually absent from `ours`; rescued children survive).
  const oursRemovedKept = new Set<string>();
  const oursRemovedApplied = new Set<string>();
  for (const id of removedByOurs) {
    if (removedByTheirs.has(id)) continue;
    const parentId = baseIdx.get(id)?.parent ?? null;
    const isTop = parentId === null || !removedByOurs.has(parentId);
    const movedOutByTheirs =
      !isTop &&
      theirsIdx.has(id) &&
      theirsIdx.get(id)?.parent !== parentId &&
      !removedByOurs.has(theirsIdx.get(id)?.parent ?? "");
    if (!isTop && !movedOutByTheirs) continue;
    const part = layerPartId(screenId, id, { state: stateId });
    if (!wantsPart(only, part)) {
      const stack = [id];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || !theirsIdx.has(cur)) continue;
        oursRemovedKept.add(cur);
        for (const c of theirsIdx.get(cur)?.children ?? []) stack.push(c);
      }
      continue;
    }
    if (subtreeTouched(id, baseIdx, theirsIdx, theirsReordered, removedByOurs, theirsExtraTouched))
      addClash(part);
    oursRemovedApplied.add(id);
  }

  const isGoneByOurs = (id: string): boolean => {
    // A layer still present in `ours` (e.g. moved out of a deleted frame) was never deleted by `ours`.
    if (oursIdx.has(id)) return false;
    if (oursRemovedKept.has(id)) return false;
    if (oursRemovedApplied.has(id)) return true;
    let cur = baseIdx.get(id)?.parent ?? null;
    while (cur !== null) {
      if (oursRemovedKept.has(cur)) return false;
      if (oursRemovedApplied.has(cur)) return true;
      cur = baseIdx.get(cur)?.parent ?? null;
    }
    return false;
  };

  // 2. Removals on theirs (resurrect with a clash if ours touched the removed subtree or state override).
  const resurrected = new Set<string>();
  for (const id of removedByTheirs) {
    if (removedByOurs.has(id)) continue;
    const parentId = baseIdx.get(id)?.parent ?? null;
    const isTop = parentId === null || !removedByTheirs.has(parentId);
    const movedOutByOurs =
      !isTop &&
      oursIdx.has(id) &&
      oursIdx.get(id)?.parent !== parentId &&
      !removedByTheirs.has(oursIdx.get(id)?.parent ?? "");
    if (!isTop && !movedOutByOurs) continue;
    if (
      oursWantsSubtree(
        id,
        baseIdx,
        oursIdx,
        oursReordered,
        removedByTheirs,
        screenId,
        stateId,
        only,
        oursExtraTouched,
      )
    ) {
      addClash(layerPartId(screenId, id, { state: stateId }));
      const stack = [id];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || !oursIdx.has(cur)) continue;
        resurrected.add(cur);
        for (const c of oursIdx.get(cur)?.children ?? []) {
          if (removedByTheirs.has(c) || !baseIdx.has(c)) stack.push(c);
        }
      }
    }
  }

  // 3. Merge fields for every surviving layer.
  const allIds = new Set([...baseIdx.keys(), ...oursIdx.keys(), ...theirsIdx.keys()]);
  for (const id of allIds) {
    const b = baseIdx.get(id);
    const o = oursIdx.get(id);
    const t = theirsIdx.get(id);

    if (b && o && t) {
      if (isGoneByOurs(id)) continue;
      const wholePart = layerPartId(screenId, id, { state: stateId });
      if (b.node.type !== o.node.type) {
        if (wantsPart(only, wholePart)) {
          if (
            (b.node.type !== t.node.type || !ownFieldsSame(b.node, t.node)) &&
            !ownFieldsSame(o.node, t.node)
          )
            addClash(wholePart);
          nodes.set(id, o.node);
        } else {
          nodes.set(id, t.node);
        }
      } else if (b.node.type !== t.node.type) {
        if (!ownFieldsSame(b.node, o.node) && wantsPart(only, wholePart)) {
          addClash(wholePart);
          nodes.set(id, o.node);
        } else {
          nodes.set(id, t.node);
        }
      } else {
        const fieldClashes: string[] = [];
        nodes.set(
          id,
          mergeNodeFields(b.node, o.node, t.node, screenId, stateId, only, fieldClashes),
        );
        for (const c of fieldClashes) addClash(c);
      }
    } else if (b && !o && t) {
      if (oursRemovedKept.has(id)) nodes.set(id, t.node);
    } else if (b && o && !t) {
      if (resurrected.has(id)) {
        nodes.set(id, o.node);
        fromOursPlace.add(id);
      }
    } else if (!b && o && !t) {
      if (wantsPart(only, layerPartId(screenId, id, { state: stateId }))) {
        nodes.set(id, o.node);
        fromOursPlace.add(id);
      }
    } else if (!b && !o && t) {
      let ancestorRemoved = false;
      let p = t.parent;
      while (p !== null) {
        if (isGoneByOurs(p)) {
          ancestorRemoved = true;
          break;
        }
        p = theirsIdx.get(p)?.parent ?? null;
      }
      if (!ancestorRemoved) nodes.set(id, t.node);
    } else if (!b && o && t) {
      const wholePart = layerPartId(screenId, id, { state: stateId });
      if (ownFieldsSame(o.node, t.node) && o.parent === t.parent) {
        nodes.set(id, o.node);
      } else if (wantsPart(only, wholePart)) {
        addClash(wholePart);
        nodes.set(id, o.node);
        fromOursPlace.add(id);
      } else {
        nodes.set(id, t.node);
      }
    }
  }

  // 4. Resolve parent assignment for every surviving node (same-parent reorder handled in step 7).
  const survivingBase = new Set([...nodes.keys()].filter((id) => baseIdx.has(id)));
  resolvedParent.set(rootId, null);

  for (const id of nodes.keys()) {
    if (id === rootId) continue;
    const b = baseIdx.get(id);
    const o = oursIdx.get(id);
    const t = theirsIdx.get(id);
    const placePart = layerPartId(screenId, id, { state: stateId, field: "place" });

    if (fromOursPlace.has(id) && o) {
      resolvedParent.set(id, o.parent);
      continue;
    }
    if (!b) {
      resolvedParent.set(id, t?.parent ?? o?.parent ?? rootId);
      continue;
    }
    if (!o || !t) {
      resolvedParent.set(id, t?.parent ?? o?.parent ?? b.parent);
      continue;
    }
    const oursParentMoved = o.parent !== b.parent && wantsPart(only, placePart);
    const theirsParentMoved = t.parent !== b.parent;
    const oursOrderMoved =
      o.parent === b.parent && oursReordered.has(id) && wantsPart(only, placePart);
    const theirsOrderMoved = t.parent === b.parent && theirsReordered.has(id);

    if (oursParentMoved && theirsParentMoved) {
      const sameAnchor =
        o.parent === t.parent &&
        anchorBefore(oursIdx, id, survivingBase) === anchorBefore(theirsIdx, id, survivingBase);
      if (!sameAnchor) addClash(placePart);
      resolvedParent.set(id, o.parent);
      fromOursPlace.add(id);
    } else if (oursParentMoved) {
      if (theirsOrderMoved) addClash(placePart);
      resolvedParent.set(id, o.parent);
      fromOursPlace.add(id);
    } else if (theirsParentMoved) {
      if (oursOrderMoved) {
        addClash(placePart);
        resolvedParent.set(id, o.parent);
        fromOursPlace.add(id);
      } else {
        resolvedParent.set(id, t.parent);
      }
    } else {
      resolvedParent.set(id, b.parent);
    }
  }

  // 5. Bring along any new parent from `ours` that a kept moved/added layer lands in.
  const queue = [...nodes.keys()];
  while (queue.length > 0) {
    const id = queue.pop();
    if (!id || id === rootId) continue;
    const parentId = resolvedParent.get(id);
    if (!parentId || nodes.has(parentId)) continue;
    const newParent = oursIdx.get(parentId);
    if (newParent && !baseIdx.has(parentId)) {
      nodes.set(parentId, newParent.node);
      resolvedParent.set(parentId, newParent.parent);
      fromOursPlace.add(parentId);
      queue.push(parentId);
    } else {
      resolvedParent.set(id, rootId);
    }
  }

  // 6. Break any parent cycles (ours moved A into B while theirs moved B into A).
  for (const id of nodes.keys()) {
    if (id === rootId) continue;
    const seen = new Set<string>([id]);
    let cur = resolvedParent.get(id) ?? null;
    while (cur !== null && cur !== rootId) {
      if (seen.has(cur)) {
        const cycleNode = [...seen].find((nid) => !fromOursPlace.has(nid) && baseIdx.has(nid));
        const oursCycleNode = [...seen].find((nid) => fromOursPlace.has(nid));
        if (cycleNode) {
          resolvedParent.set(cycleNode, baseIdx.get(cycleNode)?.parent ?? rootId);
          addClash(
            layerPartId(screenId, oursCycleNode ?? cycleNode, { state: stateId, field: "place" }),
          );
        } else {
          resolvedParent.set(id, rootId);
          addClash(layerPartId(screenId, id, { state: stateId, field: "place" }));
        }
        break;
      }
      seen.add(cur);
      cur = resolvedParent.get(cur) ?? null;
    }
  }

  // 7. Order children per parent: pairwise merge for common siblings, anchor-insert additions/reparents.
  const childrenByParent = new Map<string, string[]>();
  for (const [id, parentId] of resolvedParent) {
    if (parentId === null) continue;
    const list = childrenByParent.get(parentId);
    if (list) list.push(id);
    else childrenByParent.set(parentId, [id]);
  }

  const orderedChildren = (parentId: string): string[] => {
    const memberSet = new Set(childrenByParent.get(parentId) ?? []);
    if (memberSet.size === 0) return [];
    const baseKids = baseIdx.get(parentId)?.children ?? [];
    const theirsKids = theirsIdx.get(parentId)?.children ?? [];
    const oursKids = oursIdx.get(parentId)?.children ?? [];
    const common = new Set(
      [...memberSet].filter(
        (id) =>
          !fromOursPlace.has(id) &&
          baseIdx.get(id)?.parent === parentId &&
          oursIdx.get(id)?.parent === parentId &&
          theirsIdx.get(id)?.parent === parentId,
      ),
    );
    const mergedCommon = mergeCommonOrder(
      baseKids,
      oursKids,
      theirsKids,
      common,
      oursReordered,
      screenId,
      stateId,
      only,
    );
    for (const c of mergedCommon.clashes) addClash(c);
    const list = [...mergedCommon.order];
    const placed = new Set(list);
    const fromTheirs = [...memberSet].filter((id) => !placed.has(id) && !fromOursPlace.has(id));
    insertAnchored(list, fromTheirs, theirsKids);
    const fromOurs = [...memberSet].filter((id) => !placed.has(id) && fromOursPlace.has(id));
    insertAnchored(list, fromOurs, oursKids);
    return list;
  };

  // 8. Rebuild tree bottom-up, reusing unchanged `theirs` node references.
  const build = (id: string): Node => {
    const node = nodes.get(id);
    if (!node) throw new Error(`Missing node ${id}`);
    const childIds = orderedChildren(id);
    const orig = theirsIdx.get(id)?.node;
    if (childIds.length === 0) {
      if (node.children === undefined) return node;
      if (orig === node && orig.children?.length === 0) return orig;
      const { children: _children, ...rest } = node;
      return orig?.children !== undefined ? ({ ...rest, children: [] } as Node) : (rest as Node);
    }
    const kids = childIds.map(build);
    if (
      orig === node &&
      orig.children &&
      orig.children.length === kids.length &&
      orig.children.every((child, idx) => child === kids[idx])
    )
      return orig;
    return { ...node, children: kids };
  };

  return { root: build(rootId), clashParts };
}
