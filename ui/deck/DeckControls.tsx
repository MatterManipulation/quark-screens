// Comment box + Not this / Almost / Keep buttons.
// Subscribes directly to the shared draft store so keystrokes sync across chat card, pane and
// window without re-rendering the deck or its art (Decision 11).
import { Button, Icon, TextField } from "@matter/ui";
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { CardAnswer } from "../../src/service.js";
import { validateAnswer } from "./state.js";
import { getDeckDraft, subscribeDeckDraft } from "./store.js";

export type DeckControlsHandle = {
  /** Validate and submit a verdict (used by arrow-key shortcuts as well as button clicks). */
  readonly submit: (verdict: CardAnswer["verdict"]) => void;
};

type Props = {
  readonly ref?: Ref<DeckControlsHandle>;
  readonly fileId: string;
  readonly deckKey: string;
  readonly cardId: string;
  /** Saved comment from a prior verdict on this card, used when no draft has been typed yet. */
  readonly savedWords?: string;
  readonly currentVerdict?: CardAnswer["verdict"];
  readonly wide?: boolean;
  readonly busy: boolean;
  readonly onDraft: (cardId: string, text: string) => void;
  readonly onAnswer: (verdict: CardAnswer["verdict"], words?: string) => void;
};

export function DeckControls({
  ref,
  fileId,
  deckKey,
  cardId,
  savedWords,
  currentVerdict,
  wide = false,
  busy,
  onDraft,
  onAnswer,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [needWords, setNeedWords] = useState(false);

  const subscribe = useCallback(
    (listener: () => void) => subscribeDeckDraft(fileId, listener),
    [fileId],
  );
  const getSnapshot = useCallback(
    () => getDeckDraft(fileId, deckKey, cardId),
    [fileId, deckKey, cardId],
  );
  const draft = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const text = draft !== undefined ? draft : (savedWords ?? "");

  // Clear invalid state when navigating to another card or once text is typed anywhere.
  useEffect(() => {
    setNeedWords(false);
  }, [cardId]);

  useEffect(() => {
    if (needWords && text.trim()) setNeedWords(false);
  }, [needWords, text]);

  const submit = useCallback(
    (verdict: CardAnswer["verdict"]) => {
      if (busy) return;
      const checked = validateAnswer(verdict, text);
      if (!checked.ok) {
        setNeedWords(true);
        inputRef.current?.focus();
        return;
      }
      setNeedWords(false);
      onAnswer(verdict, checked.words);
    },
    [busy, text, onAnswer],
  );

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  return (
    <div className="screens-deck-foot">
      <div className="screens-deck-note-wrap">
        <TextField
          ref={inputRef}
          className="screens-deck-note"
          aria-label="Add a comment"
          placeholder={
            needWords
              ? "Say what to change for Almost"
              : wide
                ? "Comment…"
                : "Add a comment (optional)"
          }
          invalid={needWords}
          maxLength={600}
          value={text}
          onChange={(event) => {
            onDraft(cardId, event.target.value);
          }}
        />
      </div>
      <div className="screens-deck-acts">
        <Button
          className="screens-deck-btn"
          active={currentVerdict === "drop"}
          aria-pressed={currentVerdict === "drop"}
          aria-keyshortcuts="ArrowLeft"
          disabled={busy}
          icon={wide ? undefined : <Icon name="close" />}
          onClick={() => submit("drop")}
        >
          <span>Not this</span>
          <span className="screens-deck-kbd" aria-hidden="true">
            ←
          </span>
        </Button>
        <Button
          className="screens-deck-btn"
          active={currentVerdict === "almost"}
          aria-pressed={currentVerdict === "almost"}
          aria-keyshortcuts="ArrowUp"
          disabled={busy}
          icon={wide ? undefined : <Icon name="pencil" />}
          onClick={() => submit("almost")}
        >
          <span>Almost</span>
          <span className="screens-deck-kbd" aria-hidden="true">
            ↑
          </span>
        </Button>
        <Button
          variant="primary"
          className="screens-deck-btn screens-deck-btn-keep"
          active={currentVerdict === "keep"}
          aria-pressed={currentVerdict === "keep"}
          aria-keyshortcuts="ArrowRight"
          busy={busy}
          icon={wide ? undefined : <Icon name="check" />}
          onClick={() => submit("keep")}
        >
          <span>Keep</span>
          <span className="screens-deck-kbd" aria-hidden="true">
            →
          </span>
        </Button>
      </div>
    </div>
  );
}
