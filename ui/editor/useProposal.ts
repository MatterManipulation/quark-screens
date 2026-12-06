// Keep or Discard an agent's proposal, bound to the exact proposal revision the person saw.
// With options, Keep takes the picked one and Discard drops them all.
// The editor's bar and the chat card share it.
import { useCall } from "@matter/sdk/window";
import { useCallback, useState } from "react";
import { Library, type OpenFile, type ProposalWire } from "../../src/service.js";

/** The proposal and file revisions the person was looking at, and the option picked. */
type Seen = {
  readonly proposal: string;
  readonly proposalRev: number;
  readonly base: number;
  readonly option?: string;
};

/** What a Keep takes: the parts the person checked (all when absent), and the clashing ones
 * they keep their own version of. */
export type KeepChoice = {
  readonly parts?: readonly string[];
  readonly mine?: readonly string[];
};

export type ProposalAsk =
  | { readonly kind: "idle" }
  /** Keep would replace the person's own later changes to these (`clashes` by part ID). */
  | {
      readonly kind: "clashes";
      readonly names: readonly string[];
      readonly clashes: readonly string[];
      readonly choice: KeepChoice;
      readonly seen: Seen;
    }
  | { readonly kind: "failed"; readonly message: string };

type Problem = {
  readonly code?: string;
  readonly message?: string;
  readonly names?: string[];
  readonly parts?: string[];
};

const idle: ProposalAsk = { kind: "idle" };

/** An ask about clashes holds only while the proposal and the file are as the person saw them. */
export function askNow(
  ask: ProposalAsk,
  open: OpenFile | null | undefined,
  option?: string,
): ProposalAsk {
  if (ask.kind !== "clashes") return ask;
  const proposal = open?.proposals[0];
  const same =
    proposal?.id === ask.seen.proposal &&
    proposal.rev === ask.seen.proposalRev &&
    open?.rev === ask.seen.base &&
    (ask.seen.option === undefined || ask.seen.option === option);
  return same ? ask : idle;
}

/** `option` is the picked option's name; it is sent when the agent offered named options. */
export function useProposal(open: OpenFile | null | undefined, option?: string) {
  const proposal: ProposalWire | undefined = open?.proposals[0];
  const named = proposal?.options.some((item) => item.name) ?? false;
  const keepCall = useCall(Library.keep);
  const discardCall = useCall(Library.discard);
  const [held, setAsk] = useState<ProposalAsk>(idle);
  const ask = askNow(held, open, option);

  /** `true` keeps over the person's changes the ask named; a choice keeps those parts. */
  const keep = useCallback(
    async (how: boolean | KeepChoice = false) => {
      if (!open || !proposal) return false;
      const replace = how === true || (ask.kind === "clashes" && typeof how === "object");
      const choice: KeepChoice =
        typeof how === "object" ? how : ask.kind === "clashes" ? ask.choice : {};
      // Keep refuses if either revision moved. Keeping over the person's changes sends
      // what they were asked about; an ask that went stale keeps nothing.
      const seen =
        ask.kind === "clashes"
          ? ask.seen
          : replace
            ? undefined
            : {
                proposal: proposal.id,
                proposalRev: proposal.rev,
                base: open.rev,
                ...(named && option !== undefined && { option }),
              };
      if (!seen) return false;
      const result = await keepCall.run({
        file: open.id,
        ...seen,
        ...(replace && { replace: true }),
        ...(choice.parts && { parts: [...choice.parts] }),
        ...(choice.mine?.length && { mine: [...choice.mine] }),
      });
      if (result.ok) {
        setAsk(idle);
        return true;
      }
      const problem = (result as { problem?: Problem }).problem ?? {};
      if (problem.code === "SCREENS_PROPOSAL_CLASHES" && problem.names)
        setAsk({
          kind: "clashes",
          names: problem.names,
          clashes: problem.parts ?? [],
          choice,
          seen,
        });
      else setAsk({ kind: "failed", message: problem.message ?? "Screens couldn't keep that." });
      return false;
    },
    [open, proposal, ask, keepCall, named, option],
  );

  const discard = useCallback(async () => {
    if (!open || !proposal) return false;
    const result = await discardCall.run({ file: open.id, proposal: proposal.id });
    if (!result.ok) {
      const problem = (result as { problem?: Problem }).problem ?? {};
      setAsk({ kind: "failed", message: problem.message ?? "Screens couldn't discard that." });
    } else setAsk(idle);
    return result.ok;
  }, [open, proposal, discardCall]);

  return {
    proposal,
    ask,
    clearAsk: () => setAsk(idle),
    keep,
    discard,
    busy: keepCall.busy || discardCall.busy,
  };
}
