// Link Library dialog: pick another .screens file on this computer (ranked by components > 0
// first, scratch files hidden behind search), review/edit the lowercase kit ID, and link it.
import { useCall } from "@matter/sdk/window";
import {
  Button,
  ModalBackdrop,
  ModalPanel,
  ProblemNotice,
  SearchField,
  TextField,
} from "@matter/ui";
import { useEffect, useMemo, useState } from "react";
import type { DesignFile } from "../../../src/model/types.js";
import { type FileSummary, Library } from "../../../src/service.js";
import {
  deriveKitId,
  kitIdProblem,
  type LibraryCandidate,
  rankLibraryCandidates,
} from "./model.js";

type Props = {
  readonly fileId: string;
  readonly rev: number;
  readonly doc: DesignFile;
  readonly files: readonly FileSummary[];
  readonly saved: boolean;
  readonly onCancel: () => void;
  readonly onLinked: (title: string, kit: string, version: number) => void;
};

const countWord = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function LinkLibraryDialog({ fileId, rev, doc, files, saved, onCancel, onLinked }: Props) {
  const link = useCall(Library.linkLibrary);
  const [query, setQuery] = useState("");
  const { visible, hiddenCount } = useMemo(
    () => rankLibraryCandidates(files, fileId, query, doc.libraries),
    [files, fileId, query, doc.libraries],
  );
  const [pickedId, setPickedId] = useState<string | undefined>(() => visible[0]?.id);
  const picked = useMemo(
    () => visible.find((file) => file.id === pickedId) ?? visible[0],
    [visible, pickedId],
  );
  const defaultKitFor = (candidate: LibraryCandidate | undefined) =>
    candidate ? (candidate.linkedKit ?? deriveKitId(candidate.title, doc.libraries)) : "";
  const [kit, setKit] = useState(() => defaultKitFor(picked));
  const [kitEdited, setKitEdited] = useState(false);

  useEffect(() => {
    if (!picked) return;
    if (!kitEdited) setKit(picked.linkedKit ?? deriveKitId(picked.title, doc.libraries));
  }, [picked, kitEdited, doc.libraries]);

  const trimmedKit = kit.trim();
  const duplicateProblem =
    picked?.linkedKit && trimmedKit !== picked.linkedKit
      ? `Already linked as ${picked.linkedKit}. Keep ${picked.linkedKit} to update that link.`
      : undefined;
  const idProblem = picked ? (kitIdProblem(trimmedKit) ?? duplicateProblem) : undefined;
  const updatingExisting = Boolean(picked?.linkedKit && trimmedKit === picked.linkedKit);
  const replacing =
    !updatingExisting && trimmedKit && doc.libraries && Object.hasOwn(doc.libraries, trimmedKit)
      ? doc.libraries[trimmedKit]
      : undefined;

  const canSubmit = Boolean(picked && !idProblem && saved && !link.busy);

  const submit = async () => {
    if (!picked || !canSubmit) return;
    const answer = await link.run({
      file: fileId,
      base: rev,
      id: trimmedKit,
      from: picked.id,
    });
    if (answer.ok) {
      onLinked(picked.title, trimmedKit, answer.value.version);
    }
  };

  return (
    <ModalBackdrop onClose={onCancel}>
      <ModalPanel aria-label="Link library" width="medium">
        <form
          className="screens-link-dialog"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h2>Link library</h2>
          <SearchField
            label="Search design files to link"
            placeholder="Search files on this computer"
            value={query}
            onValue={setQuery}
          />
          {visible.length === 0 ? (
            <p className="screens-link-empty">
              {query.trim()
                ? `No files match “${query.trim()}”.`
                : hiddenCount > 0
                  ? `No files with components yet. Search above to link from ${countWord(hiddenCount, "another file", `${hiddenCount} other files`)}.`
                  : "No other design files on this computer yet."}
            </p>
          ) : (
            <div className="screens-link-list" role="listbox" aria-label="Design files">
              {visible.map((file) => {
                const selected = file.id === picked?.id;
                const version = file.latestSavedRev ?? file.rev;
                return (
                  <button
                    key={file.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="screens-link-item"
                    onClick={() => {
                      setPickedId(file.id);
                      setKitEdited(false);
                      setKit(defaultKitFor(file));
                    }}
                  >
                    <span className="screens-link-item-words">
                      <span className="screens-link-item-title">{file.title}</span>
                      <span className="screens-link-item-meta">
                        {countWord(file.components, "component", "components")} ·{" "}
                        {countWord(file.tokens, "token", "tokens")} · v{version}
                      </span>
                    </span>
                    {file.linkedKit && (
                      <span className="screens-comp-card-badge">
                        Already linked as {file.linkedKit}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {hiddenCount > 0 && visible.length > 0 && (
            <p className="screens-link-kit-hint">
              Hiding {countWord(hiddenCount, "file", "files")} without components — search to show
              them.
            </p>
          )}
          {picked && (
            <div className="screens-link-kit">
              <label htmlFor="screens-link-kit-input" className="screens-link-kit-label">
                Library ID
              </label>
              <TextField
                id="screens-link-kit-input"
                size="sm"
                mono
                maxLength={32}
                value={kit}
                onChange={(event) => {
                  setKitEdited(true);
                  setKit(event.target.value);
                }}
              />
              {idProblem ? (
                <p className="screens-link-kit-error" role="alert">
                  {idProblem}
                </p>
              ) : updatingExisting && picked.linkedKit ? (
                <p className="screens-link-kit-hint">
                  Already linked as <code>{picked.linkedKit}</code>. Updating refreshes it to v
                  {picked.latestSavedRev ?? picked.rev}.
                </p>
              ) : replacing ? (
                <p className="screens-link-kit-hint">
                  Replaces the existing “{replacing.title}” link ({trimmedKit}).
                </p>
              ) : (
                <p className="screens-link-kit-hint">
                  Components appear as <code>{trimmedKit}.&lt;id&gt;</code>; tokens merge beneath
                  local overrides.
                </p>
              )}
            </div>
          )}
          <ProblemNotice problem={link.problem} />
          <div className="screens-dialog-actions">
            <Button onClick={onCancel}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              busy={link.busy}
              disabled={!canSubmit}
              title={!saved ? "Saving your last change first" : undefined}
            >
              {updatingExisting && picked?.linkedKit
                ? `Update ${picked.linkedKit}`
                : "Link library"}
            </Button>
          </div>
        </form>
      </ModalPanel>
    </ModalBackdrop>
  );
}
