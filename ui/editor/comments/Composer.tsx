// The words of a new note or a reply: one field, Enter to send (Shift+Enter for a new line).
import { Button, TextAreaField } from "@matter/ui";
import { type FormEvent, type KeyboardEvent, useState } from "react";

type Props = {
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

export function Composer({ label, placeholder, send, autoFocus, onSend, onCancel }: Props) {
  const [words, setWords] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = words.trim();
    if (!text || sending) return;
    setSending(true);
    const failed = await onSend(text);
    setSending(false);
    setProblem(failed);
    if (!failed) setWords("");
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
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
        onChange={(event) => setWords(event.target.value)}
        onKeyDown={keys}
      />
      {problem && (
        <p className="screens-composer-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="screens-composer-acts">
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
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
