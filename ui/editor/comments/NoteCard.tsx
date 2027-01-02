// One note in the Comments panel: its crop, words, who and when, replies; reply, resolve or
// reopen, and delete one you wrote. A press on the note goes to where it was pinned.
import { ActionMenu, Button, Icon, relativeTime, Tooltip, useActionMenu, useNow } from "@matter/ui";
import { useState } from "react";
import type { Note, NoteBy } from "../../../src/model/comments.js";
import { screenById } from "../../../src/model/edit.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Composer } from "./Composer.js";

type Props = {
  readonly note: Note;
  /** Where the words of a reply are kept as they are typed. */
  readonly reply: string;
  readonly doc: DesignFile | undefined;
  readonly active: boolean;
  readonly cropUrl: (id: string) => string;
  /** Go to its screen, state and layer; none where there is nowhere to go (a review). */
  readonly onGo?: () => void;
  readonly onReply: (words: string) => Promise<string | undefined>;
  readonly onResolve: (resolved: boolean) => void;
  readonly onRemove?: () => void;
};

const who = (by: NoteBy) => by.name;

/** Where a note was pinned, by names: the screen and its state, and Try it's step. */
export function whereWords(doc: DesignFile | undefined, note: Note): string {
  const screen = doc ? screenById(doc, note.where.screen) : undefined;
  const state = note.where.state
    ? (screen?.states?.find((item) => item.id === note.where.state)?.name ?? note.where.state)
    : undefined;
  const place = [screen?.name ?? "A removed screen", state].filter(Boolean).join(" · ");
  const step = note.where.step?.length;
  return step && step > 1 ? `${place} · step ${step}` : place;
}

export function NoteCard({
  note,
  reply,
  doc,
  active,
  cropUrl,
  onGo,
  onReply,
  onResolve,
  onRemove,
}: Props) {
  const now = useNow();
  const [replying, setReplying] = useState(false);
  const menu = useActionMenu();
  const resolved = note.resolved;
  return (
    <article
      className="screens-note"
      data-active={active || undefined}
      data-resolved={resolved ? "" : undefined}
      aria-label={`Note ${note.n}`}
    >
      <header className="screens-note-head">
        <span className="screens-note-dot" aria-hidden="true">
          {note.n}
        </span>
        {onGo ? (
          <button type="button" className="screens-note-where" onClick={onGo}>
            {whereWords(doc, note)}
          </button>
        ) : (
          <span className="screens-note-where">{whereWords(doc, note)}</span>
        )}
        {onRemove && (
          <>
            <Tooltip label="More">
              <Button
                size="xs"
                variant="ghost"
                icon={<Icon name="more" />}
                aria-label={`More for note ${note.n}`}
                {...menu.button}
              />
            </Tooltip>
            <ActionMenu
              menu={menu}
              label={`Note ${note.n}`}
              groups={[[{ label: "Delete note", danger: true, onSelect: onRemove }]]}
            />
          </>
        )}
      </header>
      {note.crop && (
        <button
          type="button"
          className="screens-note-crop"
          onClick={onGo}
          disabled={!onGo}
          aria-label={`Go to note ${note.n}`}
        >
          <img src={cropUrl(note.crop)} alt="" draggable={false} />
        </button>
      )}
      <p className="screens-note-words">{note.words}</p>
      <p className="screens-note-by">
        {who(note.by)} · {relativeTime(note.at, now)}
      </p>
      {note.replies.length > 0 && (
        <ol className="screens-note-replies">
          {note.replies.map((reply) => (
            <li key={`${reply.at}/${reply.by.name}`}>
              <p className="screens-note-words">{reply.words}</p>
              <p className="screens-note-by">
                {who(reply.by)}
                {reply.fix && !resolved && " · its fix waits for your Keep"} ·{" "}
                {relativeTime(reply.at, now)}
              </p>
            </li>
          ))}
        </ol>
      )}
      {resolved && (
        <p className="screens-note-resolved">
          <Icon name="check" />
          {resolved.kept ? "Resolved by keeping the fix" : `Resolved by ${who(resolved.by)}`}
        </p>
      )}
      {replying ? (
        <Composer
          draft={reply}
          label={`Reply to note ${note.n}`}
          placeholder="Reply"
          send="Reply"
          autoFocus
          onSend={async (words) => {
            const failed = await onReply(words);
            if (!failed) setReplying(false);
            return failed;
          }}
          onCancel={() => setReplying(false)}
        />
      ) : (
        <div className="screens-note-acts">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Reply to note ${note.n}`}
            onClick={() => setReplying(true)}
          >
            Reply
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${resolved ? "Reopen" : "Resolve"} note ${note.n}`}
            onClick={() => onResolve(!resolved)}
          >
            {resolved ? "Reopen" : "Resolve"}
          </Button>
        </div>
      )}
    </article>
  );
}
