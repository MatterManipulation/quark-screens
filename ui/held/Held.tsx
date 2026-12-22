// A design held in a conversation: a place to act without leaving the chat.
// At rest a still of the attached screen; switch screen and state, play the flow inline,
// and Compare, Keep or Discard an agent's waiting change, with Undo after Keep.
import { type GluonProps, useLive, useMatterVariables, useRead } from "@matter/sdk/window";
import { Button, Icon, ListState, Tooltip } from "@matter/ui";
import { useCallback, useEffect, useState } from "react";
import { screenById } from "../../src/model/edit.js";
import { assetUrlIn } from "../../src/model/files.js";
import type { DesignFile } from "../../src/model/types.js";
import { Library, type OpenFile } from "../../src/service.js";
import { Fitted } from "../art/Fitted.js";
import { registerFonts } from "../art/fonts.js";
import { Deck, deckOptionOf } from "../deck/Deck.js";
import { clearDeck } from "../deck/store.js";
import { parseDoc } from "../editor/useDesign.js";
import { Player } from "../play/Player.js";
import type { views } from "../views.js";
import {
  compareScreen,
  DEFAULT_STATE,
  heldScreen,
  heldState,
  modeFor,
  pickedOption,
} from "./choices.js";
import { Switcher } from "./Switcher.js";
import { useCardNotes } from "./useCardNotes.js";
import { useKept } from "./useKept.js";
import { KeptLine, Waiting } from "./Waiting.js";

type Target = { readonly file: string; readonly screen?: string; readonly state?: string };
type View = "still" | "play" | "compare";
type Side = "now" | "proposed";

/** A design gluon's ID: file, file/screen or file/screen/state. */
function targetOf(id: string): Target {
  const [file = "", screen, state] = id.split("/");
  return { file, ...(screen && { screen }), ...(state && { state }) };
}

export function HeldDesign({
  id,
  place,
  framed,
  open: openPlace,
  client,
}: GluonProps<typeof views>) {
  const target = targetOf(id);
  const assets = useLive(Library.files, (state) => state.assets);
  const read = useRead(Library.file, { file: target.file });
  const open = read.kind === "ready" ? read.value : read.kind === "loading" ? read.last : undefined;

  useEffect(() => {
    void registerFonts();
  }, []);

  if (read.kind === "failed")
    return <ListState tone="danger">Screens couldn't open this design.</ListState>;
  if (open === null) return <ListState>This design was deleted.</ListState>;
  if (!open) return <ListState tone="loading">Opening…</ListState>;
  return (
    <Card
      open={open}
      target={target}
      place={place}
      framed={Boolean(framed)}
      assetsDir={assets}
      fileUrl={(path) => client.fileUrl(path)}
      onOpen={framed ? undefined : () => openPlace("main", { at: id })}
      onExpand={(card) => openPlace("main", { at: id, review: true, card })}
    />
  );
}

type CardProps = {
  readonly open: OpenFile;
  readonly target: Target;
  readonly place: GluonProps<typeof views>["place"];
  readonly framed: boolean;
  readonly assetsDir: string;
  readonly fileUrl: (path: string) => string;
  /** Where Matter draws no frame: the way to Screens' window. */
  readonly onOpen: (() => void) | undefined;
  /** Open the review deck big in Screens' window at a specific card. */
  readonly onExpand: (card: string) => void;
};

