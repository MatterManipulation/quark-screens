import type { CallAgent } from "@matter/sdk";
import { Agents, type Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { answerPlan, type Card, cardsOf, type Verdict } from "../model/cards.js";
import { isIcon } from "../model/icons.js";
import { mergeDocs } from "../model/merge.js";
import { planKeep, proposalParts, takeParts } from "../model/partial.js";
import { checkFile } from "../model/validate.js";
import { keptOption, optionNames, single, withPick } from "../proposals.js";
import {
  EditRejected,
  FileChanged,
  FileGone,
  type Library,
  OptionGone,
  ProposalChanged,
  ProposalClashes,
  ProposalGone,
} from "../service.js";
import type { Core } from "./core.js";
import { type InputOf, store } from "./shared.js";

type LibraryIn<K extends keyof Handlers<typeof Library>> = InputOf<Handlers<typeof Library>, K>;

/** The person's answer to a proposal: keep it (whole, an option, or part by part), answer
 * its cards, or discard it. */
export function libraryKeep(core: Core) {
  const { db, lane, library, proposals, announce, putProposal, commit, notes, lastAct } = core;
  const settle = settleAnswers(core);
  return {
    // The agent is told once the answers are in the file, outside the store's lane: telling
    // never holds up a save, and never undoes the answer.
    answer: Effect.fn(function* (input: LibraryIn<"answer">) {
      const answered = yield* settle(input);
      const { rev, waiting } = answered;
      return { rev, ...(waiting !== undefined && { waiting }), ...(yield* tell(answered)) };
    }),
    keep: Effect.fn(function* (input: LibraryIn<"keep">) {
      const { file, proposal, base, proposalRev, replace, option, parts, mine } = input;
      const entry = library.get(file);
      if (!entry) return yield* new FileGone();
      const found = proposals.get(file)?.find((item) => item.id === proposal);
      if (!found) return yield* new ProposalGone();
      if (entry.row.rev !== base) return yield* new FileChanged({ rev: entry.row.rev });
      if (found.rev !== proposalRev) return yield* new ProposalChanged({ rev: found.rev });
      const kept = keptOption(found, option);
      if (!kept)
        return yield* new OptionGone({ option: option ?? "", options: optionNames(found) });
      // Part by part only for one change; a named option is kept whole, though the
      // person may still keep their own version of what clashes.
      const partial = parts !== undefined || mine !== undefined;
      if (parts !== undefined && found.options.length > 1)
        return yield* new EditRejected({
          step: 1,
          problems: "Keep a whole option; parts are for a single change.",
        });
      const plan = partial ? planKeep(found.baseDoc, kept.doc, parts, mine) : undefined;
      const only = plan && ((part: string) => plan.keep.has(part));
      const merged = mergeDocs(found.baseDoc, kept.doc, entry.doc, only);
      if (merged.clashes.length > 0 && !replace)
        return yield* new ProposalClashes({
          names: [...merged.clashes],
          parts: [...merged.clashParts],
        });
      let rev = entry.row.rev;
      // A Keep that settles every part as the person's takes nothing of the proposal.
      const took = !plan || plan.keep.size > 0;
      if (took) {
        const checked = checkFile(withPick(merged.doc, kept, Date.now()), { icon: isIcon });
        if (!checked.ok)
          return yield* new EditRejected({
            step: 1,
            problems: checked.problems.map((p) => `${p.at}: ${p.message}`).join(" "),
          });
        // Undo in the window names the Keep and reopens the notes it resolved.
        lastAct.set(file, { rev: rev + 1, kind: "keep", by: found.by.name, proposal });
        rev = yield* commit(entry, checked.value, {
          touched: true,
          version: {
            by: found.by,
            note: kept.name ? `${kept.name}: ${found.note}` : found.note,
            kind: "keep",
          },
        }).pipe(Effect.tapError(() => Effect.sync(() => lastAct.delete(file))));
      }
      // What wasn't kept or settled stays waiting, on the new base, still reviewable.
      if (plan?.restBase) {
        yield* putProposal(file, {
          ...found,
          base: rev,
          baseDoc: plan.restBase,
          rev: found.rev + 1,
          at: Date.now(),
        });
        return { rev };
      }
      yield* store(() => db.dropProposal(file, proposal));
      proposals.set(
        file,
        (proposals.get(file) ?? []).filter((item) => item.id !== proposal),
      );
      yield* announce(file);
      // A note the agent named this proposal the fix for is resolved only by taking some of it.
      if (took) yield* notes.kept(file, proposal);
      return { rev };
    }, lane.withPermit),
    discard: Effect.fn(function* ({ file, proposal }: LibraryIn<"discard">) {
      if (!library.has(file)) return yield* new FileGone();
      if (!proposals.get(file)?.some((item) => item.id === proposal))
        return yield* new ProposalGone();
      yield* store(() => db.dropProposal(file, proposal));
      proposals.set(
        file,
        (proposals.get(file) ?? []).filter((item) => item.id !== proposal),
      );
      yield* announce(file);
    }, lane.withPermit),
  };
}

/** What the agent is told of, once the answers are in. */
type Answered = {
  readonly rev: number;
  readonly waiting?: number;
  readonly agent: CallAgent | undefined;
  readonly note: string;
  readonly file: string;
  readonly said: readonly {
    readonly title: string;
    readonly verdict: Verdict;
    readonly words?: string;
  }[];
};

/**
 * Answers to a single change's cards, in one act: kept cards' parts go into the file as one
 * Keep, dropped cards' parts leave the change, and what almost and unanswered cards need stays
 * waiting on the new base. Nothing of a verdict is stored.
 */
function settleAnswers(core: Core) {
  const { db, lane, library, proposals, announce, putProposal, commit, notes, lastAct } = core;
  return Effect.fn(function* (input: LibraryIn<"answer">) {
    const { file, proposal, base, proposalRev, answers, replace } = input;
    const entry = library.get(file);
    if (!entry) return yield* new FileGone();
    const found = proposals.get(file)?.find((item) => item.id === proposal);
    if (!found) return yield* new ProposalGone();
    if (entry.row.rev !== base) return yield* new FileChanged({ rev: entry.row.rev });
    if (found.rev !== proposalRev) return yield* new ProposalChanged({ rev: found.rev });
    const option = found.options[0];
    const refuse = (problems: string) => new EditRejected({ step: 1, problems });
    if (!option || !single(found))
      return yield* refuse("Answer cards only on a single change; keep a named option whole.");
    const parts = proposalParts(found.baseDoc, option.doc);
    const cards = cardsOf(found.baseDoc, option.doc, found.story ?? [], found.note, parts);
    const byId = new Map(cards.map((card) => [card.id, card]));
    const stray = answers.find((item) => !byId.has(item.card));
    if (stray) return yield* refuse(`${stray.card} isn't a card of this change.`);
    const silent = answers.find((item) => item.verdict === "almost" && !item.words?.trim());
    if (silent)
      return yield* refuse(
        `"${byId.get(silent.card)?.title}": Almost needs a comment saying what to change.`,
      );
    const verdicts = new Map(answers.map((item) => [item.card, item.verdict]));
    const plan = answerPlan(parts, cards, verdicts);
    const [blocked] = plan.blocked;
    if (blocked)
      return yield* refuse(
        `"${blocked.card.title}" can't be kept without "${blocked.needs.title}": keep both, or neither.`,
      );
    const [stranded] = plan.stranded;
    if (stranded)
      return yield* refuse(
        `"${stranded.needs.title}" can't be dropped while "${stranded.card.title}" waits on it: drop both, or neither.`,
      );
    const named = (wanted: (verdict: Verdict | undefined) => boolean) =>
      cards
        .filter((card) => wanted(verdicts.get(card.id)))
        .map((card) => `"${card.title}"`)
        .join(", ");
    const held = (verdict: Verdict | undefined) => verdict !== "keep" && verdict !== "drop";
    const dropped = named((verdict) => verdict === "drop");
    const problems = (checked: ReturnType<typeof checkFile>) =>
      checked.ok ? "" : checked.problems.map((p) => `${p.at}: ${p.message}`).join(" ");

    // Both designs are checked before either is written: the file with the Keep laid over,
    // and what stays waiting, so a restart never meets a change it can't load.
    const merged =
      plan.keep.size > 0
        ? mergeDocs(found.baseDoc, option.doc, entry.doc, (part) => plan.keep.has(part))
        : undefined;
    if (merged && merged.clashes.length > 0 && !replace)
      return yield* new ProposalClashes({
        names: [...merged.clashes],
        parts: [...merged.clashParts],
      });
    const checked = merged && checkFile(merged.doc, { icon: isIcon });
    if (checked && !checked.ok)
      return yield* refuse(
        `Keeping ${named((verdict) => verdict === "keep")} as answered would leave the file broken; answer them another way. ${problems(checked)}`,
      );
    // What almost and unanswered cards need stays waiting, on the base with the Keep laid over.
    const untouched = plan.keep.size === 0 && plan.wait.size === parts.length;
    const stays = plan.wait.size > 0 && !untouched;
    const waitingDoc = stays
      ? takeParts(found.baseDoc, option.doc, new Set([...plan.keep, ...plan.wait]))
      : undefined;
    const waitingChecked = waitingDoc && checkFile(waitingDoc, { icon: isIcon });
    // Its base moves on by what was kept; that design is read back on restart too.
    const movedBase =
      stays && plan.keep.size > 0
        ? checkFile(takeParts(found.baseDoc, option.doc, plan.keep), { icon: isIcon })
        : undefined;
    const broken = [waitingChecked, movedBase].find((result) => result && !result.ok);
    if (broken)
      return yield* refuse(
        `What would stay waiting (${named(held)}) wouldn't hold together${dropped ? ` without ${dropped}` : ""}; answer those cards another way. ${problems(broken)}`,
      );

    let rev = entry.row.rev;
    if (checked?.ok) {
      // Undo in the window names the Keep and reopens the notes it resolved.
      lastAct.set(file, { rev: rev + 1, kind: "keep", by: found.by.name, proposal });
      rev = yield* commit(entry, checked.value, {
        touched: true,
        version: { by: found.by, note: found.note, kind: "keep" },
      }).pipe(Effect.tapError(() => Effect.sync(() => lastAct.delete(file))));
    }
    let waiting: number | undefined = found.rev;
    if (waitingChecked?.ok) {
      waiting = found.rev + 1;
      yield* putProposal(file, {
        ...found,
        ...(movedBase?.ok && { base: rev, baseDoc: movedBase.value }),
        rev: waiting,
        at: Date.now(),
        options: [{ ...option, doc: waitingChecked.value }],
      });
    } else if (plan.wait.size === 0) {
      waiting = undefined;
      yield* store(() => db.dropProposal(file, proposal));
      proposals.set(
        file,
        (proposals.get(file) ?? []).filter((item) => item.id !== proposal),
      );
      yield* announce(file);
      // A note the agent named this proposal the fix for is resolved by taking it; with a card
      // refused, the fix may be what was refused, so the note stays open.
      if (plan.keep.size > 0 && !answers.some((item) => item.verdict === "drop"))
        yield* notes.kept(file, proposal);
    }
    const titleOf = (card: Card | undefined) => card?.title ?? "";
    return {
      rev,
      ...(waiting !== undefined && { waiting }),
      agent: found.agent,
      note: found.note,
      file: entry.row.title,
      said: answers.map((item) => ({
        title: titleOf(byId.get(item.card)),
        verdict: item.verdict,
        ...(item.words !== undefined && { words: item.words }),
      })),
    } satisfies Answered;
  }, lane.withPermit);
}

/** A told message holds at most this many code points (the kit's limit for `Agents.tell`). */
const TOLD_MAX = 1000;
/** Card titles named in one line of the summary before "and N more". */
const NAMED_MAX = 8;

const fit = (text: string) => {
  const points = [...text];
  return points.length <= TOLD_MAX ? text : `${points.slice(0, TOLD_MAX - 1).join("")}…`;
};
const listed = (titles: readonly string[]) => {
  const named = titles.slice(0, NAMED_MAX).map((title) => `"${title}"`);
  const more = titles.length - named.length;
  return more > 0 ? `${named.join(", ")} and ${more} more` : named.join(", ");
};
const verdictWord = { keep: "Keep", almost: "Almost", drop: "Not this" } as const;

/** One summary of what was kept, dropped and sent back, then one message per comment. */
export function toldMessages(
  answered: Omit<Answered, "rev" | "waiting" | "agent">,
): readonly string[] {
  const titles = (verdict: Verdict) =>
    answered.said.filter((item) => item.verdict === verdict).map((item) => item.title);
  const kept = titles("keep");
  const dropped = titles("drop");
  const back = titles("almost");
  const comments = answered.said.filter((item) => item.words !== undefined);
  const summary = [
    `The person answered your waiting change "${answered.note}" in ${answered.file}.`,
    kept.length ? `Kept into the file: ${listed(kept)}.` : "",
    dropped.length ? `Dropped: ${listed(dropped)}.` : "",
    back.length
      ? `Sent back: ${listed(back)}. These still wait in your change; edit them to revise.`
      : "",
    comments.length ? "Their comments follow, one message each." : "",
  ];
  return [
    fit(summary.filter(Boolean).join(" ")),
    ...comments.map((item) =>
      fit(`On "${item.title}" (${verdictWord[item.verdict]}): ${item.words}`),
    ),
  ];
}

/** Tells the agent that offered the change; a refusal comes back as `why`, never a failure. */
const tell = (answered: Answered) =>
  Effect.gen(function* () {
    const { agent } = answered;
    if (!agent)
      return {
        told: "failed" as const,
        why: "This change was offered before Screens kept who offered it, so no agent was told.",
      };
    for (const text of toldMessages(answered)) {
      const why = yield* Agents.tell(agent, text).pipe(
        Effect.as(undefined),
        Effect.catch((failure) => Effect.succeed(failure.message)),
      );
      if (why !== undefined) return { told: "failed" as const, why };
    }
    return { told: "sent" as const };
  });
