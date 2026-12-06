// Share for review: the file as it stands becomes a Version anyone on a device paired with
// this Matter can play and comment on, by name in Matter's search. Nothing new listens.
import { useCall, useOpen } from "@matter/sdk/window";
import { Button, ModalBackdrop, ModalPanel, ProblemNotice, relativeTime, useNow } from "@matter/ui";
import { Notes } from "../../../src/service.js";
import type { views } from "../../views.js";
import { useNotes } from "./useNotes.js";

type Props = {
  readonly file: string;
  readonly title: string;
  /** The file's revision now. */
  readonly rev: number;
  readonly onClose: () => void;
};

export function ShareReview({ file, title, rev, onClose }: Props) {
  const { review } = useNotes(file);
  const share = useCall(Notes.share);
  const unshare = useCall(Notes.unshare);
  const open = useOpen<typeof views>();
  const now = useNow();
  const behind = review !== null && review.rev < rev;
  const busy = share.busy || unshare.busy;

  const shareNow = async () => {
    const done = await share.run({ file });
    if (!done.ok) return;
    open("review", { at: file });
    onClose();
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel aria-label="Share for review" width="narrow">
        <div className="screens-dialog">
          <h2>Share for review</h2>
          {review ? (
            <p className="screens-share-line">
              Version {review.rev} is shared, since {relativeTime(review.at, now)}.
              {behind && " You've changed the file since."}
            </p>
          ) : (
            <p className="screens-share-line">
              Pins the file as it stands. People play it and pin notes; nobody edits it.
            </p>
          )}
          <p className="screens-share-line screens-share-quiet">
            On a phone paired with this Matter, search for “Review {title}”.
          </p>
          <ProblemNotice problem={share.problem ?? unshare.problem} />
          <div className="screens-dialog-actions">
            {!review && <Button onClick={onClose}>Cancel</Button>}
            {review && (
              <Button
                disabled={busy}
                onClick={async () => {
                  if ((await unshare.run({ file })).ok) onClose();
                }}
              >
                Stop sharing
              </Button>
            )}
            {review && !behind ? (
              <Button
                variant="primary"
                onClick={() => {
                  open("review", { at: file });
                  onClose();
                }}
              >
                Open review
              </Button>
            ) : (
              <Button variant="primary" disabled={busy} onClick={shareNow}>
                {review ? "Share the latest" : "Share"}
              </Button>
            )}
          </div>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
