// The Versions list as the panel and the keys walk it: the file as it is now on top when no
// saved Version is it, then each saved Version, newest first. Plain values, tested alone.
import type { VersionFacts } from "../../../src/model/versions.js";

export type VersionRow =
  | { readonly kind: "now"; readonly rev: number }
  | { readonly kind: "saved"; readonly rev: number; readonly version: VersionFacts };

/** The rows in order. `now` is the file's revision; a saved Version at it is the Now row. */
export function versionRows(now: number, saved: readonly VersionFacts[]): readonly VersionRow[] {
  const rows = saved.map((version) => ({ kind: "saved" as const, rev: version.rev, version }));
  return saved[0]?.rev === now ? rows : [{ kind: "now", rev: now }, ...rows];
}

/** The row one step from `at` (-1 newer, 1 older), held at either end. Nothing picked is now. */
export function stepVersion(rows: readonly VersionRow[], at: number, by: -1 | 1): number {
  if (rows.length === 0) return at;
  const here = rows.findIndex((row) => row.rev === at);
  const next = here < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, here + by));
  return rows[next]?.rev ?? at;
}
