// Deleted: files waiting to be restored or deleted for good, under the list like Archived.
// Restore brings a file back and opens it; Delete for good asks first and says a safety copy
// keeps it a while.
import { useCall } from "@matter/sdk/window";
import { ConfirmModal, ProblemNotice, useNow } from "@matter/ui";
import { useState } from "react";
import { SAFETY_DAYS } from "../../src/archive/keep.js";
import { type DeletedSummary, Library } from "../../src/service.js";
import { Glyph } from "./glyph.js";
import { deletedWords } from "./library-words.js";
import { RowMenu } from "./RowMenu.js";

export function LibraryDeleted({
  trash,
  away = false,
  own = true,
  onRestored,
}: {
  trash: readonly DeletedSummary[];
  away?: boolean;
  own?: boolean;
  onRestored: (id: string, startedOwn: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [purging, setPurging] = useState<DeletedSummary>();
  const restore = useCall(Library.restoreFile);
  const purge = useCall(Library.purge);
  const now = useNow();
  if (trash.length === 0) return null;
  return (
    <div className="screens-archived screens-deleted">
      <button
        type="button"
        className="screens-archived-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Glyph name="chevron-right" size={12} className={open ? "screens-turned" : undefined} />
        Deleted
      </button>
      {open && (
        <ul className="screens-files">
          {trash.map((file) => (
            <li key={file.id} className="screens-file">
              <div className="screens-row screens-file-row screens-deleted-row">
                <div className="screens-deleted-words">
                  <span className="screens-row-title">{file.title}</span>
                  <span className="screens-row-meta">{deletedWords(file.deleted, now)}</span>
                </div>
                {!away && (
                  <RowMenu
                    label={`Actions for ${file.title}`}
                    name={file.title}
                    groups={[
                      [
                        {
                          label: "Restore",
                          icon: "undo",
                          onSelect: async () => {
                            if (away) return;
                            const startedOwn = own;
                            const result = await restore.run({ file: file.id });
                            if (result.ok) onRestored(file.id, startedOwn);
                          },
                        },
                      ],
                      [
                        {
                          label: "Delete for good…",
                          icon: "delete",
                          danger: true,
                          onSelect: () => setPurging(file),
                        },
                      ],
                    ]}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ProblemNotice problem={restore.problem ?? purge.problem} />
      {purging && !away && (
        <ConfirmModal
          title={`Delete ${purging.title} for good?`}
          body={`Its screens, Versions and notes go. A safety copy keeps it for ${SAFETY_DAYS} days.`}
          confirmLabel="Delete for good"
          destructive
          cancelDisabled={purge.busy}
          confirmDisabled={purge.busy}
          onCancel={() => setPurging(undefined)}
          onConfirm={async () => {
            const result = await purge.run({ file: purging.id });
            if (result.ok || result.problem) setPurging(undefined);
          }}
        />
      )}
    </div>
  );
}
