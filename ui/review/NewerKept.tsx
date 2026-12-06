// The review's line about a newer Version kept since it was shared, with the act that shows it.
import { Button, ProblemNotice, useCompact } from "@matter/ui";

/** One quiet line above the player, never over the design: a newer Version was kept since the
 * review was shared. On a phone it says so in a few words, on one line. */
export function NewerKept(props: {
  readonly busy: boolean;
  readonly problem: Parameters<typeof ProblemNotice>[0]["problem"];
  readonly onShow: () => void;
}) {
  const compact = useCompact();
  return (
    <div className="screens-review-newer" role="status">
      <span className="screens-review-newer-words">
        {compact ? "Newer version kept" : "A newer version was kept since this was shared."}
      </span>
      {compact && <span aria-hidden="true">·</span>}
      <Button size="sm" variant="ghost" busy={props.busy} onClick={props.onShow}>
        {compact ? "Show it" : "Show the newest"}
      </Button>
      <ProblemNotice problem={props.problem} />
    </div>
  );
}
