// Save a version: the file as it stands, named by an optional note, kept in its Versions as
// an agent's save_version keeps one. The open file's own edits land first, so it holds them.
import { useCall } from "@matter/sdk/window";
import { Button, ModalBackdrop, ModalPanel, ProblemNotice, TextField } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import { Library } from "../../src/service.js";
import type { SaveState } from "./useDesign.js";

export function SaveVersionDialog({
  file,
  edits,
  onClose,
}: {
  file: string;
  /** How the window's own edits of this file stand, where it is the open one. */
  edits: SaveState | undefined;
  onClose: () => void;
}) {
  const save = useCall(Library.saveVersion);
  const [note, setNote] = useState("");
  // Asked while edits were still on their way: it saves once they have landed, and not at
  // all over an edit that couldn't be saved.
  const [asked, setAsked] = useState(false);
  const [unsaved, setUnsaved] = useState<string | undefined>();
  const send = useRef<() => Promise<void>>(async () => {});
  send.current = async () => {
    const clean = [...note.trim()].slice(0, 200).join("");
    const result = await save.run({ file, ...(clean && { note: clean }) });
    if (result.ok) onClose();
  };
  const kind = edits?.kind ?? "saved";
  useEffect(() => {
    if (!asked || kind === "saving") return;
    setAsked(false);
    if (kind === "failed")
      setUnsaved("Your latest change isn't saved, so the version would miss it.");
    else void send.current();
  }, [asked, kind]);
  const busy = asked || save.busy;
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel
        as="form"
        aria-labelledby="screens-save-version"
        width="narrow"
        className="screens-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setUnsaved(undefined);
          setAsked(true);
        }}
      >
        <h2 id="screens-save-version">Save a version</h2>
        <TextField
          aria-label="Note"
          placeholder="Note (optional)"
          value={note}
          maxLength={200}
          autoFocus
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
        />
        <ProblemNotice problem={unsaved ? { message: unsaved } : save.problem} />
        <div className="screens-dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
