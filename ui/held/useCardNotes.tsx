// Notes from the card in chat: Comment points a note at the still on show, and the player
// pins one on the step it plays, without leaving the conversation.
import { useEffect, useState } from "react";
import { notesAt } from "../../src/model/comments.js";
import type { Screen } from "../../src/model/types.js";
import { noteDraft } from "../drafts.js";
import { Composer } from "../editor/comments/Composer.js";
import { type Draft, PinLayer } from "../editor/comments/PinLayer.js";
import { draftWords } from "../editor/comments/useBoardComments.js";
import { useNotes } from "../editor/comments/useNotes.js";
import type { PlayComment } from "../play/PlayNotes.js";

type Options = {
  readonly file: string;
  readonly rev: number;
  readonly mode: string;
  readonly screen: Screen | undefined;
  /** The state on show; none for Default. */
  readonly state: string | undefined;
  readonly doc: Parameters<typeof draftWords>[0];
};

export function useCardNotes({ file, rev, mode, screen, state, doc }: Options) {
  const api = useNotes(file);
  const [on, setOn] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [pinned, setPinned] = useState<number>();
  const shownKey = `${screen?.id}/${state}`;
  // Another screen or state drops a note not yet written.
  useEffect(() => setDraft(undefined), [shownKey]);

  const toggle = () => {
    setOn((now) => !now);
    setDraft(undefined);
  };

  const overlay =
    screen && (on || draft) ? (
      <PinLayer
        notes={notesAt(api.notes, screen.id, state)}
        commenting={on}
        active={pinned}
        draft={draft}
        size={{ w: screen.w, h: screen.h === "hug" ? 20_000 : screen.h }}
        onOpen={setPinned}
        onDraft={setDraft}
      />
    ) : null;

  const composer =
    screen && draft ? (
      <section className="screens-card-note" aria-label="New note">
        <p className="screens-comments-draft-where">
          {draftWords(doc, { screen: screen.id, ...(state && { state }), draft })}
        </p>
        <Composer
          key={`${draft.box.x}/${draft.box.y}/${draft.layer}`}
          draft={noteDraft(api.key, {
            screen: screen.id,
            ...(state && { state }),
            ...(draft.layer && { layer: draft.layer }),
          })}
          label="Note"
          placeholder="Add a note"
          send="Pin note"
          autoFocus
          onCancel={() => setDraft(undefined)}
          onSend={async (words) => {
            const done = await api.pin({
              words,
              screen: screen.id,
              ...(state && { state }),
              mode: screen.mode ?? mode,
              version: rev,
              from: "card",
              ...(draft.layer && { layer: draft.layer }),
              box: draft.box,
            });
            if ("problem" in done) return done.problem;
            setDraft((now) => (now === draft ? undefined : now));
            setPinned(done.n);
            return undefined;
          }}
        />
      </section>
    ) : null;

  /** For the card's player: a note on the step it plays. */
  const comment: PlayComment = {
    key: api.key,
    notes: api.notes,
    onPin: async (note) => {
      const done = await api.pin({ ...note, version: rev, from: "card" });
      return "problem" in done ? done.problem : undefined;
    },
  };

  return { on, toggle, overlay, composer, comment };
}
