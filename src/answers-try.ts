// `try`'s answer: what blocks (nothing: edit refuses invalid structure), then the routes,
// the findings by kind and the person's checks as counts, a few findings of each kind, then
// one item per check, failed first, paged by cursor inside the byte budget. With a kind, every
// finding of that kind instead, paged the same way.
import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { failingJourneys } from "./journeys.js";
import { type CheckResult, runChecks } from "./model/checks-run.js";
import { type Finding, type FindingKind, findingKinds, findings } from "./model/findings.js";
import { type Step, walkRoutes } from "./model/routes.js";
import type { DesignFile } from "./model/types.js";

/** Items a page shows at most, so the first answer stays short. */
const pageItems = 30;
/** Findings of each kind the first answer shows; kind lists the rest. */
const examplesPerKind = 3;
const fromLook =
  "Cut-off text and laid-out sizes (touch targets that hug) need the drawn screen: look measures them; look data long shows long rows.";

type Item =
  | {
      readonly check: string;
      readonly says: string;
      readonly result: string;
      readonly why?: readonly string[];
    }
  | { readonly at: string; readonly says: string; readonly in: string };

const checkItem = (result: CheckResult): Item => ({
  check: result.id,
  says: result.says,
  result: result.result,
  ...(result.why && { why: result.why }),
});

const findingItem = (finding: Finding): Item => ({
  at: `${finding.screen}/${finding.layer}`,
  says: finding.says,
  in:
    finding.in.length > 4
      ? `${finding.in.slice(0, 4).join(", ")} and ${finding.in.length - 4} more`
      : finding.in.join(", "),
});

function counted(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** Items from `cursor` that fit the room, and the line that says how to go on. */
function paged(items: readonly Item[], cursor: number, room: number, again = "try again with") {
  const { taken, next } = fitting(items.slice(0, cursor + pageItems), cursor, room, sizeOf);
  const after = next ?? (cursor + pageItems < items.length ? cursor + pageItems : undefined);
  return {
    ...(taken.length > 0 && { items: taken }),
    ...(after !== undefined && {
      more: `${items.length - after} more items; ${again} cursor ${after}.`,
      cursor: after,
    }),
  };
}

/** What the first answer leads with: routes, counts and a few findings of each kind. */
function headOf(doc: DesignFile, from: Step | undefined, checks: ReturnType<typeof runChecks>) {
  const found = findings(doc);
  const report = walkRoutes(doc, from);
  const journeys = failingJourneys(doc);
  const ofKind = (one: FindingKind) => found.filter((item) => item.kind === one);
  const kinds = findingKinds.filter((one) => ofKind(one).length > 0);
  return {
    blocking: "none: edit refuses invalid structure",
    routes: {
      reached: `${report.reached} of ${report.steps} steps`,
      ...(report.deadEnds.length && {
        noWayOn: report.deadEnds,
        fix: "Give each a press, after or event link, or mark it ends.",
      }),
      ...(report.unreachable.length && { unreachable: report.unreachable.slice(0, 40) }),
      ...(report.brokenLinks.length && { broken: report.brokenLinks }),
    },
    findings: found.length ? counted(found.map((item) => item.kind)) : "none",
    ...(checks.length > 0 && { checks: counted(checks.map((item) => item.result)) }),
    ...(journeys && { journeys }),
    fromLook,
    ...(kinds.length > 0 && {
      examples: Object.fromEntries(
        kinds.map((one) => [one, ofKind(one).slice(0, examplesPerKind).map(findingItem)]),
      ) as Partial<Record<FindingKind, readonly Item[]>>,
    }),
    ...(kinds.some((one) => ofKind(one).length > examplesPerKind) && {
      byKind: `Every finding of one kind: try with kind (${kinds.join(", ")}).`,
    }),
  };
}

type TryAnswer = Partial<ReturnType<typeof headOf>> & ReturnType<typeof paged>;

export function tryAnswer(
  doc: DesignFile,
  from: Step | undefined,
  cursor = 0,
  kind?: FindingKind,
): TryAnswer {
  if (kind !== undefined) {
    const items = findings(doc)
      .filter((item) => item.kind === kind)
      .map(findingItem);
    return {
      ...(cursor === 0 && { findings: { [kind]: items.length } }),
      ...paged(items, cursor, answerBudget - pageNote, `try again with kind "${kind}" and`),
    };
  }
  const order = (result: CheckResult) => ["failed", "unknown", "passed"].indexOf(result.result);
  const checks = runChecks(doc);
  const items = [...checks].sort((a, b) => order(a) - order(b)).map(checkItem);
  // Later pages carry only their items.
  if (cursor > 0) return paged(items, cursor, answerBudget - pageNote);
  const head = headOf(doc, from, checks);
  return { ...head, ...paged(items, cursor, answerBudget - sizeOf(head) - pageNote) };
}
