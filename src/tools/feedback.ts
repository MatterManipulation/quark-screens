import { Call, callLine, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { mergeDocs } from "../model/merge.js";
import { clashSummaryLines } from "../model/merge-parts.js";
import type { Feedback } from "../service.js";
import type { Core } from "./core.js";
import { authorOf, type InputOf, json } from "./shared.js";

type FeedbackIn<K extends keyof Handlers<typeof Feedback>> = InputOf<Handlers<typeof Feedback>, K>;

/** The agent's feedback tool: the person's notes on a design, answered and resolved. */
export function feedbackTools(core: Core) {
  const { proposals, resolve, ownProposal, notes } = core;
  return {
    feedback: Effect.fn(function* ({ file, ...input }: FeedbackIn<"feedback">) {
      const entry = yield* resolve(file);
      const author = authorOf((yield* Call).agent);
      const list = proposals.get(entry.row.id) ?? [];
      const clashes = new Map<string, readonly string[]>();
      for (const item of list) {
        const first = item.options[0]?.doc;
        if (!first) continue;
        const merged = mergeDocs(item.baseDoc, first, entry.doc);
        if (merged.clashParts.length > 0)
          clashes.set(item.id, clashSummaryLines(merged.clashParts, entry.doc, first));
      }
      return json(
        yield* notes.feedback(entry.row.id, input, {
          name: author?.name ?? "Matter’s agent",
          proposal: ownProposal(entry, author)?.id,
          waiting: new Set(list.map((item) => item.id)),
          clashes,
        }),
      );
    }),
  };
}

export const feedbackDescribe =
  ({ library }: Core) =>
  ({ file, reply, resolve: done, reopen }: FeedbackIn<"feedback">) => {
    const entry =
      library.get(file) ?? [...library.values()].find((item) => item.row.title === file);
    const n = reply?.note ?? (done === undefined ? reopen : [done].flat().join(", "));
    if (!entry || n === undefined) return Effect.succeed(undefined);
    const act = reply ? "Reply to" : done !== undefined ? "Resolve" : "Reopen";
    const notes = Array.isArray(done) && !reply && done.length > 1 ? "notes" : "note";
    return Effect.succeed(callLine`${act} ${notes} ${String(n)} on ${entry.row.title}`);
  };
