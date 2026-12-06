import type { Handlers } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { isIcon } from "../model/icons.js";
import { mergeDocs } from "../model/merge.js";
import { planKeep } from "../model/partial.js";
import { checkFile } from "../model/validate.js";
import { keptOption, optionNames, withPick } from "../proposals.js";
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

/** The person's answer to a proposal: keep it (whole, an option, or part by part) or discard it. */
export function libraryKeep(core: Core) {
  const { db, lane, library, proposals, announce, putProposal, commit, notes, lastAct } = core;
  return {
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
