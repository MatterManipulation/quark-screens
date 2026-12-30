import {
  type Everywhere,
  type On,
  OnEach,
  type QuarkClient,
  useCall,
  useComputer,
  useNavigate,
  useUnreached,
} from "@matter/sdk/window";
import {
  Button,
  Icon,
  ListState,
  SearchField,
  Tooltip,
  useInHand,
  useSidebar,
  WindowDock,
} from "@matter/ui";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Op } from "../../src/model/edit.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import {
  type DeletedSummary,
  Design,
  type FileSummary,
  Library as LibraryService,
} from "../../src/service.js";
import { Cover } from "../phone/Cover.js";
import type { views } from "../views.js";
import { ShareReview } from "./comments/ShareReview.js";
import { ExportDialog } from "./export/ExportDialog.js";
import { changedSince, fileOrder } from "./file-order.js";
import { Glyph } from "./glyph.js";
import { LibraryDeleted } from "./LibraryDeleted.js";
import { LibraryMenu } from "./LibraryMenu.js";
import { LibraryNotice } from "./LibraryNotice.js";
import { LibrarySafety } from "./LibrarySafety.js";
import "./library.css";
import { NameDialog } from "./NameDialog.js";
import { NewFileDialog } from "./NewFileDialog.js";
import { RowMenu } from "./RowMenu.js";
import { SaveVersionDialog } from "./SaveVersion.js";
import { ScreenList } from "./ScreenList.js";
import type { SaveState } from "./useDesign.js";
import { useLibraryCarry } from "./useLibraryCarry.js";

/** One computer's live library state, as `useEverywhere(Library.files)` provides it. */
export type FilesState = {
  readonly files: readonly FileSummary[];
  readonly assets: string;
  readonly trash: readonly DeletedSummary[];
};

export type FileAct =
  | "rename"
  | "copy"
  | "version"
  | "versions"
  | "review"
  | "export"
  | "save"
  | "archive"
  | "delete";

type Props = {
  readonly everywhere: readonly Everywhere<FilesState>[];
  readonly current: string | undefined;
  readonly doc: DesignFile | undefined;
  readonly save: SaveState;
  readonly screen: string | undefined;
  readonly tree: Node | undefined;
  readonly selected: ReadonlySet<string>;
  readonly onFile: (id: string, screen?: string) => void;
  readonly onDeletedCurrent: (next: string | undefined) => void;
  readonly onVersions: (file: FileSummary) => void;
  readonly onSay: (words: string) => void;
  readonly onScreen: (screen: Screen) => void;
  readonly onLayer: (layer: string, extend: boolean) => void;
  readonly onAddScreen: (page: string) => void;
  /** The chosen screen's state, where layer moves and renames land. */
  readonly state: string | undefined;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  /** Shows a screen an act in the list made or moved. */
  readonly onGoTo: (screen: string) => void;
  /** For Export… and Save/Open a copy…: Matter's chooser on the window's computer. */
  readonly client: QuarkClient;
  /** Why the open file's screens may not be changed from here now (a past Version shows). */
  readonly locked?: string;
  readonly showingComponents?: boolean;
  readonly onComponents?: () => void;
  /** In the hand, the open file's acts for its own page's "…". */
  readonly fileAct?: RefObject<((act: FileAct) => void) | undefined>;
};

/** What can be done to a file: its row's menu, and in the hand its own page's "…" too. */
export function fileGroups(file: FileSummary, own: boolean, onAct: (act: FileAct) => void) {
  return [
    [
      { label: "Rename…", icon: "edit" as const, onSelect: () => onAct("rename") },
      { label: "Duplicate", icon: "copy" as const, onSelect: () => onAct("copy") },
      { label: "Save a version…", icon: "history" as const, onSelect: () => onAct("version") },
      ...(own
        ? [{ label: "Versions…", icon: "history" as const, onSelect: () => onAct("versions") }]
        : []),
      { label: "Share for review…", icon: "share" as const, onSelect: () => onAct("review") },
      ...(own
        ? [
            { label: "Export…", icon: "file" as const, onSelect: () => onAct("export") },
            { label: "Save a copy…", icon: "arrowDown" as const, onSelect: () => onAct("save") },
          ]
        : []),
    ],
    [
      {
        label: file.archived ? "Restore from archive" : "Archive",
        icon: "folder" as const,
        onSelect: () => onAct("archive"),
      },
      { label: "Delete", icon: "delete" as const, danger: true, onSelect: () => onAct("delete") },
    ],
  ];
}

