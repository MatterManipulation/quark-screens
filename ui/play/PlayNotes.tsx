// Notes while playing: Comment in the player's bar points a note at the step on show, and
// the note records the path played to get there. Timers wait while the person writes.
import { Button, Tooltip, useFinger } from "@matter/ui";
import { useEffect, useState } from "react";
import { type Note, notesAt } from "../../src/model/comments.js";
import type { PlayState } from "../../src/model/play.js";
import type { Screen } from "../../src/model/types.js";
import { noteDraft } from "../drafts.js";
import { Composer } from "../editor/comments/Composer.js";
import { NoteSheet } from "../editor/comments/NoteSheet.js";
import { type Draft, PinLayer } from "../editor/comments/PinLayer.js";
import { draftWords } from "../editor/comments/useBoardComments.js";
import { Glyph } from "../editor/glyph.js";

/** What a place that keeps notes gives its player. */
export type PlayComment = {
  /** Whose notes these are (`NotesApi`). */
  readonly key: string;
  readonly notes: readonly Note[];
  /** Pin a note on the step on show; answers why not, if it wasn't pinned. */
  readonly onPin: (note: {
    readonly words: string;
    readonly screen: string;
    readonly state?: string;
    readonly mode: string;
    readonly width?: number;
    readonly step: readonly { readonly screen: string; readonly state?: string }[];
    readonly layer?: string;
    readonly box: Draft["box"];
  }) => Promise<string | undefined>;
  /** A note's dot was pressed. */
  readonly onOpen?: (note: number) => void;
  readonly active?: number;
  /** Start with Comment on (a review, a card asked to pin). */
  readonly startOn?: boolean;
};

type Shown = {
  readonly state: PlayState;
  readonly screen: Screen;
  readonly title: string;
  readonly mode: string;
  readonly width: number | undefined;
  readonly height: number | undefined;
};

/** `sheet`: the words are asked in a sheet over the design, which fills the phone. */
export function usePlayNotes(
  comment: PlayComment | undefined,
  shown: Shown | undefined,
  sheet = false,
) {
  const [on, setOn] = useState(Boolean(comment?.startOn));
  const [draft, setDraft] = useState<Draft>();
  const finger = useFinger();
  const stepKey = shown ? `${shown.state.visit}` : "";
  // A new step drops a note not yet written: it pointed at the last one.
  useEffect(() => setDraft(undefined), [stepKey]);

  const toggle = () => {
    setOn((now) => !now);
    setDraft(undefined);
  };
  if (!comment || !shown) return { on: false, toggle, button: null, overlay: null, composer: null };
  const { state, screen } = shown;

  const button = (
    <Tooltip label={on ? "Stop commenting" : "Comment on this step"}>
      <Button
        icon={<Glyph name="message-circle" />}
        aria-label="Comment"
        aria-pressed={on}
        active={on}
        className="screens-player-comment"
        onClick={toggle}
      />
    </Tooltip>
  );

  const overlay = on ? (
    <PinLayer
      notes={notesAt(comment.notes, screen.id, state.step.state)}
      commenting={on}
      active={comment.active}
      draft={draft}
      size={{ w: shown.width ?? screen.w, h: shown.height ?? 20_000 }}
      onOpen={(n) => comment.onOpen?.(n)}
      onDraft={setDraft}
    />
  ) : null;

  const where = draft ? draftWords(undefined, { screen: screen.id, draft }, shown.title) : "";
  const pin = async (words: string) => {
    if (!draft) return undefined;
    const failed = await comment.onPin({
      words,
      screen: screen.id,
      ...(state.step.state && { state: state.step.state }),
      mode: shown.mode,
      ...(shown.width && shown.width !== screen.w && { width: shown.width }),
      step: [...state.history, state.step],
      ...(draft.layer && { layer: draft.layer }),
      box: draft.box,
    });
    if (!failed) setDraft((now) => (now === draft ? undefined : now));
    return failed;
  };
  const drop = () => setDraft(undefined);
  const kept = draft
    ? noteDraft(comment.key, {
        screen: screen.id,
        ...(state.step.state && { state: state.step.state }),
        ...(draft.layer && { layer: draft.layer }),
      })
    : "";
  const composer = sheet ? (
    draft && <NoteSheet draft={kept} where={where} onSend={pin} onClose={drop} />
  ) : draft ? (
    <section className="screens-player-note" aria-label="New note">
      <p className="screens-comments-draft-where">
        {where} · step {state.history.length + 1}
      </p>
      <Composer
        key={`${draft.box.x}/${draft.box.y}/${draft.layer}`}
        draft={kept}
        label="Note"
        placeholder="Add a note"
        send="Pin note"
        autoFocus
        onCancel={drop}
        onSend={pin}
      />
    </section>
  ) : on ? (
    <p className="screens-player-note-hint" role="status">
      {finger ? "Tap" : "Click"} a part, or drag over a region, to pin a note.
    </p>
  ) : null;

  return { on, toggle, button, overlay, composer };
}
