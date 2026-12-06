// Words in more than one style inside one text layer. A layer's `runs` are stretches of its
// words, each a bare string (the layer's own style) or an object with its own weight, font,
// size, colour, italic and chip; joined, their words are the layer's `text`. Everything that
// draws runs reads them through runsOf, so runs that no longer join to the text (an
// instance's text prop, a remembered value) draw as plain words instead.
import type { Node, Run, RunValue } from "./types.js";

export const runStyleKeys = ["weight", "family", "size", "fill", "italic", "chip"] as const;
export type RunStyleKey = (typeof runStyleKeys)[number];
export type RunStyle = Omit<Run, "text">;
/** A change to some runs' style: a value sets a key, null takes it away. */
export type RunPatch = { readonly [K in RunStyleKey]?: Run[K] | null };

/** A run as an object, whichever way it is written. */
export function runOf(value: RunValue): Run {
  return typeof value === "string" ? { text: value } : value;
}

export function joinRuns(runs: readonly RunValue[]): string {
  return runs.map((run) => runOf(run).text).join("");
}

const isRunValue = (value: unknown): value is RunValue =>
  typeof value === "string" ||
  (typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { text?: unknown }).text === "string");

/** The layer's runs when they hold together with its words; otherwise none, and it draws plain. */
export function runsOf(node: Node): readonly Run[] | undefined {
  const value = node.runs;
  if (node.type !== "text" || !Array.isArray(value) || !value.length) return undefined;
  if (!value.every(isRunValue)) return undefined;
  const runs = (value as readonly RunValue[]).map(runOf);
  return joinRuns(runs) === node.text ? runs : undefined;
}

export const styleOf = ({ text: _text, ...style }: Run): RunStyle => style;
const plain = (run: Run) => Object.keys(styleOf(run)).length === 0;
/** A run with a style of its own (a plain one is words in the layer's style). */
export const styled = (run: Run): boolean => !plain(run);
const sameStyle = (a: Run, b: Run) =>
  JSON.stringify(styleOf(a), Object.keys(styleOf(a)).sort()) ===
  JSON.stringify(styleOf(b), Object.keys(styleOf(b)).sort());

/**
 * Runs as they are kept: neighbours in the same style joined, empty ones dropped, plain ones
 * as bare strings. None at all when every word is in the layer's own style.
 */
export function compactRuns(runs: readonly RunValue[]): readonly RunValue[] | undefined {
  const out: Run[] = [];
  for (const run of runs.map(runOf)) {
    if (!run.text) continue;
    const last = out.at(-1);
    if (last && sameStyle(last, run)) out[out.length - 1] = { ...last, text: last.text + run.text };
    else out.push(run);
  }
  if (out.every(plain)) return undefined;
  return out.map((run) => (plain(run) ? run.text : run));
}

/** Where each run starts and ends in the joined words. */
function spans(runs: readonly Run[]): { start: number; end: number }[] {
  let at = 0;
  return runs.map((run) => {
    const start = at;
    at += run.text.length;
    return { start, end: at };
  });
}

const high = (text: string, at: number) => {
  const code = text.charCodeAt(at);
  return code >= 0xd800 && code <= 0xdbff;
};

/** The stretch of `before` an edit replaced, and what it put there. */
function changeOf(before: string, after: string) {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head++;
  // Never split a character written as two code units.
  if (head > 0 && high(before, head - 1)) head--;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail])
    tail++;
  if (tail > 0 && high(before, before.length - tail - 1)) tail--;
  return {
    from: head,
    to: before.length - tail,
    insert: after.slice(head, after.length - tail),
  };
}

export type Retexted = {
  readonly runs?: readonly RunValue[];
  /** What the edit merged, in words, when it couldn't keep within one run. */
  readonly merged?: string;
};

const quoted = (text: string) => {
  const chars = [...text];
  return `“${chars.length > 18 ? `${chars.slice(0, 17).join("")}…` : text}”`;
};

/**
 * The runs after the layer's words change from `before` to `after`. An edit inside one run
 * (or typed at a run's end) stays in that run; one that replaces words across runs takes the
 * style of the run it starts in, and says so.
 */
export function retext(value: readonly RunValue[], before: string, after: string): Retexted {
  const runs = value.map(runOf);
  if (joinRuns(runs) !== before)
    return { merged: "The styled words no longer matched the text, so the text is plain again." };
  if (before === after) return { runs: compactRuns(runs) };
  const { from, to, insert } = changeOf(before, after);
  const at = spans(runs);
  const next = runs.map((run) => ({ ...run }));
  if (from === to) {
    // Typed between runs: it continues the run before, as typing does in any editor.
    const index = Math.max(
      0,
      at.findIndex(({ start, end }) => from > start && from <= end),
    );
    const own = next[index] as Run;
    const offset = from - (at[index]?.start ?? 0);
    next[index] = { ...own, text: own.text.slice(0, offset) + insert + own.text.slice(offset) };
    return { runs: compactRuns(next) };
  }
  const runAt = (index: number) => at.findIndex(({ start, end }) => index >= start && index < end);
  if (runAt(from) === runAt(to - 1))
    return { runs: compactRuns(replaced(runs, at, from, to, insert)) };
  // Across runs, a change takes whole words, so no word ends up in two styles.
  const wide = wholeWords(before, from, to);
  const fill = after.slice(wide.from, after.length - (before.length - wide.to));
  const first = runAt(wide.from);
  const last = runAt(wide.to - 1);
  const head = runs[first] as Run;
  const kept = replaced(runs, at, wide.from, wide.to, fill);
  const crossed = last !== first && fill !== "";
  return {
    runs: compactRuns(kept),
    ...(crossed && {
      merged: `New words take the style of ${quoted(head.text.trim() || head.text)}.`,
    }),
  };
}

