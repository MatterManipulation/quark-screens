// The Done card after every answered card is applied in one act.
// Shows what was decided, any comments left, Undo (while at the revision Keep made),
// and — if telling the agent failed — why plus the feedback to copy (Decisions 7 and 8).
import { Button, CopyButton, Icon, ProblemNotice, Tooltip, WindowDock } from "@matter/ui";
import { Glyph } from "../editor/glyph.js";
import type { DeckPlace } from "./DeckStage.js";
import {
  copyableFeedback,
  type DeckDone,
  doneFooterCopy,
  doneSummary,
  tellFailedCopy,
  verdictLabel,
} from "./state.js";

type Props = {
  readonly done: DeckDone;
  readonly fileTitle: string;
  readonly place: DeckPlace;
  readonly framed: boolean;
  readonly canUndo: boolean;
  readonly undoBusy: boolean;
  readonly undoProblem?: string;
  readonly onUndo: () => void;
  readonly onReviewRemaining?: () => void;
  readonly onOpen?: () => void;
  readonly onClose?: () => void;
  /** The deck is a page in the hand: Done is in Matter's bar. */
  readonly paged?: boolean;
};

export function DeckDoneView({
  done,
  fileTitle,
  place,
  framed,
  canUndo,
  undoBusy,
  undoProblem,
  onUndo,
  onReviewRemaining,
  onOpen,
  onClose,
  paged = false,
}: Props) {
  const counts = doneSummary(done);
  const titleById = new Map(done.cards.map((card) => [card.id, card.title]));
  const footerCopy = doneFooterCopy(done);
  const showHead = !paged && (!framed || place === "window");
  const feedbackText = done.told === "failed" ? copyableFeedback(done) : undefined;

  return (
    <section
      className="screens-deck screens-deck-done"
      data-place={place}
      data-paged={paged ? "" : undefined}
      aria-label="Review complete"
      aria-live="polite"
    >
      <div className="screens-deck-story" aria-hidden="true">
        {done.cards.map((card) => (
          <i key={card.id} className="screens-deck-seg-bar" data-state="done" />
        ))}
      </div>

      {showHead && (
        <div className="screens-deck-head">
          <span className="screens-deck-file">
            <Glyph name="layers" size={14} />
            <span className="screens-deck-file-name">
              <b>{fileTitle}</b>
            </span>
          </span>
          {place === "window" && onClose ? (
            <Tooltip label="Close review">
              <Button
                size="xs"
                variant="ghost"
                aria-label="Close review"
                icon={<Icon name="close" />}
                onClick={onClose}
              />
            </Tooltip>
          ) : (
            onOpen && (
              <Tooltip label={`Open ${fileTitle} in Screens`}>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Open ${fileTitle} in Screens`}
                  icon={<Icon name="ownWindow" />}
                  onClick={onOpen}
                />
              </Tooltip>
            )
          )}
        </div>
      )}

      <h2 className="screens-deck-title">{counts.headline}</h2>

      <ul className="screens-deck-summary">
        {done.answers.map((answer) => {
          const title = titleById.get(answer.card) ?? answer.card;
          const iconName =
            answer.verdict === "keep" ? "check" : answer.verdict === "almost" ? "pencil" : "close";
          return (
            <li
              key={answer.card}
              className="screens-deck-summary-row"
              data-verdict={answer.verdict}
            >
              <span className="screens-deck-badge" data-verdict={answer.verdict} aria-hidden="true">
                <Icon name={iconName} />
              </span>
              <div className="screens-deck-summary-body">
                <span className="screens-deck-summary-verdict">
                  {verdictLabel(answer.verdict, done.told)}
                </span>
                <span className="screens-deck-summary-title">{title}</span>
                {answer.words && <p className="screens-deck-summary-comment">{answer.words}</p>}
              </div>
            </li>
          );
        })}
      </ul>

      {done.told === "failed" && feedbackText && (
        <div className="screens-deck-tell-failed">
          <ProblemNotice problem={{ message: tellFailedCopy(done.by) }} />
          <div className="screens-deck-copy-box">
            <pre className="screens-deck-copy-text">{feedbackText}</pre>
            <CopyButton text={feedbackText} label="Copy feedback" />
          </div>
        </div>
      )}

      {undoProblem && <ProblemNotice problem={{ message: undoProblem }} />}

      <div className="screens-deck-done-foot">
        <span className="screens-deck-done-status">{footerCopy}</span>
        <span className="screens-deck-done-acts">
          {onReviewRemaining && (
            <Button size="sm" onClick={onReviewRemaining}>
              Review remaining
            </Button>
          )}
          {canUndo && (
            <Button size="sm" busy={undoBusy} onClick={onUndo}>
              Undo
            </Button>
          )}
          {paged && onClose && (
            <WindowDock label="Review complete" lead={{ label: "Done", onSelect: onClose }} />
          )}
          {!paged && place === "window" && onClose && (
            <Button size="sm" variant="primary" onClick={onClose}>
              Done
            </Button>
          )}
        </span>
      </div>
    </section>
  );
}
