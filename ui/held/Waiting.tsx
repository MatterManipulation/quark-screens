// The card's line about an agent's waiting change: who changed what, Compare, Discard, Keep.
// When the agent offers options, the choice between them is always in sight, one tap each:
// the card shows the picked one, Compare sets it against now, Keep keeps it.
// Keep over the person's own later changes asks in place, never in a dialog over the chat.
import { Button, ProblemNotice, Segmented } from "@matter/ui";
import type { DesignFile } from "../../src/model/types.js";
import type { OpenFile, OptionWire } from "../../src/service.js";
import { useProposal } from "../editor/useProposal.js";
import { changedWhat, nameList, offerLine, optionChoices } from "./choices.js";
import type { Kept } from "./useKept.js";

type Props = {
  readonly open: OpenFile;
  readonly current: DesignFile;
  readonly proposed: DesignFile | undefined;
  /** The option the card shows. */
  readonly option: OptionWire | undefined;
  readonly onPick: (name: string) => void;
  readonly comparing: boolean;
  readonly onCompare: (on: boolean) => void;
  readonly onKept: (kept: Kept) => void;
};

export function Waiting(props: Props) {
  const { open, current, proposed, option, onPick, comparing, onCompare, onKept } = props;
  const { proposal, ask, clearAsk, keep, discard, busy } = useProposal(open, option?.name);
  if (!proposal || !proposed || !option) return null;
  const who = proposal.by.name;
  const what = changedWhat(option, current, proposed);
  const choices = optionChoices(proposal);

  const keepIt = async (replace: boolean) => {
    // Keep refuses unless the file is still at this revision, so it makes the next one.
    const before = { before: open.doc, rev: open.rev + 1, by: who };
    if (await keep(replace)) {
      onCompare(false);
      onKept(before);
    }
  };

  if (ask.kind === "clashes")
    return (
      <section className="screens-card-line" aria-label="Keep over your changes">
        <p className="screens-card-words">
          You changed {nameList(ask.names)} since. Keep puts {who}'s version over yours.
        </p>
        <span className="screens-card-acts">
          <Button size="sm" variant="ghost" disabled={busy} onClick={clearAsk}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" busy={busy} onClick={() => keepIt(true)}>
            Keep {who}'s version
          </Button>
        </span>
      </section>
    );

  return (
    <section className="screens-card-line" aria-label="Waiting change">
      <p className="screens-card-words" title={proposal.note}>
        <strong>{who}</strong> {choices.length ? offerLine(choices) : `changed ${what}`}
        {choices.length ? (
          <span className="screens-card-note">
            {option.name} changes {what}
          </span>
        ) : (
          proposal.note && <span className="screens-card-note">{proposal.note}</span>
        )}
      </p>
      {choices.length > 1 && (
        <Segmented
          label="Options"
          className="screens-card-options"
          value={option.name}
          options={choices}
          onChange={onPick}
        />
      )}
      <span className="screens-card-acts">
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={comparing}
          active={comparing}
          onClick={() => onCompare(!comparing)}
        >
          Compare
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (await discard()) onCompare(false);
          }}
        >
          {choices.length > 1 ? "Discard all" : "Discard"}
        </Button>
        <Button size="sm" variant="primary" busy={busy} onClick={() => keepIt(false)}>
          {choices.length > 1 ? `Keep ${option.name}` : "Keep"}
        </Button>
      </span>
      {ask.kind === "failed" && <ProblemNotice problem={{ message: ask.message }} />}
    </section>
  );
}

/** After Keep: what was kept, with Undo, for a while. */
export function KeptLine({
  kept,
  busy,
  problem,
  onUndo,
}: {
  readonly kept: Kept | undefined;
  readonly busy: boolean;
  readonly problem: string | undefined;
  readonly onUndo: () => void;
}) {
  if (!kept && !problem) return null;
  return (
    <section className="screens-card-line" aria-label="Kept" aria-live="polite">
      {kept && (
        <>
          <p className="screens-card-words">
            Kept <strong>{kept.by}</strong>'s change
          </p>
          <span className="screens-card-acts">
            <Button size="sm" variant="ghost" busy={busy} onClick={onUndo}>
              Undo
            </Button>
          </span>
        </>
      )}
      {problem && <ProblemNotice problem={{ message: problem }} />}
    </section>
  );
}
