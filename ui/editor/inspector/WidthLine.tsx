// While a screen is edited at another width: a quiet line naming where changes land,
// with the way back to the screen's own width.
import { Button } from "@matter/ui";
import { Glyph } from "../glyph.js";

export type WidthEdit = {
  /** "Desk · 1280" */
  readonly label: string;
  /** The breakpoint edits write to; none when no breakpoint covers this width. */
  readonly at?: string;
  readonly onBase: () => void;
};

export function WidthLine({ edit }: { edit: WidthEdit }) {
  const name = edit.label.split(" · ")[0] ?? edit.label;
  return (
    <div className="screens-insp-width">
      <div className="screens-insp-state" role="status">
        <Glyph name="monitor-smartphone" size={12} />
        <span className="screens-insp-state-words">
          {edit.at ? (
            <>
              Editing <strong>{name}</strong> and up
            </>
          ) : (
            <>
              <strong>{edit.label}</strong> has no breakpoint; changes apply at every width
            </>
          )}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="screens-insp-text-button"
          onClick={edit.onBase}
        >
          Edit base
        </Button>
      </div>
    </div>
  );
}
