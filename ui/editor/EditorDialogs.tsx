import { Button, Icon, Tooltip, WindowActions, WindowDock } from "@matter/ui";
import { type ComponentProps, useEffect, useState } from "react";
import { ActNote } from "./ActNote.js";
import { ClashNotice } from "./ClashNotice.js";
import { Dock, modeLabel, PhoneDock } from "./Dock.js";
import type { LayerKind } from "./layer-acts.js";
import type { SaveState } from "./useDesign.js";

type Action = NonNullable<ComponentProps<typeof WindowActions>["actions"]>[number];
type ActNoteProp = ComponentProps<typeof ActNote>["note"];
type ClashResolve = ComponentProps<typeof ClashNotice>["onResolve"];

export function EditorLead({
  note,
  compact,
  hasDoc,
  playing,
  onVersion,
  backFirst,
  tryIt,
  stopIt,
  backToBoard,
  undoIt,
  canRedo,
  onRedo,
  onShowDesign,
  inspecting,
  onToggleInspect,
  onFind,
  modes,
  mode,
  onMode,
}: {
  readonly note: ActNoteProp;
  readonly compact: boolean;
  readonly hasDoc: boolean;
  readonly playing: boolean;
  readonly onVersion: boolean;
  readonly backFirst: string;
  readonly tryIt: Action;
  readonly stopIt: Action;
  readonly backToBoard: Action;
  readonly undoIt: Action;
  readonly canRedo: string | boolean | undefined;
  readonly onRedo: () => void;
  readonly onShowDesign: () => void;
  readonly inspecting: boolean;
  readonly onToggleInspect: () => void;
  readonly onFind: () => void;
  readonly modes: readonly string[];
  readonly mode: string;
  readonly onMode: (value: string) => void;
}) {
  const unavailable = !hasDoc || playing ? "Open a file first" : onVersion ? backFirst : undefined;
  return (
    <div className="screens-lead">
      <ActNote note={note} />
      {/* Try it is always there, so it is a glyph, not the filled lead: the one filled
          button stays for the act that moves the work on (Keep). */}
      <WindowActions
        {...(compact
          ? { lead: playing && hasDoc ? backToBoard : tryIt, actions: [undoIt] }
          : { actions: [playing && hasDoc ? stopIt : tryIt, undoIt] })}
        more={[
          [
            {
              label: "Redo",
              disabled: onVersion ? backFirst : canRedo ? undefined : "Nothing to redo",
              onSelect: onRedo,
            },
            { label: "Show the design panel", disabled: unavailable, onSelect: onShowDesign },
            {
              label: "Inspect",
              pressed: inspecting,
              disabled: unavailable,
              onSelect: onToggleInspect,
            },
            { label: "Find and replace", disabled: unavailable, onSelect: onFind },
          ],
          modes.length > 1
            ? modes.map((value) => ({
                kind: "choice" as const,
                label: modeLabel(value),
                checked: value === mode,
                onSelect: () => onMode(value),
              }))
            : [],
        ]}
      />
    </div>
  );
}

