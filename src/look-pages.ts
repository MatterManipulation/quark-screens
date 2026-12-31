// Look's answer in pages. The first names each case's worst layers and what is left over and
// keeps the whole answer within the byte budget (24 cases included); a cursor then lists the
// rest of the facts from just after those, never the ones already shown.
import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import type { CaseDiff } from "./pictures.js";

/** Layers named per case on the first page, worst first, when they fit. */
export const worstNamed = 10;
/** Room kept for what the tool adds beside the cases (against, data, more). */
const toolNotes = 2 * 1024;
/** Problems kept per case, in turn, when naming no layers still doesn't fit. */
const problemsKept = [6, 3, 1, 0];

const caseKey = (item: Case) => `${item.state ?? "default"}/${item.mode}`;
/** How a line names its case: with its screen too, when the look shows several. */
const caseNames = (cases: readonly Case[]) => {
  const several = new Set(cases.map((item) => item.screen)).size > 1;
  return (item: Case) => `${several ? `${item.screen} ` : ""}${caseKey(item)}`;
};

const quiet = new Set(["same", "ignored"]);

/** "62 layers: 57 same, 2 moved, 1 recoloured" */
function countWords(counts: Readonly<Record<string, number>>): string {
  const entries = Object.entries(counts).filter(
    (entry): entry is [string, number] => (entry[1] ?? 0) > 0,
  );
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  if (!total) return "no layers to place";
  const order = [
    "missing",
    "redrawn",
    "rewrapped",
    "resized",
    "recoloured",
    "moved",
    "uncertain",
    "glyphs",
    "same",
    "ignored",
  ];
  const sorted = [...entries].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return `${total} ${total === 1 ? "layer" : "layers"}: ${sorted.map(([status, n]) => `${n} ${status}`).join(", ")}`;
}

export type DiffAnswer = {
  readonly verdict: CaseDiff["verdict"];
  readonly tolerance: number;
  /** % of the drawn content that differs: a rank of where to look, never the verdict. */
  readonly mismatch: number;
  readonly layers: string;
  readonly worst?: readonly string[];
  readonly leftovers?: readonly string[];
  readonly frame?: readonly string[];
  readonly factor?: number;
  readonly specks?: number;
};

/** The facts that say something (not same, not ignored), worst first, as words. */
const offWords = (diff: CaseDiff) =>
  diff.facts.filter((fact) => !quiet.has(fact.status)).map((fact) => fact.words);

/** A case's diff as an agent reads it first: the verdict, counts, the worst layers and what is
 * left over, each list cut to `most` (none: counts alone). */
export function diffAnswer(diff: CaseDiff, most = worstNamed): DiffAnswer {
  const worst = offWords(diff).slice(0, most);
  const leftovers = diff.leftovers.slice(0, most);
  return {
    verdict: diff.verdict,
    tolerance: diff.tolerance,
    mismatch: diff.mismatch,
    layers: countWords(diff.counts),
    ...(worst.length > 0 && { worst }),
    ...(leftovers.length > 0 && { leftovers }),
    ...(diff.frame && { frame: diff.frame }),
    ...(diff.factor !== undefined && { factor: diff.factor }),
    ...(diff.specks !== undefined && { specks: diff.specks }),
  };
}

type Case = {
  readonly screen?: string;
  readonly state?: string;
  readonly mode: string;
  readonly diff?: CaseDiff;
  readonly problems?: readonly string[];
  readonly boxes?: readonly string[];
  readonly size?: string;
} & object;

type Report = { readonly cases?: readonly Case[] };

/** How the first page is cut: layers named per case, problems kept per case (all: undefined). */
type Cut = { readonly most: number; readonly problems?: number };

const cutCases = (cases: readonly Case[], cut: Cut) =>
  cases.map((item) => {
    const problems = item.problems;
    const kept =
      problems && cut.problems !== undefined && problems.length > cut.problems
        ? [
            ...problems.slice(0, cut.problems),
            `${problems.length - cut.problems} more problems: look at this state alone.`,
          ]
        : problems;
    return {
      ...item,
      ...(kept && { problems: kept }),
      ...(item.diff && { diff: diffAnswer(item.diff, cut.most) }),
    };
  });

