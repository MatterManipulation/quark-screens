import { Button, Icon, Tooltip, WindowActions, WindowDock } from "@matter/ui";
import type { ComponentProps } from "react";
import type { FileSummary } from "../../src/service.js";
import { ActNote } from "./ActNote.js";
import { ClashNotice } from "./ClashNotice.js";
import { ShareReview } from "./comments/ShareReview.js";
import { Dock, modeLabel, PhoneDock } from "./Dock.js";
import type { LayerKind } from "./layer-acts.js";
import { NameDialog } from "./NameDialog.js";
import { SaveVersionDialog } from "./SaveVersion.js";
import type { SaveState } from "./useDesign.js";

type Action = NonNullable<ComponentProps<typeof WindowActions>["actions"]>[number];
type ActNoteProp = ComponentProps<typeof ActNote>["note"];
type ClashResolve = ComponentProps<typeof ClashNotice>["onResolve"];
type DialogProblem = ComponentProps<typeof NameDialog>["problem"];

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

export function EditorNotice({
  save,
  notice,
  onResolve,
  onReload,
  onDismiss,
}: {
  readonly save: SaveState;
  readonly notice: string | undefined;
  readonly onResolve: ClashResolve;
  readonly onReload: () => void;
  readonly onDismiss: () => void;
}) {
  if (save.kind === "clash") return <ClashNotice names={save.names} onResolve={onResolve} />;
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

export function EditorDialogs({
  fileId,
  save,
  naming,
  createBusy,
  createProblem,
  onCancelNew,
  onCreate,
  renaming,
  renameProblem,
  onCancelRename,
  onRename,
  versioning,
  onCloseVersion,
  sharing,
  onCloseShare,
}: {
  readonly fileId: string | undefined;
  readonly save: SaveState;
  readonly naming: boolean;
  readonly createBusy: boolean;
  readonly createProblem: DialogProblem;
  readonly onCancelNew: () => void;
  readonly onCreate: (title: string) => void | Promise<void>;
  readonly renaming: FileSummary | undefined;
  readonly renameProblem: DialogProblem;
  readonly onCancelRename: () => void;
  readonly onRename: (title: string) => void | Promise<void>;
  readonly versioning: FileSummary | undefined;
  readonly onCloseVersion: () => void;
  readonly sharing: FileSummary | undefined;
  readonly onCloseShare: () => void;
}) {
  return (
    <>
      {naming && (
        <NameDialog
          title="New file"
          label="File name"
          action="Create"
          name="Untitled"
          busy={createBusy}
          problem={createProblem}
          onCancel={onCancelNew}
          onDone={onCreate}
        />
      )}
      {renaming && (
        <NameDialog
          title="Rename file"
          label="File name"
          action="Rename"
          name={renaming.title}
          problem={renameProblem}
          onCancel={onCancelRename}
          onDone={onRename}
        />
      )}
      {versioning && (
        <SaveVersionDialog
          file={versioning.id}
          edits={versioning.id === fileId ? save : undefined}
          onClose={onCloseVersion}
        />
      )}
      {sharing && (
        <ShareReview
          file={sharing.id}
          title={sharing.title}
          rev={sharing.rev}
          onClose={onCloseShare}
        />
      )}
    </>
  );
}