function FileRow({
  file,
  own,
  active,
  expanded,
  away,
  changed,
  onOpen,
  onAct,
  onMenu,
  children,
}: {
  file: FileSummary;
  own: boolean;
  active: boolean;
  expanded?: boolean;
  away: boolean;
  changed: boolean;
  onOpen: () => void;
  onAct: (act: FileAct) => void;
  onMenu: (open: boolean) => void;
  children?: ReactNode;
}) {
  const label = `Actions for ${file.title}`;
  const waitingId = useId();
  return (
    <li className="screens-file" data-open={active || undefined}>
      <div className="screens-row screens-file-row" aria-current={active ? "true" : undefined}>
        <button
          type="button"
          className="screens-row-pick"
          aria-expanded={expanded}
          aria-describedby={file.proposal ? waitingId : undefined}
          onClick={onOpen}
        >
          <span className="screens-file-title">
            {active && (
              <Glyph
                name="chevron-right"
                size={12}
                className={
                  expanded ? "screens-file-chevron screens-turned" : "screens-file-chevron"
                }
              />
            )}
            <span className="screens-row-title">{file.title}</span>
            {changed && (
              <span className="screens-row-changed" role="img" aria-label="Changed elsewhere" />
            )}
          </span>
        </button>
        {file.proposal && (
          <Tooltip label="A change waits for you">
            <span
              id={waitingId}
              className="screens-row-waiting"
              role="img"
              aria-label="A change waits for you"
            />
          </Tooltip>
        )}
        {!away && <RowMenu label={label} onOpen={onMenu} groups={fileGroups(file, own, onAct)} />}
      </div>
      {children}
    </li>
  );
}

/** Files changed elsewhere since this window saw them; the open one and one just left are seen. */
function useChanged(files: readonly FileSummary[], open: string | undefined): ReadonlySet<string> {
  const seen = useRef<ReadonlyMap<string, number>>(new Map());
  const left = useRef<{ id: string; at: number } | undefined>(undefined);
  const was = useRef(open);
  if (was.current !== open) {
    if (was.current) left.current = { id: was.current, at: Date.now() };
    was.current = open;
  }
  const recent = new Set(open ? [open] : []);
  if (left.current && Date.now() - left.current.at < 4000) recent.add(left.current.id);
  const result = changedSince(files, seen.current, recent);
  seen.current = result.seen;
  return result.changed;
}

/** Per-computer `+` button rendered on a computer's heading line by `OnEach`'s `beside`. */
function ComputerAdd({ name, onAdd }: { readonly name: string; readonly onAdd: () => void }) {
  const computer = useComputer();
  if (computer?.reached === false) return null;
  const label = `New file on ${name}`;
  return (
    <Tooltip label={label}>
      <Button size="xs" icon={<Icon name="add" />} aria-label={label} onClick={onAdd} />
    </Tooltip>
  );
}

