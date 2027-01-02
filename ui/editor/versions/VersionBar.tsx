// The quiet line over the board while a saved Version shows there in the file's place: which
// Version, that it is read only, and the two ways on: Restore this version, or Back to now.
import { useCall } from "@matter/sdk/window";
import {
  Button,
  Icon,
  ProblemNotice,
  Tooltip,
  useEscapeToClose,
  useInHand,
  WindowDock,
} from "@matter/ui";
import { useLayoutEffect, useRef } from "react";
import { Library } from "../../../src/service.js";
import type { VersionView } from "./useVersionView.js";
import { versionOnBoard } from "./words.js";

type Props = {
  readonly file: string;
  readonly view: VersionView;
  /** A phone, where the list is a sheet put away: brings it back. There, Back to now and
   * Restore end Versions, so the sheet's toggle is the design panel's again. */
  readonly onList?: () => void;
  /** In the hand another page stands over this one, and Back is that page's. */
  readonly covered?: boolean;
  /** Restored: the file is that Version again, as one new revision. */
  readonly onRestored: (rev: number) => void;
};

export function VersionBar({ file, view, onList, covered = false, onRestored }: Props) {
  const done = onList ? view.close : view.back;
  const restore = useCall(Library.restore);
  const bar = useBarHeight();
  const inHand = useInHand();
  const rev = view.showing;
  useEscapeToClose(done, inHand && rev !== undefined && !covered);
  if (rev === undefined) return null;
  const line = view.facts
    ? versionOnBoard(view.facts)
    : `Version ${view.board?.rev ?? rev} · read only`;
  const restoreIt = async () => {
    const restored = await restore.run({ file, rev, base: view.nowRev });
    if (!restored.ok) return;
    done();
    onRestored(rev);
  };
  if (inHand)
    return (
      <section ref={bar} className="screens-version-bar" aria-label="Version on show">
        <p className="screens-version-bar-line">{line}</p>
        <ProblemNotice problem={restore.problem} />
        <WindowDock
          label="Version"
          lead={{
            label: "Restore this version",
            icon: "history",
            busy: restore.busy,
            disabled: view.doc.kind !== "ready",
            onSelect: () => void restoreIt(),
          }}
        />
      </section>
    );
  return (
    <section ref={bar} className="screens-version-bar" aria-label="Version on the board">
      <p className="screens-version-bar-line">{line}</p>
      <ProblemNotice problem={restore.problem} />
      <div className="screens-version-bar-acts">
        {onList && (
          <Tooltip label="Other Versions">
            <Button
              size="sm"
              variant="ghost"
              icon={<Icon name="history" />}
              aria-label="Other Versions"
              onClick={onList}
            />
          </Tooltip>
        )}
        <Button size="sm" variant="ghost" onClick={done}>
          Back to now
        </Button>
        <Button
          size="sm"
          variant="primary"
          busy={restore.busy}
          disabled={view.doc.kind !== "ready"}
          onClick={restoreIt}
        >
          Restore this version
        </Button>
      </div>
    </section>
  );
}

/** The bar's height on its stage, so a phone's one screen fits below it. */
function useBarHeight() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const stage = element?.parentElement;
    if (!element || !stage) return;
    const set = () => stage.style.setProperty("--screens-bar-h", `${element.offsetHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(element);
    return () => {
      watch.disconnect();
      stage.style.removeProperty("--screens-bar-h");
    };
  });
  return ref;
}
