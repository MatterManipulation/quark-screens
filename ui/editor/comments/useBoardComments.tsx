// Comment mode on the board: pins on every frame, a click or a drag to point a note, the
// Comments panel in the inspector's place. The editor holds one of these.
import { useComputer } from "@matter/sdk/window";
import { useFinger, useInHand } from "@matter/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Note, notesAt } from "../../../src/model/comments.js";
import { screenById } from "../../../src/model/edit.js";
import type { DesignFile, Screen } from "../../../src/model/types.js";
import { noteDraft } from "../../drafts.js";
import { CommentsPanel } from "./CommentsPanel.js";
import { NoteSheet } from "./NoteSheet.js";
import { type Draft, PinLayer } from "./PinLayer.js";
import { pressableLayers } from "./pin-place.js";
import { type PinInput, useNotes } from "./useNotes.js";

type Options = {
  readonly file: string | undefined;
  readonly doc: DesignFile | undefined;
  readonly rev: number;
  readonly mode: string;
  readonly cropUrl: (id: string) => string;
  /** Show a note's place: its screen and state, its layer picked. */
  readonly onGo: (note: Note) => void;
  /** The panel is a sheet over the board (a phone's), so it gets a Close. */
  readonly sheet?: boolean;
};

export type Pointed = { readonly screen: string; readonly state?: string; readonly draft: Draft };

/** A layer's ID as words, for one with nothing to read ("plant-spacer" → "Plant spacer"). */
const spoken = (id: string) => {
  const words = id.replace(/[-_]+/g, " ").trim();
  return (words[0]?.toUpperCase() ?? "") + words.slice(1);
};

/** Where a pointed spot is, in words: the layer's, or the region's screen. `place` names
 * the screen when the caller already has its words (Try it's title). */
export function draftWords(
  doc: Pick<DesignFile, "pages"> | undefined,
  at: Pointed,
  place?: string,
): string {
  const screen = doc ? screenById(doc, at.screen) : undefined;
  const state = at.state ? screen?.states?.find((item) => item.id === at.state)?.name : undefined;
  const where = place ?? [screen?.name, state].filter(Boolean).join(" · ");
  const { layer, name, box } = at.draft;
  if (layer) return `On ${name ? `“${name}”` : spoken(layer)} · ${where}`;
  return box.w ? `On a region of ${where}` : `On a spot of ${where}`;
}

export function useBoardComments({ file, doc, rev, mode, cropUrl, onGo, sheet }: Options) {
  const api = useNotes(file);
  const finger = useFinger();
  // In the hand a note's words are asked in a sheet over the design, not on the notes' page.
  const inHand = useInHand();
  const [on, setOn] = useState(false);
  const [active, setActive] = useState<number>();
  const [pointed, setPointed] = useState<Pointed>();
  // Each time the notes should come into view (a spot pointed, a note opened): on a phone,
  // where they are a sheet, the editor opens it then. 0 until asked since Comment began.
  const [asked, setAsked] = useState(0);
  const ask = useCallback(() => setAsked((n) => n + 1), []);

  const computer = useComputer()?.on ?? "";
  const sessionKey = `${computer}\0${file ?? ""}`;
  const sessionRef = useRef(0);
  const prevSession = useRef(sessionKey);
  if (prevSession.current !== sessionKey) {
    prevSession.current = sessionKey;
    sessionRef.current += 1;
  }
  useEffect(() => {
    setPointed(undefined);
    setActive(undefined);
  }, [sessionKey]);

  const toggle = useCallback(() => {
    setOn((now) => !now);
    setPointed(undefined);
    setAsked(0);
  }, []);
  const reset = useCallback(() => {
    sessionRef.current += 1;
    setOn(false);
    setActive(undefined);
    setPointed(undefined);
    setAsked(0);
  }, []);
  const open = useCallback(
    (n: number) => {
      setOn(true);
      setActive(n);
      ask();
    },
    [ask],
  );

  /** Keys while the board has them: C toggles the mode, Escape drops a note being pointed. */
  const onKey = (event: KeyboardEvent): boolean => {
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    if (event.key.toLowerCase() === "c") {
      event.preventDefault();
      toggle();
      return true;
    }
    if (event.key === "Escape" && on) {
      event.preventDefault();
      if (pointed) setPointed(undefined);
      else setOn(false);
      return true;
    }
    return false;
  };

  const send = async (words: string) => {
    if (!pointed || !doc) return "Point at a layer or a region first.";
    const screen = screenById(doc, pointed.screen);
    const input: PinInput = {
      words,
      screen: pointed.screen,
      ...(pointed.state && { state: pointed.state }),
      mode: screen?.mode ?? mode,
      version: rev,
      from: "board",
      ...(pointed.draft.layer && { layer: pointed.draft.layer }),
      box: pointed.draft.box,
    };
    const started = sessionRef.current;
    const done = await api.pin(input);
    if ("problem" in done) return done.problem;
    if (sessionRef.current !== started) return undefined;
    // Another place may have been pointed at while it was on its way.
    setPointed((now) => (now === pointed ? undefined : now));
    setActive(done.n);
    return undefined;
  };

  /** Pins over one frame of the board. */
  const pins = (screen: Screen, state: string | undefined) => (
    <PinLayer
      notes={notesAt(api.notes, screen.id, state)}
      commenting={on}
      active={active}
      draft={pointed?.screen === screen.id && pointed.state === state ? pointed.draft : undefined}
      size={{ w: screen.w, h: screen.h === "hug" ? 20_000 : screen.h }}
      linked={pressableLayers(doc?.links, screen.id, state)}
      onOpen={open}
      onDraft={(draft) => {
        setPointed({ screen: screen.id, ...(state && { state }), draft });
        if (!inHand) ask();
      }}
    />
  );

  const draftKey =
    pointed &&
    noteDraft(api.key, { ...pointed, ...(pointed.draft.layer && { layer: pointed.draft.layer }) });
  const panel = (
    <CommentsPanel
      api={api}
      doc={doc}
      active={active}
      cropUrl={cropUrl}
      draft={
        pointed && draftKey && !inHand
          ? { draft: pointed.draft, key: draftKey, where: draftWords(doc, pointed) }
          : undefined
      }
      onSend={send}
      onCancelDraft={() => setPointed(undefined)}
      onGo={(note) => {
        setActive(note.n);
        onGo(note);
      }}
      canRemove={(note) => note.by.kind === "person"}
      sheet={sheet}
      empty={`No open notes. ${finger ? "Tap" : "Click"} a layer or drag over a region to pin one.`}
    />
  );

  const composer = inHand && pointed && draftKey && (
    <NoteSheet
      draft={draftKey}
      where={draftWords(doc, pointed)}
      onSend={send}
      onClose={() => setPointed(undefined)}
    />
  );

  const openCount = useMemo(() => api.notes.filter((note) => !note.resolved).length, [api.notes]);
  return {
    api,
    on,
    toggle,
    reset,
    open,
    onKey,
    pins,
    panel,
    composer,
    hasOpen: openCount > 0,
    openCount,
    asked,
    /** Brings the notes into view: on a phone, opens their sheet. */
    showList: ask,
  };
}
