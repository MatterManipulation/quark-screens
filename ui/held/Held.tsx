// A design held in a conversation: a place to act without leaving the chat.
// At rest a still of the attached screen; switch screen and state, play the flow inline,
// and Compare, Keep or Discard an agent's waiting change, with Undo after Keep.
import { type GluonProps, useLive, useMatterVariables, useRead } from "@matter/sdk/window";
import { Button, Icon, ListState, Tooltip } from "@matter/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { screenById } from "../../src/model/edit.js";
import { assetUrlIn } from "../../src/model/files.js";
import type { Drawn, Names } from "../../src/model/still.js";
import type { DesignFile } from "../../src/model/types.js";
import { Library, type OpenFile } from "../../src/service.js";
import { Fitted } from "../art/Fitted.js";
import { registerFonts } from "../art/fonts.js";
import { Deck, deckOptionOf } from "../deck/Deck.js";
import { clearDeck } from "../deck/store.js";
import { useOptionDoc, useParts } from "../editor/use-parts.js";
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
/** What the person switched to: a screen, a state, or neither yet. */
type Picked = { readonly screen?: string; readonly state?: string };

/** A design gluon's ID: file, file/screen or file/screen/state. */
function targetOf(id: string): Target {
  const [file = "", screen, state] = id.split("/");
  return { file, ...(screen && { screen }), ...(state && { state }) };
}

/** Another design in the same place is another card: nothing of one is shown or undone in it. */
export const HeldDesign = (props: GluonProps<typeof views>) => <Held key={props.id} {...props} />;

