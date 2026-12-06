// An agent's waiting change, on the stage: who proposes what, Compare, Discard, Keep.
// When the agent offers named options, a segmented choice picks one: Compare sets it
// against now, Keep keeps it, Discard drops them all.
// Compare sets each changed screen as it is now beside the proposal, at one scale, then the
// rest part by part; with one change each part can be unchecked, and Keep keeps the chosen
// ones with what they need while the rest stays waiting. A clash shows both values.
import { Button, ConfirmModal, ProblemNotice, Segmented, useWindowKeys } from "@matter/ui";
import { useLayoutEffect, useRef } from "react";
import type { DesignFile } from "../../src/model/types.js";
import type { OpenFile, PartWire } from "../../src/service.js";
import { offerLine, optionChoices, pickedOption } from "../held/choices.js";
import { changedIn, nameList } from "./keep/bar-words.js";
import { ClashChoice } from "./keep/ClashChoice.js";
import { Compare } from "./keep/Compare.js";
import type { AssetUrlOf } from "./keep/SideView.js";
import { useParts } from "./keep/useParts.js";
import { parseDoc } from "./useDesign.js";
import { useProposal } from "./useProposal.js";

type Props = {
  readonly open: OpenFile;
  readonly current: DesignFile;
  readonly mode: string;
  readonly saved: boolean;
  /** Where a document's pictures are: each side draws from its own. */
  readonly assetUrlOf: AssetUrlOf;
  readonly onGoTo: (screen: string) => void;
  /** Compare takes the stage; the editor draws no board meanwhile. */
  readonly comparing: boolean;
  readonly onCompare: (on: boolean) => void;
  /** The picked option's name, when the agent offered options. */
  readonly picked: string | undefined;
  readonly onPick: (name: string) => void;
};

const none: readonly PartWire[] = [];

export function ProposalBar({
  open,
  current,
  mode,
  saved,
  assetUrlOf,
  onGoTo,
  comparing,
  onCompare: setComparing,
  picked,
  onPick,
}: Props) {
  const proposal = open.proposals[0];
  const option = pickedOption(proposal, picked);
  const bar = useBarHeight();
  const { ask, clearAsk, keep, discard, busy } = useProposal(open, option?.name);
  const choices = proposal ? optionChoices(proposal) : [];
  // Part by part only for one change: named options are kept whole.
  const parts: readonly PartWire[] = (choices.length > 1 ? undefined : option?.parts) ?? none;
  const picks = useParts(parts, `${proposal?.id}/${proposal?.rev}/${option?.name}`);
  useWindowKeys((event) => {
    if (comparing && event.key === "Escape") setComparing(false);
  });
  if (!proposal || !option) return null;
  const proposed = parseDoc(option.doc);
  // What Keep would make: the proposal over the file as it is now, when the person changed it.
  const candidate = option.merged ? parseDoc(option.merged) : proposed;
  const brought = parts.filter((part) => picks.brought.has(part.id)).map((part) => part.name);
  const nothing = picks.partial && picks.chosen.size === 0;
  const keepThese = async () => {
    if (await keep(picks.partial ? { parts: [...picks.chosen] } : {})) done();
  };
  // Measured on what Keep would make, so a token the person changed since is not the agent's.
  const what = changedIn(option, current, candidate);
  const done = () => setComparing(false);

  return (
    <>
      <section ref={bar} className="screens-proposal" aria-label="Waiting change">
        <div className="screens-proposal-words">
          <span className="screens-proposal-who">
            <strong>{proposal.by.name}</strong>{" "}
            {choices.length ? offerLine(choices) : `changed ${what}`}
          </span>
          <span className="screens-proposal-note">
            {choices.length ? `${option.name || "This"} changes ${what}` : proposal.note}
          </span>
          {option.boundary && option.boundary.length > 0 && (
            <span className="screens-proposal-note">
              Leaves {nameList(option.boundary)} as they are
            </span>
          )}
          {picks.partial && brought.length > 0 && (
            <span className="screens-proposal-note">Comes with: {brought.join(", ")}</span>
          )}
        </div>
        {choices.length > 1 && (
          <Segmented
            label="Options"
            className="screens-proposal-options"
            value={option.name}
            options={choices}
            onChange={onPick}
          />
        )}
        <div className="screens-proposal-acts">
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={comparing}
            onClick={() => setComparing(!comparing)}
          >
            Compare
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (await discard()) done();
            }}
          >
            {choices.length > 1 ? "Discard all" : "Discard"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            busy={busy}
            disabled={!saved || nothing}
            title={
              !saved
                ? "Saving your last change first"
                : nothing
                  ? "Check something to keep"
                  : undefined
            }
            onClick={keepThese}
          >
            {choices.length > 1 ? `Keep ${option.name}` : picks.partial ? "Keep selected" : "Keep"}
          </Button>
        </div>
        {ask.kind === "failed" && <ProblemNotice problem={{ message: ask.message }} />}
      </section>
      {comparing && (
        <Compare
          current={current}
          proposed={candidate}
          option={option}
          mode={mode}
          assetUrlOf={assetUrlOf}
          onGoTo={(id) => {
            setComparing(false);
            onGoTo(id);
          }}
          {...(parts.length > 0 && { choice: picks })}
        />
      )}
      {ask.kind === "clashes" && ask.clashes.length > 0 && (
        <ClashChoice
          clashes={ask.clashes}
          names={ask.names}
          parts={parts}
          current={current}
          proposed={proposed}
          mode={mode}
          assetUrlOf={assetUrlOf}
          busy={busy}
          onCancel={clearAsk}
          onKeep={async (mine) => {
            if (await keep({ ...ask.choice, mine })) done();
          }}
        />
      )}
      {ask.kind === "clashes" && ask.clashes.length === 0 && (
        <ConfirmModal
          title="Keep the agent's version?"
          body={`You changed ${nameList(ask.names)} after the agent started. Keep puts the agent's version in their place; Undo brings yours back.`}
          confirmLabel="Keep agent's version"
          onCancel={clearAsk}
          onConfirm={async () => {
            if (await keep(true)) done();
          }}
        />
      )}
    </>
  );
}

/** The bar's height on its board, so Compare starts below it however many lines it has. */
function useBarHeight() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const board = element?.parentElement;
    if (!element || !board) return;
    const set = () => board.style.setProperty("--screens-bar-h", `${element.offsetHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(element);
    return () => {
      watch.disconnect();
      board.style.removeProperty("--screens-bar-h");
    };
  });
  return ref;
}