export function EditorDocks({
  compact,
  finger,
  sheet,
  hasDoc,
  comparing,
  playing,
  onVersion,
  narrow,
  modes,
  mode,
  onMode,
  canInsert,
  onAddScreen,
  onInsert,
  commenting,
  hasOpenNotes,
  openNotesCount,
  onShowNotes,
  onComment,
  inspecting,
  onInspect,
  onZoom,
  onFit,
  tryIt,
  backToBoard,
  onPrevious,
  onNext,
}: {
  readonly compact: boolean;
  readonly finger: boolean;
  readonly sheet: boolean;
  readonly hasDoc: boolean;
  readonly comparing: boolean;
  readonly playing: boolean;
  readonly onVersion: boolean;
  readonly narrow: boolean;
  readonly modes: readonly string[];
  readonly mode: string;
  readonly onMode: (value: string) => void;
  readonly canInsert: boolean;
  readonly onAddScreen: () => void;
  readonly onInsert: (kind: LayerKind) => void;
  readonly commenting: boolean;
  readonly hasOpenNotes: boolean;
  readonly openNotesCount: number;
  readonly onShowNotes: () => void;
  readonly onComment: () => void;
  readonly inspecting: boolean;
  readonly onInspect: () => void;
  readonly onZoom: (factor: number) => void;
  readonly onFit: () => void;
  readonly tryIt: Action;
  readonly backToBoard: Action;
  readonly onPrevious: (() => void) | undefined;
  readonly onNext: (() => void) | undefined;
}) {
  const onBoard = hasDoc && !comparing && !onVersion;
  return (
    <>
      {compact && commenting && !playing && onBoard && (
        <div className="screens-board-hint">
          <span role="status">{finger ? "Tap" : "Click"} a part to pin a note</span>
          {sheet && (
            <Button size="sm" variant="ghost" onClick={onShowNotes}>
              {openNotesCount > 0 ? `Notes (${openNotesCount})` : "Notes"}
            </Button>
          )}
        </div>
      )}
      {onBoard && compact && !playing && (
        <PhoneDock
          lead={tryIt}
          onPrevious={onPrevious}
          onNext={onNext}
          canInsert={canInsert}
          onAddScreen={onAddScreen}
          onInsert={onInsert}
          commenting={commenting}
          hasOpenNotes={hasOpenNotes}
          onComment={onComment}
        />
      )}
      {onBoard && !compact && (
        <Dock
          narrow={narrow}
          modes={modes}
          mode={mode}
          onMode={onMode}
          canInsert={canInsert}
          onAddScreen={onAddScreen}
          onInsert={onInsert}
          commenting={commenting}
          hasOpenNotes={hasOpenNotes}
          onComment={onComment}
          inspecting={inspecting}
          onInspect={onInspect}
          onZoom={onZoom}
          onFit={onFit}
        />
      )}
      {compact && playing && hasDoc && (
        <WindowDock label="Playing">
          <Button
            className="screens-dock-back"
            icon={<Icon name="arrowLeft" />}
            onClick={backToBoard.onSelect}
          >
            {backToBoard.label}
          </Button>
        </WindowDock>
      )}
    </>
  );
}

/** A cut shorter than this goes by without a word. */
const WAITING_AFTER_MS = 500;

/** Whether an edit has waited for its computer to be reached: true until it is saved. */
function useWaiting(saving: boolean, away: boolean): boolean {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!saving) return setWaiting(false);
    if (!away) return;
    const timer = setTimeout(() => setWaiting(true), WAITING_AFTER_MS);
    return () => clearTimeout(timer);
  }, [saving, away]);
  return waiting && saving;
}

export function EditorNotice({
  save,
  away,
  notice,
  onResolve,
  onReload,
  onDismiss,
}: {
  readonly save: SaveState;
  /** The file's computer can't be reached now. */
  readonly away: boolean;
  readonly notice: string | undefined;
  readonly onResolve: ClashResolve;
  readonly onReload: () => void;
  readonly onDismiss: () => void;
}) {
  const waiting = useWaiting(save.kind === "saving", away);
  if (save.kind === "clash") return <ClashNotice names={save.names} onResolve={onResolve} />;
  if (waiting)
    return (
      <div className="screens-notice" role="status">
        <span>Not saved yet. Keep Matter open.</span>
      </div>
    );
  if (!notice && save.kind !== "failed") return null;
  return (
    <div className="screens-notice" role="status">
      <span>{save.kind === "failed" ? save.message : notice}</span>
      {save.kind === "failed" ? (
        <Button size="sm" onClick={onReload}>
          Open the latest
        </Button>
      ) : (
        <Tooltip label="Dismiss">
          <Button size="xs" icon={<Icon name="close" />} aria-label="Dismiss" onClick={onDismiss} />
        </Tooltip>
      )}
    </div>
  );
}
