import type { QuarkClient } from "@matter/sdk/window";
import { Button, Icon, ListState, SearchField, Tooltip, useSidebar } from "@matter/ui";
import { type ReactNode, useRef, useState } from "react";
import type { Op } from "../../src/model/edit.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import type { DeletedSummary, FileSummary } from "../../src/service.js";
import { ExportDialog } from "./export/ExportDialog.js";
import { changedSince, fileOrder } from "./file-order.js";
import { Glyph } from "./glyph.js";
import { LibraryDeleted } from "./LibraryDeleted.js";
import { LibraryMenu } from "./LibraryMenu.js";
import { LibraryNotice } from "./LibraryNotice.js";
import { LibrarySafety } from "./LibrarySafety.js";
import "./library.css";
import { RowMenu } from "./RowMenu.js";
import { ScreenList } from "./ScreenList.js";
import { useLibraryCarry } from "./useLibraryCarry.js";

/** A file's acts the editor does; "versions" opens Versions beside the work. */
export type FileAct = "rename" | "copy" | "version" | "versions" | "review" | "archive" | "delete";

type Props = {
  readonly files: readonly FileSummary[];
  /** Files in Deleted, the last deleted first. */
  readonly trash: readonly DeletedSummary[];
  readonly current: string | undefined;
  readonly doc: DesignFile | undefined;
  readonly screen: string | undefined;
  readonly tree: Node | undefined;
  readonly selected: ReadonlySet<string>;
  readonly onFile: (id: string) => void;
  readonly onNew: () => void;
  readonly onAct: (file: FileSummary, act: FileAct) => void;
  readonly onScreen: (screen: Screen) => void;
  readonly onLayer: (layer: string, extend: boolean) => void;
  readonly onAddScreen: (page: string) => void;
  /** The chosen screen's state, where layer moves and renames land. */
  readonly state: string | undefined;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  /** Shows a screen an act in the list made or moved. */
  readonly onGoTo: (screen: string) => void;
  /** For Export…: Matter's save and Show in folder. */
  readonly client: QuarkClient;
  /** Why the open file's screens may not be changed from here now (a past Version shows). */
  readonly locked?: string;
};

