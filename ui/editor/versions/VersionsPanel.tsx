// Versions beside the work: every saved Version of the open file, newest first, in the end
// panel (a sheet on a phone). Picking one shows it on the board, read only; the bar over the
// board restores it or goes back to now. Nothing here edits a Version.
import { Button, Icon, ListState, relativeTime, Tooltip, useInHand, useNow } from "@matter/ui";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { usePutAway } from "../put-away.js";
import type { VersionRow } from "./steps.js";
import type { VersionView } from "./useVersionView.js";
import { versionLines, versionMeta } from "./words.js";
import "./versions.css";

type Props = {
  readonly view: VersionView;
  /** The panel is a sheet over the board (a phone): a pick puts it away, so the board shows. */
  readonly sheet: boolean;
};

export function VersionsPanel({ view, sheet }: Props) {
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const now = useNow();
  const putAway = usePutAway();
  // In the hand the panel is a page, whose head says its name and has the way back.
  const inHand = useInHand();
  // The arrows move the mark; the focus follows it while it is in the list.
  useEffect(() => {
    const element = list.current;
    if (!element?.contains(document.activeElement)) return;
    element.querySelector<HTMLElement>(`[data-rev="${view.current}"]`)?.focus();
  }, [view.current]);

  const pick = (row: VersionRow) => {
    view.choose(row.rev);
    if (sheet && row.rev !== view.nowRev) putAway(root.current);
  };
  // Enter and Space press the row; the arrows are the window's (useVersionView.onKey).
  const onKey = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key === "Home" || event.key === "End") {
      const row = event.key === "Home" ? view.rows[0] : view.rows.at(-1);
      if (row) {
        event.preventDefault();
        view.choose(row.rev);
      }
    }
  };

  return (
    <section ref={root} className="screens-versions" aria-label="Versions">
      {!inHand && (
        <header className="screens-versions-head">
          <h2>Versions</h2>
          <Tooltip label="Close">
            <Button
              variant="ghost"
              icon={<Icon name="close" />}
              aria-label="Close Versions"
              onClick={() => {
                // A sheet goes away as its own Escape takes it, so none stays open behind.
                if (sheet) putAway(root.current);
                view.close();
              }}
            />
          </Tooltip>
        </header>
      )}
      <div className="screens-versions-list">
        {!view.list ? (
          <ListState tone="loading">Opening…</ListState>
        ) : view.list.failed && view.list.versions.length === 0 ? (
          <ListState tone="danger">Screens couldn't read the Versions.</ListState>
        ) : (
          <ul ref={list} aria-label="Versions" onKeyDown={onKey}>
            {view.rows.map((row) => (
              <li key={row.rev}>
                <Row
                  row={row}
                  now={view.nowRev}
                  current={row.rev === view.current}
                  when={row.kind === "saved" ? relativeTime(row.version.at, now) : ""}
                  onPick={() => pick(row)}
                />
              </li>
            ))}
          </ul>
        )}
        {view.list?.versions.length === 0 && !view.list.failed && (
          <p className="screens-versions-empty">
            No saved Versions yet. Save one from the file's menu.
          </p>
        )}
        {view.list?.more && (
          <Button size="sm" variant="ghost" onClick={view.older}>
            Show older
          </Button>
        )}
      </div>
    </section>
  );
}

function Row(props: {
  row: VersionRow;
  now: number;
  current: boolean;
  when: string;
  onPick: () => void;
}) {
  const { row, current } = props;
  const lines =
    row.kind === "saved" ? versionLines(row.version) : { title: "As it is now", note: undefined };
  return (
    <button
      type="button"
      className="screens-version"
      data-rev={row.rev}
      aria-current={current ? "true" : undefined}
      tabIndex={current ? 0 : -1}
      onClick={props.onPick}
    >
      <span className="screens-version-head">
        <span className="screens-version-title">{lines.title}</span>
        {row.kind === "saved" && row.rev === props.now && (
          <span className="screens-version-now">Now</span>
        )}
      </span>
      {lines.note && <span className="screens-version-note">{lines.note}</span>}
      <span className="screens-version-meta">
        {row.kind === "saved" ? versionMeta(row.version, props.when) : `Version ${row.rev}`}
      </span>
    </button>
  );
}
