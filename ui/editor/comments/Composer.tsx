// The words of a new note or a reply: one field, Enter to send (Shift+Enter for a new line).
import { Button, TextAreaField, useInHand } from "@matter/ui";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useState } from "react";
import { sendDraft, useDraft, useSending, writeDraft } from "../../drafts.js";

type Props = {
  /** Where the hand keeps its words until they are sent or cancelled (`../../drafts.ts`). */
  readonly draft: string;
  readonly label: string;
  readonly placeholder: string;
  /** What it says on the send button. */
  readonly send: string;
  /** Whether the field takes the focus as it shows (a note just pointed at). */
  readonly autoFocus?: boolean;
  /** Sends the words; answers the words that say why it didn't, if it didn't. */
  readonly onSend: (words: string) => Promise<string | undefined>;
  readonly onCancel?: () => void;
};

export function Composer({
  label,
  placeholder,
  send,
  autoFocus,
  onSend,
  onCancel,
  ...props
}: Props) {
  // At the desk its words are the field's own, and go with it.
  const own = useId();
  const draft = useInHand() ? props.draft : own;
  useEffect(() => () => writeDraft(own, undefined), [own]);
  const words = useDraft(draft) ?? "";
  const sending = useSending(draft);
  const [problem, setProblem] = useState<string>();

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (words.trim() && !sending) setProblem(await sendDraft(draft, onSend));
  };
  const cancel =
    onCancel &&
    (() => {
      writeDraft(draft, undefined);
      onCancel();
    });
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && cancel) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };

  return (
    <form className="screens-composer" onSubmit={submit}>
      <TextAreaField
        aria-label={label}
        placeholder={placeholder}
        value={words}
        rows={2}
        noResize
        autoFocus={autoFocus}
        onChange={(event) => writeDraft(draft, event.target.value)}
        onKeyDown={keys}
      />
      {problem && (
        <p className="screens-composer-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="screens-composer-acts">
        {cancel && (
          <Button size="sm" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button size="sm" type="submit" variant="primary" disabled={!words.trim() || sending}>
          {send}
        </Button>
      </div>
    </form>
  );
}