/** The first cut, from the fullest, whose answer fits the budget (the tool's notes aside). */
function cutFor(report: Report, room = answerBudget - toolNotes): Cut {
  const cases = report.cases ?? [];
  const cuts: Cut[] = [
    ...Array.from({ length: worstNamed + 1 }, (_, index) => ({ most: worstNamed - index })),
    ...problemsKept.map((problems) => ({ most: 0, problems })),
  ];
  return (
    cuts.find((cut) => sizeOf({ ...report, cases: cutCases(cases, cut) }) <= room) ??
    (cuts.at(-1) as Cut)
  );
}

/** Every fact as a line, those the first page shows first (in its order), then the rest: per
 * case its other off layers, its other leftovers, then every layer alike. */
function factLines(report: Report, most: number): { lines: string[]; shown: number } {
  const compared = (report.cases ?? []).filter((item) => item.diff);
  const several = compared.length > 1;
  const name = caseNames(compared);
  const named = (item: Case, words: string) => `${several ? `${name(item)} · ` : ""}${words}`;
  const parts = compared.map((item) => {
    const diff = item.diff as CaseDiff;
    const off = offWords(diff);
    const left = diff.leftovers.map((words) => `leftover · ${words}`);
    return {
      shown: [...off.slice(0, most), ...left.slice(0, most)].map((words) => named(item, words)),
      rest: [
        ...off.slice(most),
        ...left.slice(most),
        ...diff.facts.filter((fact) => quiet.has(fact.status)).map((fact) => fact.words),
      ].map((words) => named(item, words)),
    };
  });
  const shown = parts.flatMap((part) => part.shown);
  return { lines: [...shown, ...parts.flatMap((part) => part.rest)], shown: shown.length };
}

/** The first page: the report cut to fit, with where a cursor picks up and how many facts
 * that say something (off layers, leftovers) it leaves for later pages. */
export function firstPage<R extends Report>(
  report: R,
): { readonly page: R; readonly cursor: number; readonly left: number } {
  // Box lines are paged on their own: they take none of this page's room.
  const lean = {
    ...report,
    cases: (report.cases ?? []).map(({ boxes: _boxes, ...rest }) => rest),
  };
  const cut = cutFor(lean);
  const { shown } = factLines(report, cut.most);
  const saying = (report.cases ?? []).reduce(
    (n, item) => n + (item.diff ? offWords(item.diff).length + item.diff.leftovers.length : 0),
    0,
  );
  return {
    page: { ...report, cases: cutCases(report.cases ?? [], cut) },
    cursor: shown,
    left: saying - shown,
  };
}

export type FactsPage = {
  readonly list: readonly string[];
  readonly more?: string;
  readonly cursor?: number;
};

/** Every layer's fact and every leftover from `cursor` (the first page's cursor: just after
 * what it showed), within the budget. */
export function factsPage(
  report: Report,
  cursor = 0,
  room = answerBudget - pageNote,
): FactsPage | undefined {
  if (!(report.cases ?? []).some((item) => item.diff)) return;
  const { lines } = factLines(report, cutFor(report).most);
  if (cursor >= lines.length)
    return {
      list: [],
      more: `No facts from ${cursor}: there are ${lines.length}, from cursor 0.`,
    };
  const { taken, next } = fitting(lines, cursor, room, sizeOf);
  return {
    list: taken,
    ...(next !== undefined && {
      more: `More facts follow; look again with the same arguments and cursor ${next}.`,
      cursor: next,
    }),
  };
}

/** A layer's drawn box in words: `title 16,80 120×20` (x,y from the screen's top left, px). */
export const boxWords = (box: {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}) => `${box.id} ${box.x},${box.y} ${box.w}×${box.h}`;

/** Every case's drawn boxes from `cursor`, within `room`; each named by its case and size
 * when several (a look at every width draws one state and mode more than once). */
export function boxesPage(report: Report, cursor = 0, room = answerBudget - pageNote): FactsPage {
  const cases = (report.cases ?? []).filter((item) => item.boxes);
  const several = cases.length > 1;
  const name = caseNames(cases);
  const lines = cases.flatMap((item) =>
    (item.boxes ?? []).map((words) =>
      several ? `${name(item)} ${item.size ?? ""} · ${words}` : words,
    ),
  );
  const { taken, next } = fitting(lines, cursor, room, sizeOf);
  return {
    list: taken,
    ...(next !== undefined && {
      more: `More boxes follow; look again with the same arguments and cursor ${next}.`,
      cursor: next,
    }),
  };
}
