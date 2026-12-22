// The player bar's journey controls: Record (Stop while recording) and the journeys panel.
import { Button, Tooltip } from "@matter/ui";
import { Glyph } from "../../editor/glyph.js";

export function JourneyControls({
  joined,
  recording,
  open,
  onRecord,
  onStop,
  onToggle,
}: {
  /** Drawn right after another act of the group (Comment): no rule between them. */
  joined?: boolean;
  recording: boolean;
  open: boolean;
  onRecord: () => void;
  onStop: () => void;
  onToggle: () => void;
}) {
  return (
    <>
      {!joined && <span className="screens-player-rule" />}
      {recording ? (
        <Button
          className="screens-player-record"
          data-recording=""
          icon={<span className="screens-journeys-dot" aria-hidden="true" />}
          onClick={onStop}
        >
          Stop recording
        </Button>
      ) : (
        <Button
          className="screens-player-record"
          icon={<Glyph name="circle-dot" />}
          onClick={onRecord}
        >
          Record
        </Button>
      )}
      <Tooltip label={open ? "Hide journeys" : "Journeys"}>
        <Button
          className="screens-player-journeys"
          icon={<Glyph name="list-checks" />}
          aria-label="Journeys"
          aria-pressed={open}
          active={open}
          onClick={onToggle}
        />
      </Tooltip>
    </>
  );
}