function Held({ id, place, framed, open: openPlace, client }: GluonProps<typeof views>) {
  const target = targetOf(id);
  const { file } = target;
  const assets = useLive(Library.files, (state) => state.assets);
  const row = useLive(Library.files, (state) => state.files.find((item) => item.id === file));
  const [pick, setPick] = useState<Picked>({});
  // At rest a card has only its screen (`still`), which nothing here can save. Playing it and
  // answering a waiting change take the whole design (`open`), which stays for Undo after Keep.
  const [whole, setWhole] = useState(row?.proposal === true);
  if (row?.proposal && !whole) setWhole(true);
  const screen = pick.screen ?? target.screen;
  const part = useRead(Library.still, whole ? undefined : { file, ...(screen && { screen }) });
  const full = useRead(Library.file, whole ? { file } : undefined);
  const read = whole ? full : part;
  // The card shows the last answer it got, with that answer's own pick, until the next is here.
  const now =
    row && read.kind === "ready" && read.value ? { row, pick, value: read.value } : undefined;
  const last = useRef(now);
  useEffect(() => {
    if (now) last.current = now;
  });
  const shown = now ?? last.current;
  const open = shown && "doc" in shown.value ? shown.value : undefined;
  const still = shown && "drawn" in shown.value ? shown.value : undefined;
  const current = useParts(open?.doc);
  const drawn: Drawn | undefined = useParts(still?.drawn);
  const names = useMemo(() => still && (JSON.parse(still.names) as Names), [still]);

  useEffect(() => {
    void registerFonts();
  }, []);

  if (read.kind === "ready" && read.value === null)
    return <ListState>This design was deleted.</ListState>;
  const failed = read.kind === "failed";
  const [doc, listed] = [current ?? drawn, current ?? names];
  if (!shown || !doc || !listed)
    return failed ? (
      <ListState tone="danger">Screens couldn't open this design.</ListState>
    ) : (
      <ListState tone="loading">Opening…</ListState>
    );
  return (
    <Card
      title={shown.row.title}
      rev={open?.rev ?? shown.row.rev}
      open={open}
      current={current}
      drawn={doc}
      names={listed}
      pick={shown.pick}
      onPick={setPick}
      next={now ? undefined : { screen: pick.screen, ...(failed && { retry: read.again }) }}
      onWhole={setWhole}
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
  readonly title: string;
  readonly rev: number;
  /** The whole file and its design, once here: all that is kept, undone or played. */
  readonly open: OpenFile | undefined;
  readonly current: DesignFile | undefined;
  /** What the card draws: the whole design, or only its screen. */
  readonly drawn: Drawn;
  readonly names: Names;
  readonly pick: Picked;
  readonly onPick: (pick: Picked) => void;
  /** What was asked for and isn't here yet, this still up; `retry` once it failed. */
  readonly next: { readonly screen?: string; readonly retry?: () => void } | undefined;
  /** Asks for the whole design, or no longer. */
  readonly onWhole: (whole: boolean) => void;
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

function Card(props: CardProps) {
  const { title, rev, open, current, drawn, names, pick, onPick, next, onWhole } = props;
  const { target, place, framed, assetsDir, fileUrl, onOpen, onExpand } = props;
  const scheme = useMatterVariables()["color-scheme"];
  const proposal = open?.proposals[0];
  const deck = deckOptionOf(proposal);
  // Keep the deck mounted while an answer is in flight or Done is showing after the proposal leaves.
  const [holdingDeck, setHoldingDeck] = useState(false);
  useEffect(() => {
    if (!deck && !holdingDeck) clearDeck(target.file);
  }, [target.file, deck, holdingDeck]);
  const assetUrlOf = useCallback(
    (doc: DesignFile) => assetUrlIn(doc, assetsDir, fileUrl),
    [assetsDir, fileUrl],
  );
  // The agent's options: the card shows the one picked (the first until a tap).
  const [picked, setPicked] = useState<string | undefined>();
  const option = pickedOption(proposal, picked);
  // What Keep would make: the proposal over the file as it is now.
  const proposed = useOptionDoc(open, option);
  // What the agent showed: its waiting change, until it is kept or discarded.
  const whole = proposed ?? current;
  const shownDoc = whole ?? drawn;
  const [view, setView] = useState<View>("still");
  const [side, setSide] = useState<Side>("now");
  const undo = useKept(open);

  const screen = heldScreen(shownDoc, pick.screen ?? target.screen);
  const attachedState = !pick.screen || pick.screen === target.screen ? target.state : undefined;
  const state = screen ? heldState(screen, pick.state ?? attachedState) : DEFAULT_STATE;
  const comparing = view === "compare" && option !== undefined && proposed !== undefined;
  const playing = view === "play" && whole !== undefined;
  const mode = modeFor(shownDoc.tokens.modes, scheme);

  const assetUrl = assetUrlIn(shownDoc, assetsDir, fileUrl);
  const notes = useCardNotes({
    file: target.file,
    rev,
    mode,
    // Notes point at the accepted design: none while the card shows an agent's change.
    screen: comparing || proposed ? undefined : screen,
    state: state === DEFAULT_STATE ? undefined : state,
    doc: shownDoc,
  });

  if (open && current && (deck || holdingDeck)) {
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

  // Another pick while Play still waits for the whole design gives Play up.
  const choose = (to: Picked) => {
    if (!open) {
      setView("still");
      onWhole(false);
    }
    onPick(to);
  };
  const compare = (on: boolean) => {
    if (on && option && screen) {
      onPick({ ...pick, screen: compareScreen(option, screen.id) });
      setSide("now");
    }
    setView(on ? "compare" : "still");
  };

  return (
    <div className="screens-card" data-place={place} data-playing={playing ? "" : undefined}>
      {onOpen && (
        <div className="screens-card-head">
          <span className="screens-card-title">{title}</span>
          <Tooltip label="Open in Screens">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Open ${title} in Screens`}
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
        {next?.retry ? (
          <Button size="sm" className="screens-card-next" onClick={next.retry}>
            Couldn't load. Try again
          </Button>
        ) : (
          next && (
            <ListState tone="loading" className="screens-card-next">
              Opening…
            </ListState>
          )
        )}
        {!screen ? (
          <ListState>This design has no screens yet.</ListState>
        ) : playing ? (
          <Player
            file={whole}
            at={{ screen: screen.id, ...(state !== DEFAULT_STATE && { state }) }}
            mode={mode}
            assetUrl={assetUrl}
            variant="card"
            onStop={() => setView("still")}
            comment={proposed ? undefined : notes.comment}
          />
        ) : comparing && current && proposed ? (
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
        {!playing && !next && notes.overlay}
      </div>
      {!playing && notes.composer}
      {screen && !playing && !notes.composer && (
        <Switcher
          names={whole ?? names}
          screen={screen}
          state={state}
          attached={target}
          side={comparing ? side : undefined}
          proposedLabel={option?.name || undefined}
          onScreen={(id) => choose({ screen: id })}
          onState={(id) => choose({ ...pick, state: id })}
          onSide={setSide}
          onPlay={() => {
            onWhole(true);
            setView("play");
          }}
          next={next?.screen}
          commenting={notes.on}
          onComment={comparing || proposed || next ? undefined : notes.toggle}
        />
      )}
      {open && current && (
        <Waiting
          open={open}
          current={current}
          proposed={proposed}
          option={option}
          onPick={(name) => {
            setPicked(name);
            if (comparing && screen) {
              const next = proposal?.options.find((item) => item.name === name);
              if (next) onPick({ ...pick, screen: compareScreen(next, screen.id) });
            }
          }}
          comparing={comparing}
          onCompare={compare}
          onKept={undo.remember}
        />
      )}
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
