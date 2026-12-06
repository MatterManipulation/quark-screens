// A name asked for in one small dialog: a new file's ("Untitled", selected, so typing
// replaces it) or a file's new name (its old one selected). Enter confirms.
import { Button, ModalBackdrop, ModalPanel, ProblemNotice, TextField } from "@matter/ui";
import { useState } from "react";

type Props = {
  readonly title: string;
  readonly label: string;
  readonly action: string;
  readonly name: string;
  readonly busy?: boolean;
  readonly problem: Parameters<typeof ProblemNotice>[0]["problem"];
  readonly onCancel: () => void;
  readonly onDone: (name: string) => void;
};

export function NameDialog({ title, label, action, name, busy, problem, onCancel, onDone }: Props) {
  const [value, setValue] = useState(name);
  const done = () => {
    if (value.trim() && !busy) onDone(value.trim());
  };
  return (
    <ModalBackdrop onClose={onCancel}>
      <ModalPanel aria-label={title} width="narrow">
        <form
          className="screens-dialog"
          onSubmit={(event) => {
            event.preventDefault();
            done();
          }}
        >
          <h2>{title}</h2>
          <TextField
            aria-label={label}
            value={value}
            maxLength={120}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              done();
            }}
          />
          <ProblemNotice problem={problem} />
          <div className="screens-dialog-actions">
            <Button onClick={onCancel}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!value.trim() || busy}>
              {action}
            </Button>
          </div>
        </form>
      </ModalPanel>
    </ModalBackdrop>
  );
}
