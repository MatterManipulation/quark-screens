// One line under the library's head about the last Save a copy or Open a copy: working, where
// it went (with Show in folder), or what went wrong.
import type { QuarkClient } from "@matter/sdk/window";
import { Button, Icon, ListState, ProblemNotice, Tooltip } from "@matter/ui";
import type { CarryNotice } from "./useLibraryCarry.js";

export function LibraryNotice({
  notice,
  client,
  onDismiss,
}: {
  notice: CarryNotice | undefined;
  client: QuarkClient;
  onDismiss: () => void;
}) {
  if (!notice) return null;
  if (notice.kind === "busy")
    return (
      <ListState tone="loading" className="screens-library-notice" role="status">
        {notice.words}
      </ListState>
    );
  return (
    <div className="screens-library-notice" role="status" data-kind={notice.kind}>
      {notice.kind === "saved" ? (
        <div className="screens-library-saved">
          <span className="screens-library-saved-words">{notice.words}</span>
          <Button size="sm" onClick={() => void client.showInFolder(notice.path)}>
            Show in folder
          </Button>
        </div>
      ) : (
        <ProblemNotice problem={notice.problem} />
      )}
      <Tooltip label="Dismiss">
        <Button
          size="xs"
          icon={<Icon name="close" />}
          aria-label="Dismiss"
          className="screens-library-dismiss"
          onClick={onDismiss}
        />
      </Tooltip>
    </div>
  );
}
