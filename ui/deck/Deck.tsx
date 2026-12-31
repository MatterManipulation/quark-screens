// The review deck: one component used by the chat card (`preview`), the side pane (`pane`)
// and Screens' window (`window`). Reads and writes the shared per-file review store so
// chat card, pane and window are one review, calls `Library.answer` itself, handles clashes
// in place, and shows the Done card after answering.
import { useCall, useMatterVariables } from "@matter/sdk/window";
import {
  Button,
  Icon,
  type MenuGroups,
  ProblemNotice,
  Tooltip,
  useAsking,
  useEscapeToClose,
  useFinger,
  useInHand,
  useWindowKeys,
  WindowActions,
} from "@matter/ui";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Parts, patchOf, readParts } from "../../src/model/parts.js";
import type { DesignFile } from "../../src/model/types.js";
import {
  type CardAnswer,
  type CardWire,
  Library,
  type OpenFile,
  type OptionWire,
  type PartWire,
  type ProposalWire,
} from "../../src/service.js";
import { cardDraft, draftAt, writeDraft } from "../drafts.js";
import { Glyph } from "../editor/glyph.js";
import type { AssetUrlOf } from "../editor/keep/SideView.js";
import { useOptionDoc } from "../editor/use-parts.js";
import { canUndoKeep, modeFor, nameList } from "../held/choices.js";
import { PhoneCard } from "../phone/PhoneCard.js";
import { DeckControls, type DeckControlsHandle } from "./DeckControls.js";
import { DeckDoneView } from "./DeckDone.js";
import { type DeckPlace, DeckStage } from "./DeckStage.js";
import {
  bringsSummary,
  type DeckDone,
  type DeckSide,
  defaultSideFor,
  doneSummary,
  orderedAnswers,
  shouldKeepDone,
} from "./state.js";
import {
  clearDeck,
  deckKeyOf,
  dispatchDeck,
  getDeckSnapshot,
  subscribeDeck,
  syncDeck,
} from "./store.js";

type Props = {
  readonly open: OpenFile;
  readonly current: DesignFile;
  readonly place: DeckPlace;
  readonly framed?: boolean;
  /** Fallback mode when a card does not name one (Matter's scheme in chat, window's mode in editor). */
  readonly mode?: string;
  readonly assetUrlOf: AssetUrlOf;
  /** Optional card ID to open on (when opened big from the chat card). */
  readonly initialCard?: string;
  /** Open the file in Screens' window (when unframed or in pane). */
  readonly onOpen?: () => void;
  /** Open the review deck big at this card (from chat preview). */
  readonly onExpand?: (cardId: string) => void;
  /** Close the review overlay (in Screens' window). */
  readonly onClose?: () => void;
  /** Keeps the deck mounted while submitting or showing Done after the proposal leaves `open`. */
  readonly onHoldChange?: (holding: boolean) => void;
  /** What else can be done with the whole change, for the page's "…" in the hand. */
  readonly more?: MenuGroups;
};

type AnswerSeen = {
  readonly proposal: string;
  readonly proposalRev: number;
  readonly base: number;
};

type AnswerAsk =
  | { readonly kind: "idle" }
  | {
      readonly kind: "clashes";
      readonly names: readonly string[];
      readonly by: string;
      readonly seen: AnswerSeen;
      readonly answers: readonly CardAnswer[];
      readonly snapshot: SubmitSnapshot;
    }
  | { readonly kind: "failed"; readonly message: string };

type SubmitSnapshot = {
  readonly proposal: ProposalWire;
  readonly option: OptionWire;
  readonly cards: readonly CardWire[];
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly before: Parts;
  readonly base: number;
};

type AnswerProblem = {
  readonly code?: string;
  readonly message?: string;
  readonly names?: readonly string[];
};

const IDLE_ASK: AnswerAsk = { kind: "idle" };
const NO_PARTS: readonly PartWire[] = [];
const NO_CARDS: readonly CardWire[] = [];
const WIDE_DECK_MIN_PX = 720;

