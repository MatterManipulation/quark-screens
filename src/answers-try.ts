// `try`'s answer: what blocks (nothing: edit refuses invalid structure), then the routes,
// the findings by kind and the person's checks as counts, then one item per finding or
// check, failed checks first, paged by cursor inside the byte budget.
import { answerBudget, fitting, pageNote, sizeOf } from "./answer-budget.js";
import { failingJourneys } from "./journeys.js";
import { type CheckResult, runChecks } from "./model/checks-run.js";
import { type Finding, findingKinds, findings } from "./model/findings.js";
import { type Step, walkRoutes } from "./model/routes.js";
import type { DesignFile } from "./model/types.js";

/** Items a page shows at most, so the first answer stays short. */
const pageItems = 30;
const fromLook =
  "Cut-off text and laid-out sizes (touch targets that hug) need the drawn screen: look measures them; look data long shows long rows.";

type Item =
  | {
      readonly check: string;
      readonly says: string;
      readonly result: string;
      readonly why?: readonly string[];
    }
  | { readonly kind: string; readonly at: string; readonly says: string; readonly in: string };

const checkItem = (result: CheckResult): Item => ({
  check: result.id,
  says: result.says,
  result: result.result,
  ...(result.why && { why: result.why }),
});

const findingItem = (finding: Finding): Item => ({
  kind: finding.kind,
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

export function tryAnswer(doc: DesignFile, from: Step | undefined, cursor = 0) {
  const report = walkRoutes(doc, from);
  const found = findings(doc);
  const checks = runChecks(doc);
  const journeys = failingJourneys(doc);
  const order = (result: CheckResult) => ["failed", "unknown", "passed"].indexOf(result.result);
  const items: Item[] = [
    ...[...checks].sort((a, b) => order(a) - order(b)).map(checkItem),
    ...findingKinds.flatMap((kind) => found.filter((item) => item.kind === kind).map(findingItem)),
  ];
  const head = {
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
  };
  const room = answerBudget - sizeOf(head) - pageNote;
  const { taken, next } = fitting(items.slice(0, cursor + pageItems), cursor, room, sizeOf);
  const after = next ?? (cursor + pageItems < items.length ? cursor + pageItems : undefined);
  return {
    // Later pages carry only their items.
    ...(cursor === 0 && head),
    ...(taken.length > 0 && { items: taken }),
    ...(after !== undefined && {
      more: `${items.length - after} more items; try again with cursor ${after}.`,
      cursor: after,
    }),
  };
}
