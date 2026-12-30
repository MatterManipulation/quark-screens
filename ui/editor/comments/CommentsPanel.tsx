// The Comments panel: the note being written, then open or resolved notes, each with its
// crop, words, who and when, and its replies.
import { Button, Icon, ListState, ProblemNotice, Segmented, Tooltip, useInHand } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import { type Filter, filtered, type Note } from "../../../src/model/comments.js";
import type { DesignFile } from "../../../src/model/types.js";
import { replyDraft } from "../../drafts.js";
import { usePutAway } from "../put-away.js";
import { Composer } from "./Composer.js";
import { NoteCard } from "./NoteCard.js";
import type { Draft } from "./PinLayer.js";
import type { NotesApi } from "./useNotes.js";

type Props = {
  readonly api: NotesApi;
  readonly doc: DesignFile | undefined;
  readonly active?: number;
  readonly cropUrl: (id: string) => string;
  /** A spot pointed at, waiting for its words. */
  readonly draft?: { readonly draft: Draft; readonly key: string; readonly where: string };
  readonly onSend?: (words: string) => Promise<string | undefined>;
  readonly onCancelDraft?: () => void;
  /** Go to a note's place; none where there is nowhere to go. */
  readonly onGo?: (note: Note) => void;
  /** Who may delete a note: the person, their own. */
  readonly canRemove?: (note: Note) => boolean;
  /** What to say while there are no notes: how to pin one here. */
  readonly empty: string;
  /** A sheet over the board (a phone's): it has a Close, as nothing beside it puts it away. */
  readonly sheet?: boolean;
};

export function CommentsPanel(props: Props) {
  const { api, doc, active, cropUrl, draft, onGo, empty } = props;
  const [filter, setFilter] = useState<Filter>("open");
  const shown = filtered(api.notes, filter);
  const list = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const putAway = usePutAway();
  const inHand = useInHand();

  // A note opened from its pin shows in its list, in view; later changes to the notes
  // (a crop arriving, a reply) leave the person's filter alone.
  const notesNow = useRef(api.notes);
  notesNow.current = api.notes;
  useEffect(() => {
    const note = notesNow.current.find((item) => item.n === active);
    if (!note) return;
    setFilter(note.resolved ? "resolved" : "open");
    requestAnimationFrame(() =>
      list.current
        ?.querySelector(`[aria-label="Note ${note.n}"]`)
        ?.scrollIntoView({ block: "nearest" }),
    );
  }, [active]);

  return (
    <div ref={root} className="screens-comments">
      <div className="screens-comments-head">
        <Segmented
          label="Show"
          value={filter}
          options={[
            { value: "open" as const, label: "Open" },
            { value: "resolved" as const, label: "Resolved" },
          ]}
          onChange={(value) => setFilter(value === "resolved" ? "resolved" : "open")}
        />
        {props.sheet && !inHand && (
          <Tooltip label="Close">
            <Button
              variant="ghost"
              icon={<Icon name="close" />}
              aria-label="Close notes"
              onClick={() => putAway(root.current)}
            />
          </Tooltip>
        )}
      </div>
      {draft && props.onSend && (
        <section className="screens-comments-draft" aria-label="New note">
          <p className="screens-comments-draft-where">{draft.where}</p>
          <Composer
            key={`${draft.draft.box.x}/${draft.draft.box.y}/${draft.draft.layer}`}
            draft={draft.key}
            label="Note"
            placeholder="Add a note"
            send="Pin note"
            autoFocus
            onSend={props.onSend}
            onCancel={props.onCancelDraft}
          />
        </section>
      )}
      <ProblemNotice problem={api.problem} />
      <div ref={list} className="screens-comments-list">
        {!api.loaded ? (
          <ListState tone="loading">Opening notes…</ListState>
        ) : shown.length === 0 ? (
          <ListState className="screens-empty">
            {filter === "open" ? empty : "Nothing resolved yet."}
          </ListState>
        ) : (
          shown.map((note) => (
            <NoteCard
              key={note.n}
              note={note}
              reply={replyDraft(api.key, note)}
              doc={doc}
              active={note.n === active}
              cropUrl={cropUrl}
              onGo={
                onGo &&
                (() => {
                  onGo(note);
                  if (inHand) putAway(root.current);
                })
              }
              onReply={(words) => api.reply(note.n, words)}
              onResolve={(resolved) => api.resolve(note.n, resolved)}
              onRemove={props.canRemove?.(note) ? () => api.remove(note.n) : undefined}
            />
          ))
        )}
      </div>
    </div>
  );
}
