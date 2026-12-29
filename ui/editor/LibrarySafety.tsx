// Restore from a safety copy: the copies Screens made, newest first, each opening to the files
// it holds; Bring back makes the picked file a new file beside the others and opens it.
import { useCall, useRead } from "@matter/sdk/window";
import { Button, ListState, ModalBackdrop, ModalPanel, ProblemNotice, useNow } from "@matter/ui";
import { useState } from "react";
import { SAFETY_DAYS } from "../../src/archive/keep.js";
import { Library, type SafetyCopy } from "../../src/service.js";
import { Glyph } from "./glyph.js";
import { deletedWords, reasonWords, whenWords } from "./library-words.js";

const useBring = () => useCall(Library.restoreCopy);

function CopyFiles({
  copy,
  bring,
  onBack,
}: {
  copy: SafetyCopy;
  bring: ReturnType<typeof useBring>;
  onBack: (id: string) => void;
}) {
  const [bringing, setBringing] = useState<string>();
  const now = useNow();
  return (
    <div className="screens-safety-files">
      {copy.files.length === 0 ? (
        <ListState tone="muted">This copy holds no files.</ListState>
      ) : (
        <ul>
          {copy.files.map((file) => (
            <li key={file.id} className="screens-safety-file">
              <span className="screens-safety-file-words">
                <span className="screens-row-title">{file.title}</span>
                {file.deleted !== undefined && (
                  <span className="screens-row-meta">{deletedWords(file.deleted, now)}</span>
                )}
              </span>
              <Button
                size="sm"
                busy={bring.busy && bringing === file.id}
                disabled={bring.busy}
                onClick={async () => {
                  setBringing(file.id);
                  const result = await bring.run({ copy: copy.name, file: file.id });
                  if (result.ok) onBack(result.value.id);
                }}
              >
                Bring back
              </Button>
            </li>
          ))}
        </ul>
      )}
      {bring.busy && (
        <p className="screens-row-meta">
          A file with many Versions takes a few minutes. Closing this stops it.
        </p>
      )}
      <ProblemNotice problem={bring.problem} />
    </div>
  );
}

export function LibrarySafety({
  onClose,
  onBack,
}: {
  onClose: () => void;
  onBack: (id: string) => void;
}) {
  const copies = useRead(Library.safetyCopies);
  const [open, setOpen] = useState<string>();
  const bring = useBring();
  const now = useNow();
  const list = copies.kind === "ready" ? copies.value.copies : [];
  return (
    <ModalBackdrop onClose={onClose} dismissible={!bring.busy}>
      <ModalPanel
        aria-labelledby="screens-safety-title"
        width="medium"
        className="screens-dialog screens-safety"
      >
        <div className="screens-safety-head">
          <h2 id="screens-safety-title">Restore from a safety copy</h2>
          <p className="screens-safety-lead">
            Copies Screens keeps for {SAFETY_DAYS} days. A file you bring back is added as a new
            file.
          </p>
        </div>
        <div className="screens-safety-body">
          {copies.kind === "failed" ? (
            <ProblemNotice problem={copies.problem} />
          ) : copies.kind !== "ready" ? (
            <ListState tone="loading">Finding safety copies…</ListState>
          ) : list.length === 0 ? (
            <ListState tone="muted">
              No safety copies yet. The first is made within the hour.
            </ListState>
          ) : (
            <ul className="screens-safety-copies">
              {list.map((copy) => {
                const shown = open === copy.name;
                return (
                  <li
                    key={copy.name}
                    className="screens-safety-copy"
                    data-open={shown || undefined}
                  >
                    <button
                      type="button"
                      className="screens-safety-pick"
                      aria-expanded={shown}
                      disabled={bring.busy}
                      onClick={() => setOpen(shown ? undefined : copy.name)}
                    >
                      <Glyph
                        name="chevron-right"
                        size={12}
                        className={shown ? "screens-turned" : undefined}
                      />
                      <span className="screens-safety-when">{whenWords(copy.at, now)}</span>
                      <span className="screens-safety-why">{reasonWords(copy)}</span>
                    </button>
                    {shown && <CopyFiles copy={copy} bring={bring} onBack={onBack} />}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="screens-dialog-actions">
          <Button onClick={onClose}>Close</Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