/** Wide bar layout applies in pane/window at 720 px or more with a fine pointer; chat cards and touch stay stacked. */
function useWideDeck(el: HTMLElement | null, place: DeckPlace): boolean {
  const finger = useFinger();
  const eligible = place !== "preview" && !finger;
  const [measured, setMeasured] = useState<number>();

  useLayoutEffect(() => {
    if (!eligible || !el) return;
    const host =
      place === "window" && el.parentElement?.classList.contains("screens-deck-overlay")
        ? el.parentElement
        : el;
    const measure = () => {
      const w = host.clientWidth;
      if (w > 0) setMeasured((prev) => (prev === w ? prev : w));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [eligible, el, place]);

  if (!eligible) return false;
  return measured === undefined ? true : measured >= WIDE_DECK_MIN_PX;
}

/** Single-change proposal option with cards; undefined for named options or cardless proposals. */
export function deckOptionOf(proposal: ProposalWire | undefined):
  | {
      readonly proposal: ProposalWire;
      readonly option: OptionWire;
      readonly cards: readonly CardWire[];
    }
  | undefined {
  if (!proposal) return undefined;
  if (proposal.options.some((item) => item.name)) return undefined;
  const option = proposal.options[0];
  if (!option?.cards || option.cards.length === 0) return undefined;
  return { proposal, option, cards: option.cards };
}

export function Deck({
  open,
  current,
  place,
  framed = false,
  mode: explicitMode,
  assetUrlOf,
  initialCard,
  onOpen,
  onExpand,
  onClose,
  onHoldChange,
  more,
}: Props) {
  const scheme = useMatterVariables()["color-scheme"];
  const answerCall = useCall(Library.answer);
  const saveCall = useCall(Library.save);

  const liveProposal = open.proposals[0];
  const liveDeck = deckOptionOf(liveProposal);

  const [done, setDone] = useState<DeckDone>();
  const [pending, setPending] = useState<SubmitSnapshot>();
  const [heldAsk, setAsk] = useState<AnswerAsk>(IDLE_ASK);
  const [undoProblem, setUndoProblem] = useState<string>();
  const [deckEl, setDeckEl] = useState<HTMLElement | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  // An Almost whose words were erased since, asked for again before the answers go.
  const [owed, setOwed] = useState<{ readonly key: string; readonly card: string }>();
  const wide = useWideDeck(deckEl, place);
  // A page of its own in the hand: its answers in Matter's bar, Back the way out.
  const paged = useInHand() && place === "window";

  const controlsRef = useRef<DeckControlsHandle>(null);
  // Apply `initialCard` only on first open or when the person explicitly navigates to a new one.
  const appliedInitialRef = useRef<
    { readonly key: string; readonly card: string | undefined } | undefined
  >(undefined);

  // Keep Done shown until dismissed, undone, or a newer proposal/revision arrives.
  const activeDone = shouldKeepDone(done, liveProposal) ? done : undefined;
  useEffect(() => {
    if (done && !activeDone) {
      setDone(undefined);
      setUndoProblem(undefined);
      onHoldChange?.(false);
    }
  }, [done, activeDone, onHoldChange]);

  const activeProposal = liveDeck?.proposal ?? pending?.proposal;
  const activeOption = liveDeck?.option ?? pending?.option;
  const cards = liveDeck?.cards ?? pending?.cards ?? NO_CARDS;
  const deckKey = activeProposal ? deckKeyOf(open.id, activeProposal.id, activeProposal.rev) : "";

  const subscribe = useCallback(
    (listener: () => void) => subscribeDeck(open.id, listener),
    [open.id],
  );
  const getSnapshot = useCallback(() => getDeckSnapshot(open.id, deckKey), [open.id, deckKey]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Sync the shared store to the active proposal revision; clears when the revision is gone.
  // Never re-jump to `initialCard` on a refresh or when saving starts.
  useLayoutEffect(() => {
    if (!deckKey) {
      if (!pending) {
        appliedInitialRef.current = undefined;
        syncDeck(open.id, undefined, NO_CARDS);
      }
      return;
    }
    const prev = appliedInitialRef.current;
    const shouldJump =
      initialCard !== undefined && (prev?.key !== deckKey || prev.card !== initialCard);
    if (prev?.key !== deckKey || prev.card !== initialCard) {
      appliedInitialRef.current = { key: deckKey, card: initialCard };
    }
    syncDeck(open.id, deckKey, cards, shouldJump ? initialCard : undefined);
  }, [open.id, deckKey, cards, initialCard, pending]);

  // Drop a stale clash ask if the file or proposal moved meanwhile.
  const ask: AnswerAsk =
    heldAsk.kind === "clashes" &&
    (liveProposal?.id !== heldAsk.seen.proposal ||
      liveProposal.rev !== heldAsk.seen.proposalRev ||
      open.rev !== heldAsk.seen.base)
      ? IDLE_ASK
      : heldAsk;

  // Register this card as waiting for the person's answer while active.
  useAsking(!activeDone && activeProposal ? deckEl : null);

  const safeIndex = cards.length > 0 ? Math.min(state.index, cards.length - 1) : 0;
  const card = cards[safeIndex] ?? cards[0];
  const cardId = card?.id;
  useEffect(() => {
    setShowDetails(false);
  }, [cardId]);
  const currentSide: DeckSide = card
    ? (state.sideByCard[card.id] ?? defaultSideFor(card))
    : "after";

  const proposedDoc = useOptionDoc(open, liveDeck?.option) ?? pending?.proposed;

  const beforeDoc = liveDeck ? current : (pending?.current ?? current);

  const beforeAssetUrl = useMemo(() => assetUrlOf(beforeDoc), [assetUrlOf, beforeDoc]);
  const afterAssetUrl = useMemo(
    () => (proposedDoc ? assetUrlOf(proposedDoc) : beforeAssetUrl),
    [assetUrlOf, proposedDoc, beforeAssetUrl],
  );

  const setSide = useCallback(
    (next: DeckSide) => {
      if (!card || !deckKey) return;
      dispatchDeck(open.id, deckKey, cards, { type: "side", card: card.id, side: next });
    },
    [card, deckKey, open.id, cards],
  );

  const submitAnswers = useCallback(
    async (
      answers: readonly CardAnswer[],
      snapshot: SubmitSnapshot,
      seen: AnswerSeen,
      replace: boolean,
    ) => {
      setAsk(IDLE_ASK);
      setPending(snapshot);
      onHoldChange?.(true);
      const result = await answerCall.run({
        file: open.id,
        proposal: seen.proposal,
        base: seen.base,
        proposalRev: seen.proposalRev,
        answers: [...answers],
        ...(replace && { replace: true }),
      });
      setPending(undefined);
      if (result.ok) {
        clearDeck(open.id, deckKeyOf(open.id, seen.proposal, seen.proposalRev));
        // What was sent goes; a comment on a card not answered waits there.
        for (const answer of answers)
          writeDraft(cardDraft(open.id, seen.proposal, answer.card), undefined);
        setUndoProblem(undefined);
        setDone({
          proposalId: seen.proposal,
          ...(result.value.waiting !== undefined && { waiting: result.value.waiting }),
          rev: result.value.rev,
          before: snapshot.before,
          by: snapshot.proposal.by.name,
          cards: snapshot.cards,
          answers,
          told: result.value.told,
          ...(result.value.why !== undefined && { why: result.value.why }),
        });
        return;
      }
      onHoldChange?.(false);
      const problem = (result as { problem?: AnswerProblem }).problem ?? {};
      if (problem.code === "SCREENS_PROPOSAL_CLASHES" && problem.names) {
        setAsk({
          kind: "clashes",
          names: problem.names,
          by: snapshot.proposal.by.name,
          seen,
          answers,
          snapshot,
        });
      } else if ("problem" in result && result.problem) {
        setAsk({
          kind: "failed",
          message: problem.message ?? "Screens couldn't apply that answer.",
        });
      }
    },
    [answerCall, open.id, onHoldChange],
  );

  const handleAnswer = useCallback(
    (verdict: CardAnswer["verdict"], words?: string) => {
      if (!card || !activeProposal || !activeOption || !proposedDoc || !deckKey) return;
      const entry: CardAnswer = {
        card: card.id,
        verdict,
        ...(words !== undefined && { words }),
      };
      const draftOf = (id: string) => cardDraft(open.id, activeProposal.id, id);
      writeDraft(draftOf(card.id), words ?? "");
      setAsk(IDLE_ASK);
      const beforeSubmitIndex = safeIndex;
      const prevAnswers = state.answers;
      dispatchDeck(open.id, deckKey, cards, {
        type: "answer",
        card: card.id,
        verdict,
        ...(words !== undefined && { words }),
        count: cards.length,
      });
      const asked = owed?.key === deckKey && owed.card === card.id;
      setOwed(undefined);
      if (beforeSubmitIndex >= cards.length - 1 || asked) {
        // A comment corrected after its card was answered goes as it reads now.
        const all: readonly CardAnswer[] = orderedAnswers(cards, prevAnswers, entry).map(
          (answer): CardAnswer => {
            const now = draftAt(draftOf(answer.card))?.trim();
            if (now === undefined) return answer;
            const { words: _was, ...rest } = answer;
            return now ? { ...rest, words: now } : rest;
          },
        );
        const blank = all.find((answer) => answer.verdict === "almost" && !answer.words);
        if (blank) {
          dispatchDeck(open.id, deckKey, cards, {
            type: "jump",
            index: cards.findIndex((each) => each.id === blank.card),
            count: cards.length,
          });
          setOwed({ key: deckKey, card: blank.card });
          return;
        }
        const snapshot: SubmitSnapshot = {
          proposal: activeProposal,
          option: activeOption,
          cards,
          current: beforeDoc,
          proposed: proposedDoc,
          before: open.doc,
          base: open.rev,
        };
        const seen: AnswerSeen = {
          proposal: activeProposal.id,
          proposalRev: activeProposal.rev,
          base: open.rev,
        };
        void submitAnswers(all, snapshot, seen, false);
      }
    },
    [
      card,
      activeProposal,
      activeOption,
      proposedDoc,
      deckKey,
      open.id,
      open.doc,
      open.rev,
      cards,
      safeIndex,
      state.answers,
      owed,
      beforeDoc,
      submitAnswers,
    ],
  );
  // Its card is on show by now: Almost with no words asks what should change.
  useEffect(() => {
    if (owed) controlsRef.current?.submit("almost");
  }, [owed]);

  const handleUndo = useCallback(async () => {
    if (!activeDone) return;
    const result = await saveCall.run({
      file: open.id,
      base: activeDone.rev,
      patch: patchOf(readParts(open.doc), readParts(activeDone.before)),
      note: `Undid ${activeDone.by}'s change`,
    });
    if (result.ok) {
      setDone(undefined);
      setUndoProblem(undefined);
      onHoldChange?.(false);
      if (place === "window") onClose?.();
      return;
    }
    const failed = (result as { problem?: AnswerProblem }).problem;
    setUndoProblem(failed?.message ?? "Screens couldn't undo that.");
  }, [activeDone, saveCall, open.id, open.doc, onHoldChange, place, onClose]);

  const handleCloseDone = useCallback(() => {
    setDone(undefined);
    setUndoProblem(undefined);
    onHoldChange?.(false);
    onClose?.();
  }, [onHoldChange, onClose]);

  const handleReviewRemaining = useCallback(() => {
    setDone(undefined);
    setUndoProblem(undefined);
    onHoldChange?.(false);
  }, [onHoldChange]);

  useEscapeToClose(
    () =>
      activeDone ? handleCloseDone() : ask.kind === "clashes" ? setAsk(IDLE_ASK) : onClose?.(),
    paged && !answerCall.busy,
  );

  // Keyboard shortcuts: Left / Up / Right answer and Space switches Before/After
  // while focus is not in a field (Decision 5). Outside Screens' window, act only
  // in the deck that holds focus so sibling chat cards never steal keys.
  useWindowKeys((event) => {
    if (event.key === "Escape" && place === "window" && !paged && !answerCall.busy) {
      event.preventDefault();
      if (activeDone) handleCloseDone();
      else if (ask.kind === "clashes") setAsk(IDLE_ASK);
      else onClose?.();
      return;
    }
    if (activeDone || answerCall.busy || ask.kind === "clashes" || !card) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (place !== "window") {
      const target = event.target instanceof Node ? event.target : null;
      const active = document.activeElement;
      const focusedHere =
        deckEl !== null &&
        ((target !== null && deckEl.contains(target)) ||
          (active !== null && deckEl.contains(active)));
      if (!focusedHere) return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      controlsRef.current?.submit("drop");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      controlsRef.current?.submit("almost");
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      controlsRef.current?.submit("keep");
    } else if (event.key === " " && card.kind !== "rest") {
      // Do not hijack Space when focus is on a button, radio, or other activatable control.
      if (
        event.target instanceof Element &&
        event.target.closest(
          "button, a[href], [role=button], [role=radio], [role=tab], [role=menuitem]",
        )
      ) {
        return;
      }
      event.preventDefault();
      setSide(currentSide === "before" ? "after" : "before");
    }
  });

  if (activeDone) {
    const canUndo =
      doneSummary(activeDone).kept > 0 && canUndoKeep({ rev: activeDone.rev }, open.rev);
    const hasRemaining = Boolean(liveDeck && liveDeck.cards.length > 0);
    return (
      <DeckDoneView
        done={activeDone}
        fileTitle={open.title}
        place={place}
        framed={framed}
        canUndo={canUndo}
        undoBusy={saveCall.busy}
        undoProblem={undoProblem}
        onUndo={() => void handleUndo()}
        onReviewRemaining={hasRemaining ? handleReviewRemaining : undefined}
        onOpen={onOpen}
        onClose={place === "window" ? handleCloseDone : undefined}
        paged={paged}
      />
    );
  }

  if (!card || !activeProposal || !activeOption || !proposedDoc) return null;

  const modes = proposedDoc.tokens.modes;
  const fallbackMode = explicitMode ?? modeFor(modes, scheme);
  const cardMode = card.mode && modes.includes(card.mode) ? card.mode : fallbackMode;
  const savedAnswer = state.answers[card.id];
  const optionParts = activeOption.parts ?? NO_PARTS;
  const framedCard = framed && place !== "window";

  const nav = (
    <span className="screens-deck-nav">
      <span className="screens-deck-count">
        {safeIndex + 1} of {cards.length}
      </span>
      <Tooltip label="Previous card">
        <Button
          size="xs"
          variant="ghost"
          aria-label="Previous card"
          disabled={safeIndex <= 0}
          icon={<Icon name="chevronLeft" />}
          onClick={() =>
            dispatchDeck(open.id, deckKey, cards, {
              type: "step",
              delta: -1,
              count: cards.length,
            })
          }
        />
      </Tooltip>
      <Tooltip label="Next card">
        <Button
          size="xs"
          variant="ghost"
          aria-label="Next card"
          disabled={safeIndex >= cards.length - 1}
          icon={<Icon name="chevronRight" />}
          onClick={() =>
            dispatchDeck(open.id, deckKey, cards, {
              type: "step",
              delta: 1,
              count: cards.length,
            })
          }
        />
      </Tooltip>
      {paged ? null : place === "window" && onClose ? (
        <Tooltip label="Close review">
          <Button
            size="xs"
            variant="ghost"
            aria-label="Close review"
            icon={<Icon name="close" />}
            onClick={onClose}
          />
        </Tooltip>
      ) : place === "preview" && onExpand ? (
        // A narrow chat card's one way to open big; a wider one has the stage's labelled button.
        <Tooltip label="Open big">
          <Button
            size="xs"
            variant="ghost"
            className="screens-deck-nav-open"
            aria-label="Open big"
            icon={<Icon name="ownWindow" />}
            onClick={() => onExpand(card.id)}
          />
        </Tooltip>
      ) : (
        onOpen && (
          <Tooltip label={`Open ${open.title} in Screens`}>
            <Button
              size="xs"
              variant="ghost"
              aria-label={`Open ${open.title} in Screens`}
              icon={<Icon name="ownWindow" />}
              onClick={onOpen}
            />
          </Tooltip>
        )
      )}
    </span>
  );

  return (
    <section
      ref={setDeckEl}
      className="screens-deck"
      data-place={place}
      data-framed={framed ? "" : undefined}
      data-wide={wide ? "" : undefined}
      data-paged={paged ? "" : undefined}
      tabIndex={place !== "window" ? -1 : undefined}
      aria-label="Review waiting change"
    >
      {paged && <WindowActions {...(more && { more })} />}
      <div className="screens-deck-story" aria-hidden="true">
        {cards.map((item, i) => {
          const segState =
            i === safeIndex ? "current" : state.answers[item.id] ? "answered" : "pending";
          return <i key={item.id} className="screens-deck-seg-bar" data-state={segState} />;
        })}
      </div>

      {wide ? (
        <>
          <div className="screens-deck-bar-head">
            <h2 className="screens-deck-title" title={card.title}>
              {card.title}
            </h2>
            {card.look || card.brings.length > 0 ? (
              <button
                type="button"
                className="screens-deck-look-btn"
                aria-expanded={showDetails}
                title={card.look || undefined}
                onClick={() => setShowDetails((open) => !open)}
              >
                {card.look && <span className="screens-deck-look-text">{card.look}</span>}
                {card.brings.length > 0 && (
                  <span className="screens-deck-parts-tag">
                    · {bringsSummary(card.brings.length)}
                  </span>
                )}
              </button>
            ) : (
              <span className="screens-deck-head-spacer" />
            )}
            {nav}
          </div>
          {showDetails && (card.look || card.brings.length > 0) && (
            <div className="screens-deck-details">
              {card.look && <p className="screens-deck-details-look">{card.look}</p>}
              {card.brings.length > 0 && (
                <p className="screens-deck-brings screens-deck-brings-detail">
                  Comes with {nameList(card.brings)}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {paged ? (
            <>
              {cards.length > 1 && <div className="screens-deck-head">{nav}</div>}
              <h2 className="screens-deck-title">{card.title}</h2>
            </>
          ) : framedCard ? (
            <div className="screens-deck-title-row">
              <h2 className="screens-deck-title">{card.title}</h2>
              {nav}
            </div>
          ) : (
            <>
              <div className="screens-deck-head">
                <span className="screens-deck-file">
                  <Glyph name="layers" size={14} />
                  <span className="screens-deck-file-name">
                    <b>{open.title}</b>
                  </span>
                </span>
                {nav}
              </div>
              <h2 className="screens-deck-title">{card.title}</h2>
            </>
          )}
          {card.look && (
            <p className="screens-deck-look" title={card.look}>
              {card.look}
            </p>
          )}
          {card.brings.length > 0 && (
            <p className="screens-deck-brings">Comes with {nameList(card.brings)}</p>
          )}
        </>
      )}

      {paged && card.kind === "screen" ? (
        <PhoneCard
          key={card.id}
          card={card}
          doc={currentSide === "before" ? beforeDoc : proposedDoc}
          assetUrl={currentSide === "before" ? beforeAssetUrl : afterAssetUrl}
          side={currentSide}
          onSide={setSide}
          mode={cardMode}
        />
      ) : (
        <DeckStage
          card={card}
          current={beforeDoc}
          proposed={proposedDoc}
          beforeAssetUrl={beforeAssetUrl}
          afterAssetUrl={afterAssetUrl}
          assetUrlOf={assetUrlOf}
          side={currentSide}
          onSide={setSide}
          mode={cardMode}
          place={place}
          onExpand={place === "preview" ? onExpand : undefined}
          optionParts={optionParts}
        />
      )}

      {ask.kind === "clashes" ? (
        <section className="screens-deck-clash" aria-label="Keep over your changes">
          <p className="screens-deck-clash-words">
            You changed {nameList(ask.names)} since. Keep puts {ask.by}'s version over yours.
          </p>
          <span className="screens-deck-clash-acts">
            <Button
              size="sm"
              variant="ghost"
              disabled={answerCall.busy}
              onClick={() => setAsk(IDLE_ASK)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              busy={answerCall.busy}
              onClick={() => void submitAnswers(ask.answers, ask.snapshot, ask.seen, true)}
            >
              Keep {ask.by}'s version
            </Button>
          </span>
        </section>
      ) : (
        <DeckControls
          ref={controlsRef}
          draftKey={cardDraft(open.id, activeProposal.id, card.id)}
          savedWords={savedAnswer?.words}
          currentVerdict={savedAnswer?.verdict}
          wide={wide}
          paged={paged}
          busy={answerCall.busy}
          onAnswer={handleAnswer}
        />
      )}

      {ask.kind === "failed" && <ProblemNotice problem={{ message: ask.message }} />}
    </section>
  );
}