function FileRow({
  file,
  active,
  changed,
  onOpen,
  onAct,
  onMenu,
  children,
}: {
  file: FileSummary;
  active: boolean;
  changed: boolean;
  onOpen: () => void;
  onAct: (act: FileAct | "export" | "save") => void;
  onMenu: (open: boolean) => void;
  children?: ReactNode;
}) {
  const label = `Actions for ${file.title}`;
  return (
    <li className="screens-file" data-open={active || undefined}>
      <div className="screens-row screens-file-row" aria-current={active ? "true" : undefined}>
        <button type="button" className="screens-row-pick" onClick={onOpen}>
          <span className="screens-file-title">
            <span className="screens-row-title">{file.title}</span>
            {changed && (
              <span className="screens-row-changed" role="img" aria-label="Changed elsewhere" />
            )}
          </span>
          {file.proposal && (
            <span className="screens-row-meta screens-row-waiting">A change waits for you</span>
          )}
        </button>
        <RowMenu
          label={label}
          onOpen={onMenu}
          groups={[
            [
              { label: "Rename…", icon: "edit", onSelect: () => onAct("rename") },
              { label: "Duplicate", icon: "copy", onSelect: () => onAct("copy") },
              { label: "Save a version…", icon: "history", onSelect: () => onAct("version") },
              { label: "Versions…", icon: "history", onSelect: () => onAct("versions") },
              { label: "Share for review…", icon: "share", onSelect: () => onAct("review") },
              { label: "Export…", icon: "file", onSelect: () => onAct("export") },
              { label: "Save a copy…", icon: "arrowDown", onSelect: () => onAct("save") },
            ],
            [
              {
                label: file.archived ? "Restore from archive" : "Archive",
                icon: "folder",
                onSelect: () => onAct("archive"),
              },
              { label: "Delete", icon: "delete", danger: true, onSelect: () => onAct("delete") },
            ],
          ]}
        />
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

export function Library(props: Props) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // Held while the pointer is over the list or a file's menu is open: nothing moves under it.
  const [pointing, setPointing] = useState(false);
  const [menus, setMenus] = useState<ReadonlySet<string>>(new Set());
  const order = useRef<readonly string[] | undefined>(undefined);
  // The open file keeps its place while open; opening another sorts the list again.
  const openWas = useRef(props.current);
  const reopened = openWas.current !== props.current;
  openWas.current = props.current;
  order.current = fileOrder(
    props.files,
    order.current,
    pointing || menus.size > 0,
    reopened ? undefined : props.current,
  );
  const place = new Map(order.current.map((id, index) => [id, index]));
  const sorted = [...props.files].sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
  const changed = useChanged(props.files, props.current);
  const visible = sorted.filter((file) =>
    needle ? file.title.toLowerCase().includes(needle) : !file.archived,
  );
  const archived = needle ? [] : sorted.filter((file) => file.archived);
  const [showArchived, setShowArchived] = useState(false);
  const onMenu = (id: string, open: boolean) =>
    setMenus((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  const [exporting, setExporting] = useState<FileSummary>();
  const [restoring, setRestoring] = useState(false);
  const sidebar = useSidebar();
  // A file brought in (Open a copy, Restore, Bring back) opens, as a new file does.
  const openBrought = (id: string) => {
    setRestoring(false);
    sidebar.picked();
    props.onFile(id);
  };
  const carry = useLibraryCarry(props.client, openBrought);
  const rows = (list: readonly FileSummary[]) =>
    list.map((file) => {
      const active = file.id === props.current;
      return (
        <FileRow
          key={file.id}
          file={file}
          active={active}
          changed={!active && changed.has(file.id)}
          onOpen={() => props.onFile(file.id)}
          onAct={(act) => {
            if (act === "export") return setExporting(file);
            if (act === "save") return void carry.saveCopy(file);
            // Versions goes beside the work: a narrow window's drawer gives way to it.
            if (act === "versions") sidebar.picked();
            props.onAct(file, act);
          }}
          onMenu={(open) => onMenu(file.id, open)}
        >
          {active && props.doc && (
            <ScreenList
              doc={props.doc}
              screen={props.screen}
              tree={props.tree}
              selected={props.selected}
              state={props.state}
              onScreen={props.onScreen}
              onLayer={props.onLayer}
              onAddScreen={props.onAddScreen}
              onApply={props.onApply}
              onGoTo={props.onGoTo}
              locked={props.locked}
            />
          )}
        </FileRow>
      );
    });
  return (
    <nav
      className="screens-library"
      aria-label="Design files"
      onPointerEnter={() => setPointing(true)}
      onPointerLeave={() => setPointing(false)}
    >
      <div className="screens-library-head">
        <SearchField label="Find a file" placeholder="Find" value={query} onValue={setQuery} />
        <Tooltip label="New file">
          <Button icon={<Icon name="add" />} aria-label="New file" onClick={props.onNew} />
        </Tooltip>
        <LibraryMenu
          onOpenCopy={() => void carry.openCopy()}
          onRestore={() => setRestoring(true)}
        />
      </div>
      <LibraryNotice notice={carry.notice} client={props.client} onDismiss={carry.dismiss} />
      {visible.length === 0 ? (
        <ListState>
          {needle
            ? `No file is called “${query.trim()}”.`
            : "No files yet. Add one with +, or ask Matter to design one."}
        </ListState>
      ) : (
        <ul className="screens-files">{rows(visible)}</ul>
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
          {showArchived && <ul className="screens-files">{rows(archived)}</ul>}
        </div>
      )}
      <LibraryDeleted trash={props.trash} onRestored={props.onFile} />
      {restoring && <LibrarySafety onClose={() => setRestoring(false)} onBack={openBrought} />}
      {exporting && (
        <ExportDialog
          file={exporting}
          client={props.client}
          onClose={() => setExporting(undefined)}
        />
      )}
    </nav>
  );
}
