// The open file's pages and screens in the sidebar, the chosen screen's layers under it.
// A screen's "…" renames, duplicates, moves it to another page or deletes it; a screen
// dragged onto another page's list moves there. A page's "…" renames or deletes it.
import { Button, ConfirmModal, RenameField, Tooltip } from "@matter/ui";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { Op } from "../../src/model/edit.js";
import { effectiveComponents } from "../../src/model/library-view.js";
import type { DesignFile, Node, Page, Screen } from "../../src/model/types.js";
import { totalComponentCount } from "./components/model.js";
import { Glyph } from "./glyph.js";
import { LayerTree } from "./LayerTree.js";
import { RowMenu } from "./RowMenu.js";

type MenuGroups = Parameters<typeof RowMenu>[0]["groups"];

import {
  deletePageOps,
  duplicateScreenOps,
  lockedGroups,
  moveScreenOps,
  moveToNewPageOps,
  newPageOps,
} from "./screen-acts.js";

type Props = {
  readonly doc: DesignFile;
  readonly screen: string | undefined;
  readonly tree: Node | undefined;
  readonly selected: ReadonlySet<string>;
  readonly state: string | undefined;
  readonly onScreen: (screen: Screen) => void;
  readonly onLayer: (layer: string, extend: boolean) => void;
  readonly onAddScreen: (page: string) => void;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  /** Shows a screen once an act made or moved it. */
  readonly onGoTo: (screen: string) => void;
  /** Why the sidebar may not change the file now (a past Version is on the board): its writes
   * are disabled, saying so; picking screens still works. */
  readonly locked?: string;
  /** Whether the Components Sheet is currently open on the center stage. */
  readonly showingComponents?: boolean;
  /** Switch the center stage to the Components Sheet. */
  readonly onComponents?: () => void;
};

type Drag = { readonly screen: string; readonly x: number; readonly y: number; moved: boolean };
type Renaming = { readonly kind: "screen" | "page"; readonly id: string };

