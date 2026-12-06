// The design files in the sidebar stay where they are under the pointer: most recently
// changed first, never re-sorted while the pointer is over the list or a menu is open (a
// file changed elsewhere gets a quiet mark meanwhile, and moves once the pointer leaves).
// The open file keeps its place while it is open, so editing it never moves it; the list
// sorts again when another file opens.
import type { FileSummary } from "../../src/service.js";

const byRecent = (a: FileSummary, b: FileSummary) =>
  b.updated - a.updated || a.id.localeCompare(b.id);

/**
 * The order to draw: most recent first, or, while held, the last order with new files at the
 * end. `open` (the file open since `last` was drawn) stays at its place in `last`.
 */
export function fileOrder(
  files: readonly FileSummary[],
  last: readonly string[] | undefined,
  held: boolean,
  open?: string,
): readonly string[] {
  const sorted = [...files].sort(byRecent).map((file) => file.id);
  if (!held && open !== undefined && last?.includes(open) && sorted.includes(open)) {
    const others = sorted.filter((id) => id !== open);
    const at = Math.min(last.indexOf(open), others.length);
    return [...others.slice(0, at), open, ...others.slice(at)];
  }
  if (!held || !last) return sorted;
  const here = new Set(sorted);
  const kept = last.filter((id) => here.has(id));
  const was = new Set(kept);
  return [...kept, ...sorted.filter((id) => !was.has(id))];
}

/**
 * Files changed since this window saw them. `seen` holds each file's last seen change
 * time; the open file (and one just left, whose last save may still land) is always seen,
 * and a file met for the first time is seen as it is.
 */
export function changedSince(
  files: readonly FileSummary[],
  seen: ReadonlyMap<string, number>,
  open: ReadonlySet<string>,
): { readonly changed: ReadonlySet<string>; readonly seen: ReadonlyMap<string, number> } {
  const next = new Map(seen);
  const changed = new Set<string>();
  for (const file of files) {
    const last = next.get(file.id);
    if (last === undefined || open.has(file.id)) next.set(file.id, file.updated);
    else if (file.updated > last) changed.add(file.id);
  }
  return { changed, seen: next };
}