const wordChar = /[\p{L}\p{N}_]/u;

/** A stretch widened to the starts and ends of the words it cuts into. */
function wholeWords(text: string, from: number, to: number) {
  let start = from;
  let end = to;
  while (start > 0 && wordChar.test(text[start - 1] ?? "") && wordChar.test(text[start] ?? ""))
    start--;
  while (end < text.length && wordChar.test(text[end] ?? "") && wordChar.test(text[end - 1] ?? ""))
    end++;
  return { from: start, to: end };
}

/** Runs with the words from `from` to `to` replaced by `insert`, in the run they start in. */
function replaced(
  runs: readonly Run[],
  at: readonly { start: number; end: number }[],
  from: number,
  to: number,
  insert: string,
): Run[] {
  const first = at.findIndex(({ start, end }) => from >= start && from < end);
  const last = at.findIndex(({ start, end }) => to - 1 >= start && to - 1 < end);
  const head = runs[first] as Run;
  const tail = runs[last] as Run;
  // The run the edit starts in keeps its words before it and takes what was typed; the run
  // it ends in keeps its words after it; runs wholly inside it were deleted with their words.
  const left = { ...head, text: head.text.slice(0, from - (at[first]?.start ?? 0)) + insert };
  const right = { ...tail, text: tail.text.slice(to - (at[last]?.start ?? 0)) };
  return [...runs.slice(0, first), left, right, ...runs.slice(last + 1)];
}

/** The runs with one stretch of the words (from, to) restyled by `patch`. */
export function styleRange(
  value: readonly RunValue[] | undefined,
  text: string,
  from: number,
  to: number,
  patch: RunPatch,
): readonly RunValue[] | undefined {
  const runs = value?.length && joinRuns(value) === text ? value.map(runOf) : [{ text }];
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    const start = at;
    at += run.text.length;
    const cuts = [
      start,
      Math.min(Math.max(from, start), at),
      Math.min(Math.max(to, start), at),
      at,
    ];
    for (let i = 0; i < 3; i++) {
      const piece = run.text.slice((cuts[i] ?? 0) - start, (cuts[i + 1] ?? 0) - start);
      if (!piece) continue;
      out.push(i === 1 ? patched({ ...run, text: piece }, patch) : { ...run, text: piece });
    }
  }
  return compactRuns(out);
}

function patched(run: Run, patch: RunPatch): Run {
  const next: Record<string, unknown> = { ...run };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as Run;
}

/** The runs inside a stretch of the words. */
export function runsWithin(
  value: readonly RunValue[] | undefined,
  text: string,
  from: number,
  to: number,
): readonly Run[] {
  const runs = value?.length && joinRuns(value) === text ? value.map(runOf) : [{ text }];
  const at = spans(runs);
  return runs.filter((_, i) => (at[i]?.start ?? 0) < to && (at[i]?.end ?? 0) > from);
}

/** Every run with one style key taken away (the layer's own value then shows through). */
export function withoutKey(
  value: readonly RunValue[],
  key: RunStyleKey,
): readonly RunValue[] | undefined {
  return compactRuns(value.map((item) => patched(runOf(item), { [key]: null })));
}

/** Runs written by agents: a `color` is the words' `fill`, the name the layer itself uses, and
 * a run with nothing but words is kept as its words, so `read` shows one short line per run. */
export function normalizeRuns(value: readonly unknown[]): readonly unknown[] {
  let changed = false;
  const out = value.map((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return item;
    const { color, ...rest } = item as Record<string, unknown>;
    const run = color !== undefined && rest.fill === undefined ? { ...rest, fill: color } : item;
    const keys = Object.keys(run);
    const bare = keys.length === 1 && keys[0] === "text" && typeof rest.text === "string";
    if (run === item && !bare) return item;
    changed = true;
    return bare ? rest.text : run;
  });
  return changed ? out : value;
}

/**
 * A layer's fields after a set: when its words changed and its runs weren't given, the runs
 * follow the words (retext). Returns what the edit merged, if anything, to say.
 */
export function keepRuns(
  before: Node,
  after: Readonly<Record<string, unknown>>,
  given: Readonly<Record<string, unknown>>,
): { readonly fields: Readonly<Record<string, unknown>>; readonly merged?: string } {
  const old = before.runs;
  if (Object.hasOwn(given, "runs") || !Object.hasOwn(given, "text") || !Array.isArray(old))
    return { fields: after };
  const { runs: _runs, ...rest } = after;
  if (typeof after.text !== "string" || typeof before.text !== "string") return { fields: rest };
  const { runs, merged } = retext(old as readonly RunValue[], before.text, after.text);
  return { fields: runs ? { ...rest, runs } : rest, ...(merged && { merged }) };
}