export function ScreenList(props: Props) {
  const { doc, onApply, onGoTo } = props;
  const paged = doc.pages.length > 1;
  const [renaming, setRenaming] = useState<Renaming | undefined>();
  const [deleting, setDeleting] = useState<Page | undefined>();
  const [collapsed, setCollapsed] = useState<string | undefined>();
  const [over, setOver] = useState<string | undefined>();
  const [dragging, setDragging] = useState<string | undefined>();
  const drag = useRef<Drag | undefined>(undefined);
  const swallow = useRef(false);

  useEffect(() => {
    if (collapsed && collapsed !== props.screen) setCollapsed(undefined);
  }, [props.screen, collapsed]);
  useEffect(() => {
    if (!props.locked) return;
    setRenaming(undefined);
    setDeleting(undefined);
    drag.current = undefined;
    setDragging(undefined);
    setOver(undefined);
  }, [props.locked]);

  const act = (ops: readonly Op[] | undefined, label: string, then?: string) => {
    if (props.locked) return;
    if (ops && !onApply(ops, label) && then) onGoTo(then);
  };
  const rename = (kind: Renaming["kind"], id: string, name: string | null) => {
    setRenaming(undefined);
    if (!name) return;
    act(
      [kind === "screen" ? { op: "screen", id, name } : { op: "page", id, name }],
      kind === "screen" ? "Rename screen" : "Rename page",
    );
  };

  const pageAt = (x: number, y: number) =>
    document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-page-drop]")?.dataset.pageDrop;
  const drags = {
    down: (screen: string, event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !paged || renaming || props.locked) return;
      drag.current = { screen, x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    move: (event: PointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) < 4) return;
      if (!d.moved) setDragging(d.screen);
      d.moved = true;
      const page = pageAt(event.clientX, event.clientY);
      setOver(page && moveScreenOps(doc, d.screen, page) ? page : undefined);
    },
    up: () => {
      const d = drag.current;
      drag.current = undefined;
      setDragging(undefined);
      setOver(undefined);
      if (!d?.moved) return;
      swallow.current = true;
      window.setTimeout(() => {
        swallow.current = false;
      }, 0);
      if (over) act(moveScreenOps(doc, d.screen, over), "Move screen", d.screen);
    },
    cancel: () => {
      drag.current = undefined;
      setDragging(undefined);
      setOver(undefined);
    },
  };

  const screenMenu = (item: Screen, page: Page): MenuGroups => [
    [
      { label: "Rename…", onSelect: () => setRenaming({ kind: "screen" as const, id: item.id }) },
      {
        label: "Duplicate",
        onSelect: () => {
          const made = duplicateScreenOps(doc, item.id);
          act(made?.ops, "Duplicate screen", made?.id);
        },
      },
      {
        kind: "submenu" as const,
        label: "Move to page",
        groups: [
          doc.pages
            .filter((other) => other.id !== page.id)
            .map((other) => ({
              label: other.name,
              onSelect: () => act(moveScreenOps(doc, item.id, other.id), "Move screen", item.id),
            })),
          [
            {
              label: "New page",
              onSelect: () => act(moveToNewPageOps(doc, item.id), "Move screen", item.id),
            },
          ],
        ],
      },
    ],
    [
      {
        label: "Delete",
        danger: true,
        onSelect: () => act([{ op: "remove_screen", id: item.id }], "Delete screen"),
      },
    ],
  ];

  const showComponentsRow = Boolean(props.onComponents);
  const componentCount = showComponentsRow ? totalComponentCount(doc) : 0;
  const components = effectiveComponents(doc);

  return (
    <div className="screens-parts">
      {showComponentsRow && props.onComponents && (
        <div
          className="screens-row screens-components-row"
          aria-current={props.showingComponents ? "true" : undefined}
        >
          <button type="button" className="screens-row-pick" onClick={props.onComponents}>
            <Glyph name="component" size={13} className="screens-row-glyph" />
            <span className="screens-row-title">
              {componentCount > 0 ? `Components · ${componentCount}` : "Components"}
            </span>
          </button>
        </div>
      )}
      {doc.pages.map((page) => (
        <section key={page.id} className="screens-page" aria-label={page.name}>
          {paged && (
            <div className="screens-page-head">
              {renaming?.kind === "page" && renaming.id === page.id ? (
                <RenameField
                  name={page.name}
                  label="Page name"
                  className="screens-layer-rename"
                  onDone={(name) => rename("page", page.id, name)}
                />
              ) : (
                <span className="screens-page-name">{page.name}</span>
              )}
              <span className="screens-page-acts">
                <Tooltip label={props.locked ?? `Add a screen to ${page.name}`}>
                  <Button
                    size="xs"
                    icon={<Glyph name="plus" />}
                    aria-label={`Add a screen to ${page.name}`}
                    disabled={Boolean(props.locked)}
                    onClick={() => props.onAddScreen(page.id)}
                  />
                </Tooltip>
                <RowMenu
                  label={`Actions for ${page.name}`}
                  groups={lockedGroups(
                    [
                      [
                        {
                          label: "Rename page…",
                          onSelect: () => setRenaming({ kind: "page", id: page.id }),
                        },
                      ],
                      [
                        {
                          label: "Delete page",
                          danger: true,
                          onSelect: () =>
                            page.screens.length
                              ? setDeleting(page)
                              : act(deletePageOps(doc, page.id), "Delete page"),
                        },
                      ],
                    ],
                    props.locked,
                  )}
                />
              </span>
            </div>
          )}
          <ul data-page-drop={page.id} data-drop={over === page.id ? "end" : undefined}>
            {page.screens.map((item) => {
              const active = !props.showingComponents && item.id === props.screen;
              const expanded = active && collapsed !== item.id && Boolean(props.tree);
              return (
                <li key={item.id}>
                  <div
                    className="screens-row screens-screen-row"
                    aria-current={active ? "true" : undefined}
                    data-dragged={dragging === item.id || undefined}
                  >
                    {renaming?.kind === "screen" && renaming.id === item.id ? (
                      <RenameField
                        name={item.name}
                        label="Screen name"
                        className="screens-layer-rename screens-screen-rename"
                        onDone={(name) => rename("screen", item.id, name)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="screens-row-pick"
                        aria-expanded={active && props.tree ? expanded : undefined}
                        onClick={() => {
                          if (swallow.current) {
                            swallow.current = false;
                            return;
                          }
                          if (active && props.tree) {
                            if (collapsed === item.id) {
                              setCollapsed(undefined);
                              props.onScreen(item);
                            } else {
                              setCollapsed(item.id);
                            }
                            return;
                          }
                          setCollapsed(undefined);
                          props.onScreen(item);
                        }}
                        onDoubleClick={() => {
                          if (!props.locked) setRenaming({ kind: "screen", id: item.id });
                        }}
                        onPointerDown={(event) => drags.down(item.id, event)}
                        onPointerMove={drags.move}
                        onPointerUp={drags.up}
                        onPointerCancel={drags.cancel}
                      >
                        <Glyph
                          name={item.w > 640 ? "app-window" : "smartphone"}
                          size={13}
                          className="screens-row-glyph"
                        />
                        <span className="screens-row-title">{item.name}</span>
                      </button>
                    )}
                    <RowMenu
                      label={`Actions for ${item.name}`}
                      groups={lockedGroups(screenMenu(item, page), props.locked)}
                    />
                  </div>
                  {expanded && props.tree && (
                    <LayerTree
                      tree={props.tree}
                      scope={{ screen: item.id, ...(props.state && { state: props.state }) }}
                      label={`Layers of ${item.name}`}
                      selected={props.selected}
                      components={components}
                      onLayer={props.onLayer}
                      onApply={onApply}
                      locked={props.locked}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <button
        type="button"
        className="screens-add-page"
        disabled={Boolean(props.locked)}
        title={props.locked}
        onClick={() => {
          const made = newPageOps(doc);
          act(made.ops, "Add page");
        }}
      >
        <Glyph name="plus" size={13} className="screens-row-glyph" />
        Add page
      </button>
      {deleting && (
        <ConfirmModal
          title={`Delete ${deleting.name}?`}
          body={`Its ${deleting.screens.length === 1 ? "screen goes" : "screens go"} too. Undo brings ${deleting.screens.length === 1 ? "it" : "them"} back.`}
          confirmLabel="Delete"
          destructive
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => {
            act(deletePageOps(doc, deleting.id), "Delete page");
            setDeleting(undefined);
          }}
        />
      )}
    </div>
  );
}
