import {
  Button,
  Icon,
  ListState,
  Segmented,
  Switch,
  Tooltip,
  useEscapeToClose,
  useInHand,
  WindowActions,
  WindowDock,
} from "@matter/ui";
import {
  type FocusEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { screenById } from "../../src/model/edit.js";
import { findOverlayInfo, playWidth } from "../../src/model/play.js";
import type { Step } from "../../src/model/routes.js";
import { stateTree } from "../../src/model/states.js";
import type { DesignFile } from "../../src/model/types.js";
import { underOf } from "../../src/model/under.js";
import { extraWidths, widthLabel } from "../../src/model/widths.js";
import { Art, type Play } from "../art/Art.js";
import { Glyph } from "../editor/glyph.js";
import { useBare } from "../phone/FullStage.js";
import { onPhone, usePhoneRoom } from "../phone/room.js";
import { useArrivalKey, useReplayEnter } from "./arrival.js";
import { JourneyControls } from "./journeys/JourneyControls.js";
import { JourneyPanel } from "./journeys/JourneyPanel.js";
import { NameJourney } from "./journeys/NameJourney.js";
import { type Edit, useJourneys } from "./journeys/useJourneys.js";
import { usePointing } from "./journeys/usePointing.js";
import { type PlayComment, usePlayNotes } from "./PlayNotes.js";
import { fitScale, useHeight, useRoom } from "./useFit.js";
import { usePlayer } from "./usePlayer.js";
import { WayOn } from "./WayOn.js";
import { NARROW_PLAYER, WAYS_NARROW, WAYS_WIDE } from "./ways.js";

export type PlayerProps = {
  readonly file: DesignFile;
  /** Where to begin; the file's start otherwise. */
  readonly at?: Step;
  /** The mode to begin in (light, dark); the file's first otherwise. */
  readonly mode?: string;
  readonly assetUrl: (id: string) => string | undefined;
  /** A window's stage, or a card in a conversation. */
  readonly variant: "window" | "card";
  /** Stop playing (Escape too); none in a card that can't. */
  readonly onStop?: () => void;
  /** Notes on the steps played, where the place keeps them. */
  readonly comment?: PlayComment;
  /** Change the file (journeys are recorded and kept with it); none where it can't. */
  readonly onEdit?: Edit;
};

/** How long the pressable parts stay lit after a press that led nowhere. */
const HINT_MS = 900;
/** From this width to its height a design in a phone's card would reach under Stop, at its corner. */
const REACHES_STOP = 2 / 3;

const nothing: ReadonlySet<string> = new Set();

/** One word per width: every breakpoint's name when each width has one, else the numbers. */
export function widthOptions(file: DesignFile, widths: readonly number[]) {
  const named = widths.map((value) => widthLabel(file, value).split(" · "));
  const words = named.every((parts) => parts.length === 2);
  return widths.map((value, index) => ({
    value: String(value),
    label: words ? (named[index]?.[0] ?? String(value)) : String(value),
  }));
}

const capital = (word: string) => (word[0]?.toUpperCase() ?? "") + word.slice(1);

/** Try it: the file played as a person would use the product. */
export function Player({
  file,
  at,
  mode,
  assetUrl,
  variant,
  onStop,
  onEdit,
  comment,
}: PlayerProps) {
  const [autoPlay, setAutoPlay] = useState(true);
  const modes = file.tokens.modes;
  const [own, setShown] = useState(mode);
  // A card follows Matter's theme, even mid-play, and has no switch of its own.
  const picked = variant === "card" ? mode : own;
  // An edit made while playing may remove the mode on show.
  const shown = picked && modes.includes(picked) ? picked : modes[0];
  // A timer waits while the person's pointer or focus is on the ways on, so picking another
  // outcome never races the clock.
  const [choosing, setChoosing] = useState(false);
  // While a note is being pointed or written, timers wait too; playing a journey back
  // leads the timers, so each step waits for it.
  const [noting, setNoting] = useState(false);
  const [replaying, setReplaying] = useState(false);
  // The width picked in the switch; a screen not drawn at it plays at its own.
  const [pickedWidth, setWidth] = useState<number>();
  const player = usePlayer(file, at, autoPlay && !choosing && !noting && !replaying, pickedWidth);
  const journeys = useJourneys(file, player, onEdit);
  useEffect(() => setReplaying(journeys.replaying), [journeys.replaying]);
  const { state, now } = player;
  const [hinting, setHinting] = useState(0);
  const room = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLElement>(null);
  const space = useRoom(room);
  // In the hand it fills the phone, over the head, the bar and all.
  const inHand = useInHand();
  const full = inHand && variant === "window" && onStop !== undefined;
  const phone = usePhoneRoom(room);
  // Whether the keyboard's focus is in the player, so a step that removes the focused
  // part (a pressed layer, a way-on button) hands it to the new screen, not the page.
  const focused = useRef(false);

  // In the hand Back ends a recording first, and asks what to call it: it isn't lost. A journey
  // played back it stops, as that has the screen, its steps listed again once it ends.
  const leave = () => {
    if (full && journeys.recording) journeys.stopRecording();
    else if (full && journeys.replaying) journeys.playback.stop();
    else onStop?.();
  };
  const listing = full && journeys.open && !journeys.recording && !journeys.replaying;
  useEscapeToClose(leave, Boolean(onStop) && !journeys.naming);

  useEffect(() => {
    if (!hinting) return;
    const timer = setTimeout(() => setHinting(0), HINT_MS);
    return () => clearTimeout(timer);
  }, [hinting]);

  const screen = state ? screenById(file, state.step.screen) : undefined;
  // A screen drawn at more widths plays at the one picked, while it has that width.
  const widths = screen ? [screen.w, ...extraWidths(screen)] : [];
  const width = screen && playWidth(screen, pickedWidth);
  // The field being typed in: a phone shows its keyboard until the focus leaves.
  const [typing, setTyping] = useState<string>();
  const hug = screen?.h === "hug";
  const measured = useHeight(art, now?.key);
  const filled = useMemo(
    () =>
      full && phone && screen && width !== undefined
        ? onPhone({ ...screen, w: width }, phone)
        : undefined,
    [full, phone, screen, width],
  );
  const drawn = filled?.screen ?? screen;
  const height = hug ? measured : (drawn?.h as number | undefined);
  const scale = filled?.scale ?? (screen ? fitScale(space, width ?? screen.w, height) : 1);

  const underStop =
    inHand &&
    variant === "card" &&
    screen !== undefined &&
    height !== undefined &&
    (width ?? screen.w) > height * REACHES_STOP;

  const stepKey = now?.key;
  // Restart counts, so restarting on the start screen draws it afresh.
  const [restarts, setRestarts] = useState(0);
  const restart = () => {
    setRestarts((count) => count + 1);
    player.restart();
  };
  const artKey = useArrivalKey(state?.step.screen, stepKey, restarts);
  useReplayEnter(art, stepKey, artKey);
  usePointing(art, stepKey, journeys.playback);
  // A new screen lands under a resting pointer: its pressable parts light on hover only once
  // the pointer moves over them, so nothing looks picked that wasn't.
  useLayoutEffect(() => {
    if (stepKey !== undefined) delete room.current?.dataset.moved;
  }, [stepKey]);
  useLayoutEffect(() => {
    if (stepKey === undefined || !focused.current) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    art.current?.focus({ preventScroll: true });
  }, [stepKey]);
  const onFocus = () => {
    focused.current = true;
  };
  const onBlur = (event: FocusEvent) => {
    const to = event.relatedTarget;
    if (to instanceof Node && !event.currentTarget.contains(to)) focused.current = false;
  };

  // Track active outgoing layer during dual-layer transitions (cleared once motion settles).
  const activeTransition = state?.transition;
  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [settledVisit, setSettledVisit] = useState(-1);
  const currentVisit = state?.visit ?? -1;
  useEffect(() => {
    if (reducedMotion || !activeTransition || activeTransition.kind === "instant") return;
    const timer = setTimeout(() => setSettledVisit(currentVisit), 280);
    return () => clearTimeout(timer);
  }, [activeTransition, currentVisit, reducedMotion]);
  const animating =
    !reducedMotion &&
    Boolean(activeTransition) &&
    activeTransition?.kind !== "instant" &&
    settledVisit !== currentVisit;
  const isOverlayKind =
    activeTransition?.kind === "sheet" ||
    activeTransition?.kind === "modal" ||
    activeTransition?.kind === "pop";
  const targetTree = screen ? stateTree(screen, state?.step.state) : undefined;
  const overlayInfo = targetTree ? findOverlayInfo(targetTree) : undefined;
  const targetUnder = screen ? underOf(screen, state?.step.state) : undefined;
  const targetIsOverlay = Boolean(
    activeTransition &&
      (targetUnder?.screen === activeTransition.from.screen ||
        (overlayInfo && targetTree?.fill === undefined)),
  );
  // Same-screen overlay state (root has fill): animate only [data-overlay] so base content stays steady.
  const incomingOverlayOnly = Boolean(
    isOverlayKind &&
      activeTransition?.dir === "forward" &&
      overlayInfo &&
      targetTree?.fill !== undefined,
  );
  const fromScreen =
    activeTransition &&
    (animating || (isOverlayKind && targetIsOverlay && activeTransition.dir === "forward"))
      ? screenById(file, activeTransition.from.screen)
      : undefined;
  const fromDrawn = useMemo(
    () => (full && phone && fromScreen ? onPhone(fromScreen, phone).screen : fromScreen),
    [full, phone, fromScreen],
  );
  const fromTree =
    fromScreen && activeTransition ? stateTree(fromScreen, activeTransition.from.state) : undefined;
  const fromOverlayInfo = fromTree ? findOverlayInfo(fromTree) : undefined;
  const fromUnder =
    fromScreen && activeTransition ? underOf(fromScreen, activeTransition.from.state) : undefined;
  const outgoingOverlayOnly = Boolean(
    isOverlayKind &&
      activeTransition?.dir === "back" &&
      fromOverlayInfo &&
      fromTree?.fill !== undefined,
  );
  const holdBackdrop =
    Boolean(fromScreen) &&
    isOverlayKind &&
    targetIsOverlay &&
    activeTransition?.dir === "forward" &&
    !now?.finished;
  const canDismissOverlay =
    Boolean(state?.history.length) &&
    !now?.finished &&
    (Boolean(overlayInfo || targetUnder) ||
      (isOverlayKind && activeTransition?.dir === "forward" && targetIsOverlay));
  const showOutgoing =
    Boolean(fromScreen) && !incomingOverlayOnly && (animating || holdBackdrop) && Boolean(screen);

  // Finished keeps what was typed on screen; nothing can be pressed (the screen is inert too).
  const play = useMemo<Play | undefined>(
    () =>
      state && now
        ? {
            pressable: now.finished ? nothing : now.pressable,
            labels: now.labels,
            onPress: player.press,
            values: state.values,
            onType: player.type,
            onFocusField: setTyping,
            ...(canDismissOverlay && { onDismiss: player.back }),
          }
        : undefined,
    [state, now, player.press, player.type, player.back, canDismissOverlay],
  );
  // A new step starts with the keyboard down.
  useEffect(() => setTyping(undefined), [now?.key]);

  // A press that reached the room missed every pressable part: light them up.
  const missed = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("input, textarea, [role=switch], [role=tab]")) return;
    if (now && !now.finished && now.pressable.size) setHinting((n) => n + 1);
    setTapped((on) => !on);
  };

  const title = now
    ? now.stateName === "Default"
      ? now.screenName
      : `${now.screenName} · ${now.stateName}`
    : "";
  const notes = usePlayNotes(
    comment,
    state && screen ? { state, screen, title, mode: shown ?? "light", width, height } : undefined,
    full,
  );
  // Begun to comment, Back leaves it whole: there is no playing before that to return to.
  useEscapeToClose(notes.toggle, full && notes.on && !comment?.startOn);
  // In the hand its bar comes with a tap that presses nothing, and for a step no press leads on
  // from; the next step takes it away.
  const [tapped, setTapped] = useState(false);
  useEffect(() => setTapped(false), [stepKey]);
  const waits =
    !now ||
    now.finished ||
    now.deadEnd ||
    (!now.pressable.size && now.prompts.length > 0 && !now.timers.length);
  useEscapeToClose(() => journeys.setOpen(false), listing && !journeys.naming);
  useBare(full && !tapped && !waits && !notes.on && !listing && !journeys.naming, leave);
  useEffect(() => setNoting(notes.on), [notes.on]);

  const ways = now && (
    <WayOn
      now={now}
      autoPlay={autoPlay}
      counting={player.counting}
      onFollow={player.follow}
      onTimer={player.skipTimer}
      onBack={player.back}
      onRestart={restart}
      onHint={() => setHinting((n) => n + 1)}
      most={space && space.w < NARROW_PLAYER ? WAYS_NARROW : WAYS_WIDE}
    />
  );
  return (
    <section
      className="screens-player"
      data-full={full || undefined}
      data-noting={(full && notes.on) || undefined}
      data-variant={variant}
      data-under-stop={underStop || undefined}
      data-journeys={onEdit && journeys.open && !full ? "" : undefined}
      aria-label="Try it"
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {/* A missed press lights what can be pressed; keys reach those parts by Tab, and
          "Show where to press" does the same. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer-only hint, see above */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pointer-only hint, see above */}
      <div
        ref={room}
        className="screens-player-room"
        data-hinting={hinting ? "" : undefined}
        data-tall={hug ? "" : undefined}
        onClick={missed}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse") event.currentTarget.dataset.moved = "";
        }}
      >
        {!state || !now ? (
          <ListState>Add a screen to try it.</ListState>
        ) : !screen ? (
          <ListState>
            This screen was removed.{" "}
            <Button size="sm" onClick={restart}>
              Restart
            </Button>
          </ListState>
        ) : (
          <div
            className="screens-player-device"
            data-transitioning={animating || undefined}
            style={{
              width: (width ?? screen.w) * scale,
              height: height === undefined ? undefined : height * scale,
            }}
          >
            {showOutgoing && fromScreen && activeTransition && (
              <div
                aria-hidden="true"
                inert
                className="screens-player-art screens-player-outgoing"
                data-transition={activeTransition.kind}
                data-dir={activeTransition.dir}
                data-overlay-only={outgoingOverlayOnly || undefined}
                data-settled={!animating || undefined}
                style={scale === 1 ? undefined : { transform: `scale(${scale})` }}
              >
                <Art
                  file={file}
                  screen={fromDrawn ?? fromScreen}
                  state={activeTransition.from.state}
                  mode={shown ?? "light"}
                  width={playWidth(fromScreen, pickedWidth)}
                  assetUrl={assetUrl}
                  still
                  inert
                  outgoing
                  hideUnder={Boolean(fromUnder && activeTransition.dir === "back")}
                />
              </div>
            )}
            {holdBackdrop && !overlayInfo?.scrim && (
              <div className="screens-player-backdrop" aria-hidden="true" />
            )}
            <section
              key={artKey}
              ref={art}
              tabIndex={-1}
              aria-label={title}
              className="screens-player-art screens-player-incoming"
              data-transition={reducedMotion ? "instant" : (activeTransition?.kind ?? "instant")}
              data-dir={activeTransition?.dir ?? player.direction}
              data-overlay-only={incomingOverlayOnly || undefined}
              style={scale === 1 ? undefined : { transform: `scale(${scale})` }}
            >
              <Art
                file={file}
                screen={drawn ?? screen}
                state={state.step.state}
                mode={shown ?? "light"}
                width={width}
                assetUrl={assetUrl}
                play={play}
                liveMotion
                inert={now.finished}
                // The phone's own keyboard is up, so none is drawn.
                typing={full ? undefined : typing}
                hideUnder={holdBackdrop}
              />
            </section>
            {notes.overlay}
          </div>
        )}
      </div>
      {notes.composer}
      {now && screen && !full && !notes.composer && (
        // biome-ignore lint/a11y/noStaticElementInteractions: pointer and focus here only pause the timer; the buttons inside are the controls
        <div
          className="screens-player-ways"
          onPointerEnter={() => setChoosing(true)}
          onPointerLeave={() => setChoosing(false)}
          onFocus={() => setChoosing(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setChoosing(false);
          }}
        >
          {ways}
        </div>
      )}
      {!full && (
        <div className="screens-player-bar" role="toolbar" aria-label="Playing">
          <Tooltip label="Back">
            <Button
              icon={<Glyph name="arrow-left" />}
              aria-label="Back"
              disabled={!now?.canBack}
              onClick={player.back}
            />
          </Tooltip>
          <Tooltip label="Restart">
            <Button
              icon={<Icon name="restart" />}
              aria-label="Restart"
              disabled={!state}
              onClick={restart}
            />
          </Tooltip>
          <span className="screens-player-title" title={title}>
            {title}
          </span>
          {variant === "window" && modes.length > 1 && shown && (
            <>
              <span className="screens-player-rule" />
              <Segmented
                label="Mode"
                className="screens-player-modes"
                value={shown}
                options={modes.map((value) => ({ value, label: capital(value) }))}
                onChange={setShown}
              />
            </>
          )}
          {variant === "window" && widths.length > 1 && width !== undefined && (
            <>
              <span className="screens-player-rule" />
              <Segmented
                label="Width"
                className="screens-player-modes"
                value={String(width)}
                options={widthOptions(file, widths)}
                onChange={(value) => setWidth(Number(value))}
              />
            </>
          )}
          <span className="screens-player-rule" />
          <span className="screens-player-auto">
            <span aria-hidden="true">Auto-play</span>
            <Switch label="Auto-play" checked={autoPlay} onChange={setAutoPlay} />
          </span>
          {/* Comment, Record and Journeys: one group of the bar's own acts. */}
          {notes.button && (
            <>
              <span className="screens-player-rule" />
              {notes.button}
            </>
          )}
          {onEdit && (
            <JourneyControls
              joined={Boolean(notes.button)}
              recording={journeys.recording}
              open={journeys.open}
              onRecord={journeys.record}
              onStop={journeys.stopRecording}
              onToggle={() => journeys.setOpen(!journeys.open)}
            />
          )}
        </div>
      )}
      {full && (
        <>
          <WindowActions
            {...(comment && {
              actions: [
                {
                  label: notes.on ? "Stop commenting" : "Comment on this step",
                  icon: "conversation",
                  pressed: notes.on,
                  onSelect: notes.toggle,
                },
              ],
            })}
            more={[
              [
                { label: "Back a step", disabled: !now?.canBack, onSelect: player.back },
                { label: "Restart", disabled: !state, onSelect: restart },
                {
                  label: "Auto-play",
                  pressed: autoPlay,
                  onSelect: () => setAutoPlay((on) => !on),
                },
              ],
              modes.length > 1
                ? modes.map((value) => ({
                    kind: "choice" as const,
                    label: capital(value),
                    checked: value === shown,
                    onSelect: () => setShown(value),
                  }))
                : [],
              widths.length > 1
                ? widthOptions(file, widths).map((option) => ({
                    kind: "choice" as const,
                    label: option.label,
                    checked: option.value === String(width),
                    onSelect: () => setWidth(Number(option.value)),
                  }))
                : [],
              onEdit
                ? [
                    journeys.recording
                      ? { label: "Stop recording", onSelect: journeys.stopRecording }
                      : { label: "Record a journey", onSelect: journeys.record },
                    { label: "Journeys", onSelect: () => journeys.setOpen(true) },
                  ]
                : [],
            ]}
          />
          {notes.on ? (
            <WindowDock
              label="Commenting"
              lead={{ label: "Done", icon: "check", onSelect: notes.toggle }}
            >
              <span>Tap a part to pin a note</span>
            </WindowDock>
          ) : (
            <WindowDock
              label="Playing"
              lead={{
                label: journeys.recording ? "Stop recording" : "Stop trying it",
                icon: "stop",
                ...(!journeys.recording && { quiet: true }),
                onSelect: leave,
              }}
            >
              <div className="screens-dock-ways">{ways}</div>
            </WindowDock>
          )}
        </>
      )}
      {onEdit && journeys.open && (listing || !full) && (
        <JourneyPanel
          file={file}
          replay={journeys.playback.replay}
          playing={journeys.playback.journey}
          recording={journeys.recording}
          path={player.path}
          onPlay={journeys.play}
          onList={journeys.playback.stop}
          onRecord={journeys.record}
          onSavePath={journeys.saveLast}
          onDelete={journeys.remove}
          onClose={() => journeys.setOpen(false)}
        />
      )}
      {journeys.naming && (
        <NameJourney
          suggested={journeys.suggested}
          problem={journeys.problem}
          onSave={journeys.save}
          onClose={journeys.cancelNaming}
        />
      )}
    </section>
  );
}
