// Naming a recorded path before it is kept as a journey.
import { Button, ModalBackdrop, ModalPanel, ProblemNotice, TextField } from "@matter/ui";
import { useState } from "react";
import { limits } from "../../../src/model/types.js";

export function NameJourney({
  suggested,
  problem,
  onSave,
  onClose,
}: {
  /** A first name, picked so typing replaces it. */
  suggested: string;
  /** Why the last save was refused, if it was. */
  problem: string | undefined;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(suggested);
  const clean = name.trim();
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel
        as="form"
        aria-labelledby="screens-name-journey"
        width="narrow"
        className="screens-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (clean) onSave(clean);
        }}
      >
        <h2 id="screens-name-journey">Save the journey</h2>
        <TextField
          aria-label="Journey name"
          placeholder="Fail, retry, home"
          value={name}
          maxLength={limits.name}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setName(event.target.value)}
        />
        <ProblemNotice problem={problem ? { message: problem } : undefined} />
        <div className="screens-dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!clean}>
            Save
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