function Card({ open, target, place, framed, assetsDir, fileUrl, onOpen, onExpand }: CardProps) {
  const scheme = useMatterVariables()["color-scheme"];
  const current = parseDoc(open.doc);
  const proposal = open.proposals[0];
  const deck = deckOptionOf(proposal);
  // Keep the deck mounted while an answer is in flight or Done is showing after the proposal leaves.
  const [holdingDeck, setHoldingDeck] = useState(false);
  useEffect(() => {
    if (!deck && !holdingDeck) clearDeck(open.id);
  }, [open.id, deck, holdingDeck]);
  const assetUrlOf = useCallback(
    (doc: DesignFile) => assetUrlIn(doc, assetsDir, fileUrl),
    [assetsDir, fileUrl],
  );
  // The agent's options: the card shows the one picked (the first until a tap).
  const [picked, setPicked] = useState<string | undefined>();
  const option = pickedOption(proposal, picked);
  // What Keep would make: the proposal over the file as it is now, when the person changed it.
  const proposed = option ? parseDoc(option.merged ?? option.doc) : undefined;
  // What the agent showed: its waiting change, until it is kept or discarded.
  const shownDoc = proposed ?? current;
  const [pick, setPick] = useState<{ screen?: string; state?: string }>({});
  const [view, setView] = useState<View>("still");
  const [side, setSide] = useState<Side>("now");
  const undo = useKept(open.id, open.rev);

  const screen = heldScreen(shownDoc, pick.screen ?? target.screen);
  const attachedState = !pick.screen || pick.screen === target.screen ? target.state : undefined;
  const state = screen ? heldState(screen, pick.state ?? attachedState) : DEFAULT_STATE;
  const comparing = view === "compare" && option !== undefined && proposed !== undefined;
  const playing = view === "play";
  const mode = modeFor(shownDoc.tokens.modes, scheme);

  const assetUrl = assetUrlIn(shownDoc, assetsDir, fileUrl);
  const notes = useCardNotes({
    file: open.id,
    rev: open.rev,
    mode,
    // Notes point at the accepted design: none while the card shows an agent's change.
    screen: comparing || proposed ? undefined : screen,
    state: state === DEFAULT_STATE ? undefined : state,
    doc: shownDoc,
  });

  if (deck || holdingDeck) {
    return (
      <Deck
        open={open}
        current={current}
        place={place}
        framed={framed}
        assetUrlOf={assetUrlOf}
        onOpen={onOpen}
        onExpand={onExpand}
        onHoldChange={setHoldingDeck}
      />
    );
  }

  const compare = (on: boolean) => {
    if (on && option && screen) {
      setPick((now) => ({ ...now, screen: compareScreen(option, screen.id) }));
      setSide("now");
    }
    setView(on ? "compare" : "still");
  };

  return (
    <div className="screens-card" data-place={place} data-playing={playing ? "" : undefined}>
      {onOpen && (
        <div className="screens-card-head">
          <span className="screens-card-title">{open.title}</span>
          <Tooltip label="Open in Screens">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Open ${open.title} in Screens`}
              icon={<Icon name="ownWindow" />}
              onClick={onOpen}
            />
          </Tooltip>
        </div>
      )}
      <div className="screens-card-stage">
        {playing && (
          <Button
            size="sm"
            variant="ghost"
            className="screens-card-stop"
            icon={<Icon name="stop" />}
            onClick={() => setView("still")}
          >
            Stop
          </Button>
        )}
        {!screen ? (
          <ListState>This design has no screens yet.</ListState>
        ) : playing ? (
          <Player
            file={shownDoc}
            at={{ screen: screen.id, ...(state !== DEFAULT_STATE && { state }) }}
            mode={mode}
            assetUrl={assetUrl}
            variant="card"
            onStop={() => setView("still")}
            comment={proposed ? undefined : notes.comment}
          />
        ) : comparing && proposed ? (
          <Compared
            current={current}
            proposed={proposed}
            screen={screen.id}
            state={state}
            side={side}
            mode={mode}
            assetUrl={assetUrlIn(side === "now" ? current : proposed, assetsDir, fileUrl)}
          />
        ) : (
          <Fitted
            key={`${screen.id}/${state}`}
            file={shownDoc}
            screen={screen}
            state={state === DEFAULT_STATE ? undefined : state}
            mode={mode}
            assetUrl={assetUrl}
          />
        )}
        {!playing && notes.overlay}
      </div>
      {!playing && notes.composer}
      {screen && !playing && !notes.composer && (
        <Switcher
          doc={shownDoc}
          screen={screen}
          state={state}
          attached={target}
          side={comparing ? side : undefined}
          proposedLabel={option?.name || undefined}
          onScreen={(id) => setPick({ screen: id })}
          onState={(id) => setPick((now) => ({ ...now, screen: screen.id, state: id }))}
          onSide={setSide}
          onPlay={() => setView("play")}
          commenting={notes.on}
          onComment={comparing || proposed ? undefined : notes.toggle}
        />
      )}
      <Waiting
        open={open}
        current={current}
        proposed={proposed}
        option={option}
        onPick={(name) => {
          setPicked(name);
          if (comparing && screen) {
            const next = proposal?.options.find((item) => item.name === name);
            if (next) setPick((now) => ({ ...now, screen: compareScreen(next, screen.id) }));
          }
        }}
        comparing={comparing}
        onCompare={compare}
        onKept={undo.remember}
      />
      <KeptLine kept={undo.kept} busy={undo.busy} problem={undo.problem} onUndo={undo.undo} />
    </div>
  );
}

/** One side of Compare at a time, in the card's room: the screen now, or as proposed. */
function Compared({
  current,
  proposed,
  screen: id,
  state,
  side,
  mode,
  assetUrl,
}: {
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly screen: string;
  readonly state: string;
  readonly side: Side;
  readonly mode: string;
  readonly assetUrl: (id: string) => string | undefined;
}) {
  const doc = side === "now" ? current : proposed;
  const screen = screenById(doc, id);
  if (!screen)
    return (
      <p className="screens-card-absent">
        {side === "now" ? "New in this change" : "Removed in this change"}
      </p>
    );
  const shownState = heldState(screen, state);
  return (
    <Fitted
      key={`${side}/${id}/${shownState}`}
      file={doc}
      screen={screen}
      state={shownState === DEFAULT_STATE ? undefined : shownState}
      mode={mode}
      assetUrl={assetUrl}
    />
  );
}
