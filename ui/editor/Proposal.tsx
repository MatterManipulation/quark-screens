// An agent's waiting change, on the stage.
// For a single change with cards: line one is the agent's note, line two is how many things
// to look at and who it is from; Review (filled) opens the deck over the board, alongside
// Discard and Keep all (Decision 9).
// For named options: a segmented choice picks one; Compare sets it side by side against now,
// Keep keeps it, Discard all drops them all.
import {
  Button,
  ConfirmModal,
  ProblemNotice,
  Segmented,
  useEscapeToClose,
  useInHand,
  useWindowKeys,
  WindowDock,
} from "@matter/ui";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { DesignFile } from "../../src/model/types.js";
import type { OpenFile, PartWire } from "../../src/service.js";
import { Deck, deckOptionOf } from "../deck/Deck.js";
import { clearDeck } from "../deck/store.js";
import { offerLine, optionChoices, pickedOption } from "../held/choices.js";
import { changedIn, nameList } from "./keep/bar-words.js";
import { ClashChoice } from "./keep/ClashChoice.js";
import { Compare } from "./keep/Compare.js";
import type { AssetUrlOf } from "./keep/SideView.js";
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
  /** Review deck or Compare takes the stage; the editor draws no board meanwhile. */
  readonly comparing: boolean;
  readonly onCompare: (on: boolean) => void;
  /** The picked option's name, when the agent offered options. */
  readonly picked: string | undefined;
  readonly onPick: (name: string) => void;
  /** Card ID to focus when opening the review deck from a chat card. */
  readonly initialCard?: string;
  /** True while the deck is submitting or showing Done after the proposal left `open`. */
  readonly holdingDeck?: boolean;
  readonly onHoldChange?: (holding: boolean) => void;
  /** In the hand, Try it or Comment was opened over it and has the page's bar. */
  readonly barTaken?: boolean;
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
  initialCard,
  holdingDeck = false,
  onHoldChange,
  barTaken = false,
}: Props) {
  const proposal = open.proposals[0];
  const option = pickedOption(proposal, picked);
  const deck = deckOptionOf(proposal);
  const showDeck = Boolean((deck && comparing) || holdingDeck);
  const bar = useBarHeight(Boolean(proposal && option && !showDeck));
  const { ask, clearAsk, keep, discard, busy } = useProposal(open, option?.name);
  const choices = proposal ? optionChoices(proposal) : [];
  const parts: readonly PartWire[] = option?.parts ?? none;

  useWindowKeys((event) => {
    if (comparing && !deck && !holdingDeck && event.key === "Escape") setComparing(false);
  });

  const inHand = useInHand();
  const done = () => setComparing(false);
  useEscapeToClose(done, inHand && comparing && Boolean(proposal) && !showDeck);

  useEffect(() => {
    if (!deck && !holdingDeck) clearDeck(open.id);
  }, [open.id, deck, holdingDeck]);

  // Another file or a Version in its place: the review it held the stage for is gone with it.
  useEffect(() => () => onHoldChange?.(false), [onHoldChange]);

  if (!proposal && !holdingDeck) return null;

  const proposed = option ? parseDoc(option.doc) : undefined;
  // What Keep would make: the proposal over the file as it is now, when the person changed it.
  const candidate = option ? (option.merged ? parseDoc(option.merged) : proposed) : undefined;
  // Measured on what Keep would make, so a token the person changed since is not the agent's.
  // Read only where it is said: it looks through every screen for each colour changed.
  const said = option && candidate && !showDeck && !(deck && proposal?.note);
  const what = said ? changedIn(option, current, candidate) : "";
  const cardCount = deck?.cards.length ?? 0;
  const several = choices.length > 1;
  const keepWords = several ? `Keep ${option?.name}` : "Keep";
  const dropWords = several ? "Discard all" : "Discard";
  const unsaved = saved ? undefined : "Saving your last change first";
  const keepIt = async () => {
    if (await keep({})) done();
  };
  const dropIt = async () => {
    if (await discard()) done();
  };

  // Keep `<Deck>` in one stable Fragment slot so clearing `proposal` after the last answer
  // never remounts `<Deck>` or interrupts its `Library.answer` call. The bar steps aside while
  // the deck is open so the deck owns the stage cleanly.
  return (
    <>
      {proposal && option && !showDeck && (
        <section ref={bar} className="screens-proposal" aria-label="Waiting change">
          {deck ? (
            <>
              <div className="screens-proposal-words">
                <span className="screens-proposal-who">
                  <strong>{proposal.note || `Changes ${what}`}</strong>
                </span>
                <span className="screens-proposal-note">
                  {cardCount === 1 ? "1 thing to look at" : `${cardCount} things to look at`} · from{" "}
                  {proposal.by.name}
                </span>
              </div>
              {!inHand && (
                <div className="screens-proposal-acts">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={dropIt}>
                    Discard
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    busy={busy}
                    disabled={!saved}
                    title={unsaved}
                    onClick={keepIt}
                  >
                    Keep all
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    aria-pressed={comparing}
                    onClick={() => setComparing(!comparing)}
                  >
                    Review
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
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
              {!inHand && (
                <div className="screens-proposal-acts">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={comparing}
                    onClick={() => setComparing(!comparing)}
                  >
                    Compare
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={dropIt}>
                    {dropWords}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    busy={busy}
                    disabled={!saved}
                    title={unsaved}
                    onClick={keepIt}
                  >
                    {keepWords}
                  </Button>
                </div>
              )}
            </>
          )}
          {inHand &&
            !barTaken &&
            (deck ? (
              <WindowDock
                label="Waiting change"
                lead={{ label: "Review", waiting: true, onSelect: () => setComparing(true) }}
              />
            ) : (
              <WindowDock
                label="Waiting change"
                lead={{
                  label: keepWords,
                  icon: "check",
                  waiting: true,
                  busy,
                  disabled: unsaved,
                  onSelect: () => void keepIt(),
                }}
              >
                <Button
                  className="screens-deck-answer"
                  active={comparing}
                  onClick={() => setComparing(!comparing)}
                >
                  Compare
                </Button>
                <Button className="screens-deck-answer" disabled={busy} onClick={dropIt}>
                  {dropWords}
                </Button>
              </WindowDock>
            ))}
          {ask.kind === "failed" && <ProblemNotice problem={{ message: ask.message }} />}
        </section>
      )}
      {showDeck ? (
        <div className="screens-deck-overlay">
          <Deck
            open={open}
            current={current}
            place="window"
            mode={mode}
            assetUrlOf={assetUrlOf}
            initialCard={initialCard}
            onClose={done}
            onHoldChange={onHoldChange}
            more={[
              [
                { label: "Keep everything", disabled: unsaved ?? busy, onSelect: keepIt },
                { label: "Discard", danger: true, disabled: busy, onSelect: dropIt },
              ],
            ]}
          />
        </div>
      ) : (
        proposal &&
        option &&
        candidate &&
        comparing && (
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
          />
        )
      )}
      {proposal && proposed && ask.kind === "clashes" && ask.clashes.length > 0 && (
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
      {proposal && ask.kind === "clashes" && ask.clashes.length === 0 && (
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

/** The bar's height on its board, so Compare and Review start below it however many lines it has. */
function useBarHeight(shown: boolean) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const board = element?.parentElement;
    if (!shown || !element || !board) return;
    const set = () => board.style.setProperty("--screens-bar-h", `${element.offsetHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(element);
    return () => {
      watch.disconnect();
      board.style.removeProperty("--screens-bar-h");
    };
  }, [shown]);
  return ref;
}