/** One computer's files, Archived, Deleted and dialogs, drawn inside `<On>` for that computer. */
function ComputerLibrary({
  name,
  own,
  named,
  files,
  trash,
  query,
  pointing,
  unreachedCount,
  creating,
  onCancelCreate,
  current,
  doc,
  save,
  screen,
  tree,
  selected,
  state,
  onFile,
  onDeletedCurrent,
  onVersions,
  onSaveCopy,
  onExport,
  onSay,
  onScreen,
  onLayer,
  onAddScreen,
  onApply,
  onGoTo,
  locked,
  showingComponents,
  onComponents,
  fileAct,
  assets,
  client,
}: {
  readonly name: string;
  readonly own: boolean;
  readonly named: boolean;
  readonly files: readonly FileSummary[];
  readonly trash: readonly DeletedSummary[];
  readonly query: string;
  readonly pointing: boolean;
  readonly unreachedCount: number;
  readonly creating: boolean;
  readonly onCancelCreate: () => void;
  readonly current: string | undefined;
  readonly doc: DesignFile | undefined;
  readonly save: SaveState;
  readonly screen: string | undefined;
  readonly tree: Node | undefined;
  readonly selected: ReadonlySet<string>;
  readonly state: string | undefined;
  readonly onFile: (id: string, screen?: string) => void;
  readonly onDeletedCurrent: (next: string | undefined) => void;
  readonly onVersions: (file: FileSummary) => void;
  readonly onSaveCopy: (file: FileSummary) => void;
  readonly onExport: (file: FileSummary) => void;
  readonly onSay: (words: string) => void;
  readonly onScreen: (screen: Screen) => void;
  readonly onLayer: (layer: string, extend: boolean) => void;
  readonly onAddScreen: (page: string) => void;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  readonly onGoTo: (screen: string) => void;
  readonly locked?: string;
  readonly showingComponents?: boolean;
  readonly onComponents?: () => void;
  readonly fileAct?: Props["fileAct"];
  /** Where its designs' pictures are, for their covers. */
  readonly assets: string;
  readonly client: QuarkClient;
}) {
  const inHand = useInHand();
  const computer = useComputer();
  const away = computer?.reached === false;
  const navigate = useNavigate<typeof views>();
  const sidebar = useSidebar();
  const create = useCall(Design.create);
  const rename = useCall(LibraryService.rename);
  const copy = useCall(LibraryService.copy);
  const archive = useCall(LibraryService.archive);
  const remove = useCall(LibraryService.remove);
  const [renaming, setRenaming] = useState<FileSummary>();
  const [versioning, setVersioning] = useState<FileSummary>();
  const [sharing, setSharing] = useState<FileSummary>();
  const [menus, setMenus] = useState<ReadonlySet<string>>(new Set());
  const [showArchived, setShowArchived] = useState(false);
  const [collapsedId, setCollapsedId] = useState<string | undefined>();

  // Latest values read when an async act finishes, so switching computers mid-call never
  // redirects the destination window or selects a stale replacement.
  const ownRef = useRef(own);
  ownRef.current = own;
  const currentRef = useRef(current);
  currentRef.current = current;
  const filesRef = useRef(files);
  filesRef.current = files;

  // Close open mutation dialogs if this computer goes away.
  useEffect(() => {
    if (!away) return;
    setRenaming(undefined);
    setVersioning(undefined);
    setSharing(undefined);
    if (creating) onCancelCreate();
  }, [away, creating, onCancelCreate]);

  const needle = query.trim().toLowerCase();
  const openId = own ? current : undefined;
  const order = useRef<readonly string[] | undefined>(undefined);
  // The open file keeps its place while open; opening another sorts the list again.
  const openWas = useRef(openId);
  const reopened = openWas.current !== openId;
  openWas.current = openId;
  order.current = fileOrder(
    files,
    order.current,
    pointing || menus.size > 0,
    reopened ? undefined : openId,
  );
  const place = new Map(order.current.map((id, index) => [id, index]));
  const sorted = [...files].sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
  const changed = useChanged(files, openId);
  const visible = sorted.filter((file) =>
    needle ? file.title.toLowerCase().includes(needle) : !file.archived,
  );
  const archived = needle ? [] : sorted.filter((file) => file.archived);

  const onMenu = (id: string, open: boolean) =>
    setMenus((set) => {
      if (set.has(id) === open) return set;
      const next = new Set(set);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  const openFile = (id: string, screenId?: string) => {
    sidebar.picked();
    if (ownRef.current) onFile(id, screenId);
    else navigate("main", { at: screenId ? `${id}/${screenId}` : id });
  };

  /** Opens the file created, duplicated or restored by an async act on this computer,
   * unless the person already switched the window away from this computer while it ran. */
  const openAfterAct = (startedOwn: boolean, id: string, screenId?: string) => {
    if (startedOwn && !ownRef.current) return;
    openFile(id, screenId);
  };

  const handleAct = async (file: FileSummary, act: FileAct) => {
    if (away) return;
    if (act === "export") return ownRef.current ? onExport(file) : undefined;
    if (act === "save") return ownRef.current ? onSaveCopy(file) : undefined;
    if (act === "versions") {
      if (!ownRef.current) return;
      sidebar.picked();
      return onVersions(file);
    }
    if (act === "rename") return setRenaming(file);
    if (act === "version") return setVersioning(file);
    if (act === "review") return setSharing(file);
    if (act === "copy") {
      const startedOwn = ownRef.current;
      const result = await copy.run({ file: file.id });
      if (result.ok) openAfterAct(startedOwn, result.value.id);
      return;
    }
    if (act === "archive") {
      void archive.run({ file: file.id, archived: !file.archived });
      return;
    }
    // Delete moves the file to Deleted, from where the library restores it.
    const result = await remove.run({ file: file.id });
    if (!result.ok) return;
    if (ownRef.current && file.id === currentRef.current) {
      const next = filesRef.current.find((item) => item.id !== file.id && !item.archived)?.id;
      onDeletedCurrent(next);
      sidebar.showList();
    }
    onSay(`Moved ${file.title} to Deleted`);
  };

  const openOne = own ? files.find((file) => file.id === current) : undefined;
  useLayoutEffect(() => {
    if (fileAct && own) fileAct.current = (act) => openOne && void handleAct(openOne, act);
  });

  const rows = (list: readonly FileSummary[]) =>
    list.map((file) => {
      if (inHand)
        return (
          <Cover
            key={file.id}
            file={file}
            active={own && file.id === current}
            assets={assets}
            client={own ? client : undefined}
            groups={away ? undefined : fileGroups(file, own, (act) => void handleAct(file, act))}
            onOpen={() => openFile(file.id)}
            onMenu={(open) => onMenu(file.id, open)}
          />
        );
      const active = own && file.id === current;
      const expanded = active ? collapsedId !== file.id : undefined;
      return (
        <FileRow
          key={file.id}
          file={file}
          own={own}
          active={active}
          expanded={expanded}
          away={away}
          changed={!active && changed.has(file.id)}
          onOpen={() => {
            if (active) {
              setCollapsedId((prev) => (prev === file.id ? undefined : file.id));
              return;
            }
            setCollapsedId(undefined);
            openFile(file.id);
          }}
          onAct={(act) => void handleAct(file, act)}
          onMenu={(open) => onMenu(file.id, open)}
        >
          {active && expanded && doc && (
            <ScreenList
              doc={doc}
              screen={screen}
              tree={tree}
              selected={selected}
              state={state}
              onScreen={onScreen}
              onLayer={onLayer}
              onAddScreen={onAddScreen}
              onApply={onApply}
              onGoTo={onGoTo}
              locked={locked}
              showingComponents={showingComponents}
              onComponents={
                onComponents &&
                (() => {
                  sidebar.picked();
                  onComponents();
                })
              }
            />
          )}
        </FileRow>
      );
    });

  return (
    <div className="screens-computer" data-away={away || undefined}>
      {visible.length === 0 ? (
        named ? (
          <ListState tone="muted" className="screens-empty">
            {needle ? "No matching files." : "No files yet."}
          </ListState>
        ) : needle ? (
          <ListState className="screens-empty">
            {unreachedCount > 0
              ? `No file on this computer is called “${query.trim()}”.`
              : `No file is called “${query.trim()}”.`}
          </ListState>
        ) : unreachedCount === 0 ? (
          <ListState className="screens-empty">
            No files yet. Add one with +, or ask Matter to design one.
          </ListState>
        ) : (
          <ListState tone="muted" className="screens-empty">
            No files on this computer yet.
          </ListState>
        )
      ) : (
        <ul className={inHand ? "screens-covers" : "screens-files"}>{rows(visible)}</ul>
      )}
      {archived.length > 0 && (
        <div className="screens-archived">
          <button
            type="button"
            className="screens-archived-toggle"
            aria-expanded={showArchived}
            onClick={() => setShowArchived(!showArchived)}
          >
            <Glyph
              name="chevron-right"
              size={12}
              className={showArchived ? "screens-turned" : undefined}
            />
            Archived
          </button>
          {showArchived && (
            <ul className={inHand ? "screens-covers" : "screens-files"}>{rows(archived)}</ul>
          )}
        </div>
      )}
      <LibraryDeleted
        trash={trash}
        away={away}
        onRestored={(id, startedOwn) => openAfterAct(startedOwn, id)}
        own={own}
      />
      {creating && !away && (
        <NewFileDialog
          title={named ? `New file on ${name}` : "New file"}
          busy={create.busy}
          problem={create.problem}
          onCancel={onCancelCreate}
          onDone={async (title, start) => {
            if (away) return;
            const startedOwn = ownRef.current;
            const result = await create.run({ title, start });
            if (result.ok) {
              const made = result.value as { file: string; screen: string };
              onCancelCreate();
              openAfterAct(startedOwn, made.file, made.screen);
            }
          }}
        />
      )}
      {renaming && !away && (
        <NameDialog
          title="Rename file"
          label="File name"
          action="Rename"
          name={renaming.title}
          busy={rename.busy}
          problem={rename.problem}
          onCancel={() => setRenaming(undefined)}
          onDone={async (title) => {
            if (away) return;
            if ((await rename.run({ file: renaming.id, title })).ok) setRenaming(undefined);
          }}
        />
      )}
      {versioning && !away && (
        <SaveVersionDialog
          file={versioning.id}
          edits={own && versioning.id === current ? save : undefined}
          onClose={() => setVersioning(undefined)}
        />
      )}
      {sharing && !away && (
        <ShareReview
          file={sharing.id}
          title={sharing.title}
          rev={sharing.rev}
          onClose={() => setSharing(undefined)}
        />
      )}
    </div>
  );
}

/** Window-owner carry actions (Open a copy, Save a copy, safety copies) and notice,
 * keyed by `ownOn` so each computer has isolated `useCall` handles and notices. */
function OwnCarry({
  client,
  menuLabel,
  disabled,
  saveCopyRef,
  onRestore,
  onOpened,
}: {
  readonly client: QuarkClient;
  readonly menuLabel: string;
  readonly disabled: boolean;
  readonly saveCopyRef: { current: ((file: FileSummary) => void) | undefined };
  readonly onRestore: () => void;
  readonly onOpened: (id: string) => void;
}) {
  const carry = useLibraryCarry(client, onOpened);
  const saveCopy = carry.saveCopy;
  useLayoutEffect(() => {
    const handler = (file: FileSummary) => void saveCopy(file);
    saveCopyRef.current = handler;
    return () => {
      if (saveCopyRef.current === handler) saveCopyRef.current = undefined;
    };
  }, [saveCopy, saveCopyRef]);
  return (
    <>
      <LibraryMenu
        label={menuLabel}
        disabled={disabled}
        onOpenCopy={() => void carry.openCopy()}
        onRestore={onRestore}
      />
      {carry.notice && (
        <div className="screens-library-notice-slot">
          <LibraryNotice notice={carry.notice} client={client} onDismiss={carry.dismiss} />
        </div>
      )}
    </>
  );
}

export function Library(props: Props) {
  const [query, setQuery] = useState("");
  // Held while the pointer is over the list: nothing moves under it.
  const [pointing, setPointing] = useState(false);
  const [creatingOn, setCreatingOn] = useState<On>();
  const [exporting, setExporting] = useState<{
    readonly on: string;
    readonly file: FileSummary;
  }>();
  const [restoringOn, setRestoringOn] = useState<string>();
  const saveCopyRef = useRef<((file: FileSummary) => void) | undefined>(undefined);
  const sidebar = useSidebar();
  const computer = useComputer();
  const ownOn = computer?.on ?? "";
  const unreached = useUnreached();
  const ownAway = computer?.reached === false;
  const named = props.everywhere.some((each) => !each.own);
  const ownEntry = props.everywhere.find((each) => each.own);
  const ownReady = ownEntry?.read.state === "ready";

  // Clear creatingOn if its computer ceases to be ready and reached.
  const canCreateOn =
    creatingOn !== undefined &&
    props.everywhere.some((each) => each.on === creatingOn && each.read.state === "ready") &&
    !unreached.some((each) => each.on === creatingOn);
  useEffect(() => {
    if (creatingOn !== undefined && !canCreateOn) setCreatingOn(undefined);
  }, [creatingOn, canCreateOn]);

  // Close own-computer dialogs whenever the window switches to another computer or goes away.
  const activeExport = !ownAway && exporting && exporting.on === ownOn ? exporting.file : undefined;
  const activeRestore = !ownAway && restoringOn === ownOn;
  useEffect(() => {
    if (exporting && (exporting.on !== ownOn || ownAway)) setExporting(undefined);
    if (restoringOn !== undefined && (restoringOn !== ownOn || ownAway)) setRestoringOn(undefined);
  }, [ownOn, ownAway, exporting, restoringOn]);

  // A file brought in (Open a copy, Restore, Bring back) opens, as a new file does.
  const openBrought = (id: string) => {
    setRestoringOn(undefined);
    sidebar.picked();
    props.onFile(id);
  };

  // A computer with nothing in it, Deleted included, isn't listed in the hand, while another
  // has files; it is while a file is made there, as its part holds the dialog and the call.
  const inHand = useInHand();
  const filled = (each: (typeof props.everywhere)[number]) =>
    each.on === creatingOn || each.read.state !== "ready" || each.read.value.files.length > 0;
  const listed =
    inHand && props.everywhere.some(filled)
      ? props.everywhere.filter(
          (each) =>
            filled(each) || (each.read.state === "ready" && each.read.value.trash.length > 0),
        )
      : props.everywhere;
  const search = (
    <SearchField
      label="Search files"
      placeholder="Search"
      variant="quiet"
      value={query}
      onValue={setQuery}
    />
  );
  const cannotCreate = ownAway || !ownReady;
  const create = () => ownEntry && ownReady && setCreatingOn(ownEntry.on);

  const menuLabel =
    named && computer?.name
      ? `Open or restore a file on ${computer.name}`
      : "Open or restore a file";

  return (
    <nav
      className="screens-library"
      data-hand={inHand || undefined}
      aria-label="Design files"
      onPointerEnter={() => setPointing(true)}
      onPointerLeave={() => setPointing(false)}
    >
      <div className="screens-library-head">
        {!inHand && search}
        {!named && !inHand && (
          <Tooltip label="New file">
            <Button
              icon={<Icon name="add" />}
              aria-label="New file"
              disabled={cannotCreate}
              onClick={create}
            />
          </Tooltip>
        )}
        <OwnCarry
          key={ownOn}
          client={props.client}
          menuLabel={menuLabel}
          disabled={ownAway}
          saveCopyRef={saveCopyRef}
          onRestore={() => setRestoringOn(ownOn)}
          onOpened={openBrought}
        />
      </div>
      <OnEach
        of={listed}
        beside={(each) => <ComputerAdd name={each.name} onAdd={() => setCreatingOn(each.on)} />}
      >
        {(each) => (
          <ComputerLibrary
            name={each.name}
            own={each.own}
            named={each.named}
            files={each.value.files}
            trash={each.value.trash}
            query={query}
            pointing={pointing}
            unreachedCount={unreached.length}
            creating={canCreateOn && creatingOn === each.on}
            onCancelCreate={() => setCreatingOn(undefined)}
            current={props.current}
            doc={props.doc}
            save={props.save}
            screen={props.screen}
            tree={props.tree}
            selected={props.selected}
            state={props.state}
            onFile={props.onFile}
            onDeletedCurrent={props.onDeletedCurrent}
            onVersions={props.onVersions}
            onSaveCopy={(file) => saveCopyRef.current?.(file)}
            onExport={(file) => setExporting({ on: ownOn, file })}
            onSay={props.onSay}
            onScreen={props.onScreen}
            onLayer={props.onLayer}
            onAddScreen={props.onAddScreen}
            onApply={props.onApply}
            onGoTo={props.onGoTo}
            locked={props.locked}
            showingComponents={props.showingComponents}
            onComponents={props.onComponents}
            fileAct={props.fileAct}
            assets={each.value.assets}
            client={props.client}
          />
        )}
      </OnEach>
      {inHand && (
        <WindowDock
          label="Designs"
          lead={{
            label: "New file",
            icon: "add",
            disabled: cannotCreate,
            onSelect: () => create(),
          }}
        >
          {search}
        </WindowDock>
      )}
      {activeRestore && (
        <LibrarySafety key={ownOn} onClose={() => setRestoringOn(undefined)} onBack={openBrought} />
      )}
      {activeExport && (
        <ExportDialog
          key={`${ownOn}:${activeExport.id}`}
          file={activeExport}
          client={props.client}
          onClose={() => setExporting(undefined)}
        />
      )}
    </nav>
  );
}
