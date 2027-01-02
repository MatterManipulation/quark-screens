// What a design's page offers in the hand: Try it in the bar, Comment as the head's one glyph,
// and everything else in its "…". While commenting, the bar says what a tap does, and ends it.
import {
  type IconName,
  type MenuAction,
  type MenuGroups,
  useEscapeToClose,
  WindowActions,
  WindowDock,
  type WindowLead,
} from "@matter/ui";

type Act = MenuAction<{ readonly icon: IconName }>;

export function PhoneActs({
  tryIt,
  waiting,
  still,
  commenting,
  covered,
  onComment,
  undo,
  more,
}: {
  readonly tryIt: WindowLead;
  /** A change waits: its own acts have the bar, and Try it leads the "…". */
  readonly waiting: boolean;
  /** Nothing to try or point at now: a Version on show, the components, a review. */
  readonly still: boolean;
  readonly commenting: boolean;
  /** The page beside covers this one, and Back is that page's. */
  readonly covered: boolean;
  readonly onComment: () => void;
  readonly undo: Act | undefined;
  readonly more: MenuGroups;
}) {
  useEscapeToClose(onComment, commenting && !covered);
  const comment = {
    label: commenting ? "Stop commenting" : "Comment",
    icon: "conversation" as const,
    pressed: commenting,
    onSelect: onComment,
  };
  return (
    <>
      <WindowActions
        {...(waiting && !commenting && !still && { lead: tryIt })}
        {...(still ? {} : { actions: undo ? [comment, undo] : [comment] })}
        more={more}
      />
      {still ? null : commenting ? (
        <WindowDock label="Commenting" lead={{ label: "Done", icon: "check", onSelect: onComment }}>
          <span>Tap a part to pin a note</span>
        </WindowDock>
      ) : (
        !waiting && <WindowDock label="Design" lead={tryIt} />
      )}
    </>
  );
}
