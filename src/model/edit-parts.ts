// Small pure helpers of edit ops, kept apart so edit.ts stays readable.
import type { Node, Page } from "./types.js";
import { boardWidth } from "./widths.js";

/** A new screen's empty top frame. */
export const blankRoot = (fill?: string): Node => ({
  id: "root",
  type: "frame",
  dir: "column",
  pad: 24,
  gap: 16,
  ...(fill && { fill }),
  children: [],
});

/** Right of the page's last screen and its other widths. */
export function nextPosition(page: Page): { x: number; y: number } {
  const right = page.screens.reduce(
    (max, screen) => Math.max(max, screen.x + boardWidth(screen)),
    -120,
  );
  return { x: right + 120, y: 0 };
}

/** Reference pictures after a change: a null value removes its key. */
export function mergeRefs<T>(
  current: Readonly<Record<string, T>> | undefined,
  change: Readonly<Record<string, T | null>>,
): Record<string, T> {
  const merged: Record<string, T | null> = { ...current, ...change };
  return Object.fromEntries(
    Object.entries(merged).filter((entry): entry is [string, T] => entry[1] !== null),
  );
}

/** What is declared about each pinned picture after a change: a pin replaced or removed
 * drops what was declared about the old picture, unless the same change declares anew. The
 * screen's own `ref` is Default's. */
export function notesAfterPins<T>(
  pins: { readonly ref?: string; readonly refs?: Readonly<Record<string, string>> },
  notes: Readonly<Record<string, T>> | undefined,
  change: {
    readonly ref?: string | null;
    readonly refs?: Readonly<Record<string, string | null>>;
    readonly refNotes?: Readonly<Record<string, T | null>>;
  },
): { readonly notes: Record<string, T>; readonly dropped: readonly string[] } {
  // Only a picture there before and another (or none) now: a first pin replaces nothing, and
  // the screen's own ref doesn't show while refs.default pins Default.
  const repinned = new Set([
    ...Object.entries(change.refs ?? {})
      .filter(([key, asset]) => pins.refs?.[key] !== undefined && pins.refs[key] !== asset)
      .map(([key]) => key),
    ...(change.ref !== undefined &&
    pins.ref !== undefined &&
    change.ref !== pins.ref &&
    pins.refs?.default === undefined
      ? ["default"]
      : []),
  ]);
  const dropped = [...repinned].filter(
    (key) => notes?.[key] !== undefined && change.refNotes?.[key] === undefined,
  );
  const kept = Object.fromEntries(
    Object.entries(notes ?? {}).filter(([key]) => !dropped.includes(key)),
  );
  return { notes: change.refNotes ? mergeRefs(kept, change.refNotes) : kept, dropped };
}

export function insertAt<T>(items: readonly T[], item: T, at: number | undefined): T[] {
  const index = at === undefined ? items.length : Math.max(0, Math.min(items.length, at));
  return [...items.slice(0, index), item, ...items.slice(index)];
}

/** Marks a screen (and state) an op changed, for the edit's answer and the card. */
export const touchIn =
  (touched: Map<string, Set<string>>) =>
  (screen: string, state = "default"): void => {
    const set = touched.get(screen) ?? new Set<string>();
    set.add(state);
    touched.set(screen, set);
  };

/** A screen's top frame is "root" unless the writer named it. */
export function rootWithId(root: unknown): unknown {
  return root !== null && typeof root === "object" && !Array.isArray(root) && !("id" in root)
    ? { id: "root", ...root }
    : root;
}

type Problem = { readonly at: string; readonly message: string };
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A link as an agent wrote it: `link from home:busy/save → done:sent` (→ back, → finish). */
function linkWords(link: unknown): string {
  if (!record(link) || !record(link.from)) return "a link";
  const { screen, state, layer } = link.from;
  const from = [`${String(screen)}${state ? `:${String(state)}` : ""}`, layer]
    .filter((part) => typeof part === "string")
    .join("/");
  const to = link.to;
  const target =
    to === null
      ? "finish"
      : record(to)
        ? `${String(to.screen)}${to.state ? `:${String(to.state)}` : ""}`
        : String(to);
  return `link from ${from} → ${target}`;
}

/**
 * Problems at `links/<index>` named by the link itself, and the step of the last link op
 * that wrote the first of them (undefined when no op in the batch did).
 */
export function namedLinks(
  problems: readonly Problem[],
  links: readonly unknown[] | undefined,
  ops: readonly unknown[],
): { readonly problems: readonly Problem[]; readonly step?: number } {
  const linkOf = (at: string) => {
    const index = /^links\/(\d+)$/.exec(at)?.[1];
    return index === undefined ? undefined : links?.[Number(index)];
  };
  const first = problems[0] && linkOf(problems[0].at);
  let step: number | undefined;
  if (first !== undefined) {
    const wanted = JSON.stringify(first);
    for (let index = ops.length - 1; index >= 0 && step === undefined; index--) {
      const op = ops[index];
      if (!record(op) || op.op !== "link") continue;
      const { op: _op, ...link } = op;
      if (JSON.stringify(link) === wanted) step = index + 1;
    }
  }
  return {
    problems: problems.map((problem) => {
      const link = linkOf(problem.at);
      return link === undefined ? problem : { ...problem, at: linkWords(link) };
    }),
    ...(step !== undefined && { step }),
  };
}
