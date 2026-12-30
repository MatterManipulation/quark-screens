// Components Sheet ("Shelf"): whisper-quiet 44px single-row toolbar, true-size content-proportional
// specimen gallery, linked library section headers, Motions plates, and compact Marks & Fonts.
import "./components-sheet.css";
import { useMatterVariables } from "@matter/sdk/window";
import {
  ActionMenu,
  Button,
  type MenuGroups,
  SearchField,
  Tooltip,
  useActionMenu,
  useInHand,
  WindowActions,
  WindowDock,
} from "@matter/ui";
import {
  type UIEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { effectiveComponents, effectiveMotions } from "../../../src/model/library-view.js";
import type { Op } from "../../../src/model/op-types.js";
import type { DesignFile, LinkedLibrary } from "../../../src/model/types.js";
import type { FileSummary } from "../../../src/service.js";
import { Glyph } from "../glyph.js";
import { ComponentCard, type SheetBackdrop } from "./ComponentCard.js";
import { MarksAndFonts } from "./MarksAndFonts.js";
import { MotionsGallery } from "./MotionsGallery.js";
import { componentGroups, copyMotionOp, marksAndFontsCount, motionGroups } from "./model.js";

type SectionTab = "all" | "components" | "motions" | "marks";

export type { SheetBackdrop };

/** What the gallery looks like right now: kept by the host across Studio Back/Escape. */
export type SheetViewState = {
  readonly tab: "all" | "components" | "motions" | "marks";
  readonly query: string;
  /** Set only when the person overrode Matter's own appearance with `D` or the toggle. */
  readonly appearance?: "light" | "dark";
  readonly backdrop: SheetBackdrop;
  readonly scrollTop: number;
};

export type ComponentsSheetProps = {
  readonly doc: DesignFile;
  readonly files: readonly FileSummary[];
  readonly assetUrl: (id: string) => string | undefined;
  readonly selectedComponent: string | undefined;
  readonly busyUpdateKit?: string;
  readonly busyDetachId?: string;
  readonly locked?: string;
  readonly onSelectComponent: (id: string | undefined) => void;
  /** Opens a component (optionally focused on a specific variant) in the Studio workbench. */
  readonly onOpenWorkbench?: (id: string, variant?: string) => void;
  /** Creates a new component directly from the gallery toolbar (`+ New`). */
  readonly onCreateComponent?: () => void;
  /** Opens a motion in the Studio workbench to inspect/edit parameters. */
  readonly onOpenMotion?: (motionId: string) => void;
  readonly onLinkLibrary: () => void;
  readonly onReviewUpdate: (kit: string) => void;
  readonly onUnlinkLibrary: (kit: string, keep: "used" | "none") => void;
  readonly onOpenLibrary: (fileId: string) => void;
  readonly onDetachComponent: (componentId: string) => void;
  /** Edits the file (one undo step): Copy to this file on a linked motion. */
  readonly onApply?: (ops: readonly Op[], label: string) => string | undefined;
  /** The view to come back to (tab, search, appearance, Glass, scroll), read once on mount. */
  readonly viewState?: Partial<SheetViewState>;
  /** Called as the view changes, so the host can hand it back through `viewState`. */
  readonly onViewStateChange?: (next: SheetViewState) => void;
};

/** Width above which the search field stays open inline instead of collapsing to a magnifier icon. */
const WIDE_SEARCH_BREAKPOINT = 900;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function libraryActions({
  library,
  source,
  locked,
  onOpenLibrary,
  onReviewUpdate,
  onUnlink,
}: {
  readonly library: LinkedLibrary;
  readonly source: FileSummary | undefined;
  readonly locked?: string;
  readonly onOpenLibrary: () => void;
  readonly onReviewUpdate: () => void;
  readonly onUnlink: (keep: "used" | "none") => void;
}): MenuGroups {
  const latestSaved = source?.latestSavedRev;
  const hasUpdate = latestSaved !== undefined && latestSaved > library.rev;
  return [
    [
      ...(source ? [{ label: "Open", onSelect: onOpenLibrary }] : []),
      ...(hasUpdate
        ? [
            {
              label: `Review update (v${latestSaved})`,
              disabled: locked,
              onSelect: onReviewUpdate,
            },
          ]
        : []),
    ],
    [
      {
        label: "Unlink (keep used)",
        disabled: locked,
        onSelect: () => onUnlink("used"),
      },
      {
        label: "Unlink (if unused)",
        danger: true,
        disabled: locked,
        onSelect: () => onUnlink("none"),
      },
    ],
  ].filter((group) => group.length > 0);
}

/** Linked library section header: `Title · vN`, optional `vM available · Review` pill, and quiet `⋯` menu. */
function LibrarySectionHead({
  kit,
  library,
  count,
  source,
  busyUpdate,
  locked,
  onReviewUpdate,
  onUnlink,
  onOpenLibrary,
}: {
  readonly kit: string;
  readonly library: LinkedLibrary;
  readonly count?: number;
  readonly source: FileSummary | undefined;
  readonly busyUpdate: boolean;
  readonly locked?: string;
  readonly onReviewUpdate: () => void;
  readonly onUnlink: (keep: "used" | "none") => void;
  readonly onOpenLibrary: () => void;
}) {
  const menu = useActionMenu();
  const latestSaved = source?.latestSavedRev;
  const hasUpdate = latestSaved !== undefined && latestSaved > library.rev;
  const groups = useMemo(
    () =>
      libraryActions({
        library,
        source,
        ...(locked !== undefined && { locked }),
        onOpenLibrary,
        onReviewUpdate,
        onUnlink,
      }),
    [library, source, locked, onOpenLibrary, onReviewUpdate, onUnlink],
  );

  return (
    <div
      className="screens-sheet-section-head screens-lib-section-head"
      data-kit={kit}
      data-update={hasUpdate || undefined}
    >
      <h3 className="screens-sheet-section-title">
        {library.title} <span className="screens-lib-rev">· v{library.rev}</span>
      </h3>
      {count !== undefined && <span className="screens-sheet-section-meta">{count}</span>}
      {hasUpdate && (
        <button
          type="button"
          className="screens-lib-update-pill"
          disabled={busyUpdate || Boolean(locked)}
          title={locked}
          onClick={onReviewUpdate}
        >
          {busyUpdate ? "Opening…" : `v${latestSaved} available · Review`}
        </button>
      )}
      <div className="screens-lib-section-menu">
        <Tooltip label={`Actions for ${library.title}`}>
          <Button
            size="xs"
            variant="ghost"
            aria-label={`Actions for ${library.title}`}
            icon={<Glyph name="ellipsis" size={13} />}
            {...menu.button}
          />
        </Tooltip>
        <ActionMenu menu={menu} label={library.title} groups={groups} />
      </div>
    </div>
  );
}

export function ComponentsSheet({
  doc,
  files,
  assetUrl,
  selectedComponent,
  busyUpdateKit,
  locked,
  onSelectComponent,
  onOpenWorkbench,
  onCreateComponent,
  onOpenMotion,
  onLinkLibrary,
  onReviewUpdate,
  onUnlinkLibrary,
  onOpenLibrary,
  onApply,
  viewState,
  onViewStateChange,
}: ComponentsSheetProps) {
  const matterScheme = useMatterVariables()["color-scheme"];
  const defaultAppearance: "light" | "dark" =
    matterScheme === "dark" || matterScheme === "light"
      ? matterScheme
      : doc.tokens.modes[0]?.toLowerCase().includes("dark")
        ? "dark"
        : "light";

  const [query, setQuery] = useState(() => viewState?.query ?? "");
  const [section, setSection] = useState<SectionTab>(() => viewState?.tab ?? "all");
  const [appearanceOverride, setAppearanceOverride] = useState<"light" | "dark" | undefined>(
    () => viewState?.appearance,
  );
  const [backdrop, setBackdrop] = useState<SheetBackdrop>(() => viewState?.backdrop ?? "window");
  const [searchOpen, setSearchOpen] = useState(false);
  const [wideStage, setWideStage] = useState(false);

  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const librariesMenu = useActionMenu();
  const inHand = useInHand();

  const appearance: "light" | "dark" = appearanceOverride ?? defaultAppearance;

  // Hand the view back to the host as it changes (scroll is batched to one call per frame).
  const scrollTopRef = useRef(viewState?.scrollTop ?? 0);
  const onViewStateChangeRef = useRef(onViewStateChange);
  onViewStateChangeRef.current = onViewStateChange;
  const viewRef = useRef({ section, query, appearanceOverride, backdrop });
  viewRef.current = { section, query, appearanceOverride, backdrop };
  const emitView = useCallback(() => {
    const report = onViewStateChangeRef.current;
    if (!report) return;
    const view = viewRef.current;
    report({
      tab: view.section,
      query: view.query,
      ...(view.appearanceOverride !== undefined && { appearance: view.appearanceOverride }),
      backdrop: view.backdrop,
      scrollTop: scrollTopRef.current,
    });
  }, []);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    emitView();
  }, [section, query, appearanceOverride, backdrop, emitView]);

  // Come back to where the person was: restore the scroll once the plates have laid out.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore once, on mount
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const target = viewState?.scrollTop ?? 0;
    if (!body || target <= 0) return;
    body.scrollTop = target;
    if (body.scrollTop >= target - 1 || typeof requestAnimationFrame === "undefined") return;
    // Plates that measure themselves can grow the body a frame later; try once more then.
    const frame = requestAnimationFrame(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = target;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const scrollFrame = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );
  const onBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    scrollTopRef.current = event.currentTarget.scrollTop;
    if (!onViewStateChangeRef.current || scrollFrame.current !== undefined) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = undefined;
      emitView();
    });
  };

  // Measure sheet width to show inline search at >= 900px and collapsible icon search below.
  useLayoutEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const measure = () => setWideStage(el.clientWidth >= WIDE_SEARCH_BREAKPOINT);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keyboard shortcuts: `/` focuses search, `D` toggles Light/Dark appearance.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (event.key === "/") {
        event.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (event.key === "d" || event.key === "D") {
        event.preventDefault();
        setAppearanceOverride((prev) => {
          const current = prev ?? defaultAppearance;
          return current === "dark" ? "light" : "dark";
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [defaultAppearance]);

  const filesById = useMemo(() => new Map(files.map((file) => [file.id, file])), [files]);
  const groups = useMemo(() => componentGroups(doc, query), [doc, query]);
  const motions = useMemo(() => motionGroups(doc, query), [doc, query]);
  const linkedLibraries = useMemo(() => Object.entries(doc.libraries ?? {}), [doc.libraries]);

  const componentCount = useMemo(() => Object.keys(effectiveComponents(doc) ?? {}).length, [doc]);
  const motionCount = useMemo(() => Object.keys(effectiveMotions(doc) ?? {}).length, [doc]);
  const marksCount = useMemo(() => marksAndFontsCount(doc), [doc]);

  // Hide an empty Components or Motions tab; Marks & Fonts always stays, so the built-in Matter
  // glyph catalog is one click away even before the file has a mark or font of its own.
  const sectionTabs = useMemo(() => {
    const present: { readonly id: SectionTab; readonly label: string }[] = [];
    if (componentCount > 0) present.push({ id: "components", label: "Components" });
    if (motionCount > 0) present.push({ id: "motions", label: "Motions" });
    present.push({ id: "marks", label: "Marks & Fonts" });
    if (present.length <= 1) return [] as const;
    return [{ id: "all" as const, label: "All" }, ...present];
  }, [componentCount, motionCount]);

  const activeSection: SectionTab = sectionTabs.some((t) => t.id === section) ? section : "all";

  const anyLibraryUpdate = useMemo(
    () =>
      linkedLibraries.some(([, lib]) => {
        const latest = filesById.get(lib.file)?.latestSavedRev;
        return latest !== undefined && latest > lib.rev;
      }),
    [linkedLibraries, filesById],
  );

  const librariesMenuGroups: MenuGroups = useMemo(() => {
    const linkGroup = [
      {
        label: "Link library…",
        disabled: locked,
        onSelect: onLinkLibrary,
      },
    ];
    if (linkedLibraries.length === 0) return [linkGroup];
    const managedGroup = linkedLibraries.map(([kit, library]) => {
      const source = filesById.get(library.file);
      const latest = source?.latestSavedRev;
      const hasUpdate = latest !== undefined && latest > library.rev;
      return {
        kind: "submenu" as const,
        label: hasUpdate
          ? `${library.title} · v${library.rev} (v${latest} available)`
          : `${library.title} · v${library.rev}`,
        groups: libraryActions({
          library,
          source,
          ...(locked !== undefined && { locked }),
          onOpenLibrary: () => onOpenLibrary(library.file),
          onReviewUpdate: () => onReviewUpdate(kit),
          onUnlink: (keep) => onUnlinkLibrary(kit, keep),
        }),
      };
    });
    return [linkGroup, managedGroup];
  }, [
    locked,
    onLinkLibrary,
    linkedLibraries,
    filesById,
    onOpenLibrary,
    onReviewUpdate,
    onUnlinkLibrary,
  ]);

  const trimmedQuery = query.trim();
  const quietComponents =
    activeSection === "all" &&
    groups.length === 0 &&
    motionCount > 0 &&
    (!trimmedQuery || motions.length > 0);
  const showComponents =
    (activeSection === "all" || activeSection === "components") && !quietComponents;
  const showMotions = activeSection === "motions" || (activeSection === "all" && motionCount > 0);
  const showMarks =
    activeSection === "marks" ||
    (activeSection === "all" && (marksCount > 0 || trimmedQuery !== ""));

  // Track which linked libraries already have a component section header so motion-only or
  // token-only linked libraries also surface their own section header cleanly.
  const componentKits = useMemo(
    () => new Set(groups.map((g) => g.kit).filter((k): k is string => k !== undefined)),
    [groups],
  );
  const motionKits = useMemo(
    () => new Set(motions.map((g) => g.kit).filter((k): k is string => k !== undefined)),
    [motions],
  );
  const tokenOnlyLibraries = useMemo(
    () =>
      activeSection === "all" && !trimmedQuery
        ? linkedLibraries.filter(([kit]) => !componentKits.has(kit) && !motionKits.has(kit))
        : [],
    [activeSection, trimmedQuery, linkedLibraries, componentKits, motionKits],
  );

  const searchExpanded = wideStage || searchOpen || query.length > 0;
  const toggleAppearance = () =>
    setAppearanceOverride((prev) => {
      const current = prev ?? defaultAppearance;
      return current === "dark" ? "light" : "dark";
    });

  return (
    <section
      ref={sheetRef}
      className="screens-sheet"
      aria-label="Components"
      data-appearance={appearance}
      data-backdrop={backdrop}
      data-hand={inHand || undefined}
    >
      {inHand && (
        <>
          <WindowActions
            more={[
              [
                {
                  label: appearance === "dark" ? "Show in light" : "Show in dark",
                  onSelect: toggleAppearance,
                },
                {
                  label: backdrop === "glass" ? "Show on the window" : "Show over glass",
                  onSelect: () => setBackdrop((prev) => (prev === "glass" ? "window" : "glass")),
                },
              ],
              ...librariesMenuGroups,
            ]}
          />
          <WindowDock
            label="Components"
            {...(onCreateComponent && {
              lead: {
                label: "New component",
                icon: "add" as const,
                disabled: locked,
                onSelect: onCreateComponent,
              },
            })}
          >
            <SearchField
              label="Search components"
              placeholder="Search"
              variant="quiet"
              value={query}
              onValue={setQuery}
            />
          </WindowDock>
        </>
      )}
      <header className="screens-sheet-head">
        <div className="screens-sheet-tabs" role={sectionTabs.length ? "tablist" : undefined}>
          {sectionTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeSection === tab.id}
              className="screens-sheet-tab"
              onClick={() => setSection(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!inHand && (
          <div className="screens-sheet-controls">
            {searchExpanded ? (
              <div className="screens-sheet-search-box" data-expanded="">
                <Glyph name="search" size={13} className="screens-sheet-search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="screens-sheet-search-input"
                  aria-label="Search components"
                  placeholder="Search…"
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      if (query) setQuery("");
                      setSearchOpen(false);
                      event.currentTarget.blur();
                    }
                  }}
                  onBlur={() => {
                    if (!query.trim() && !wideStage) setSearchOpen(false);
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="screens-sheet-search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    <Glyph name="x" size={11} />
                  </button>
                )}
              </div>
            ) : (
              <Tooltip label="Search (/)">
                <button
                  type="button"
                  className="screens-sheet-icon-btn"
                  aria-label="Search library"
                  onClick={() => {
                    setSearchOpen(true);
                    requestAnimationFrame(() => searchInputRef.current?.focus());
                  }}
                >
                  <Glyph name="search" size={14} />
                </button>
              </Tooltip>
            )}

            <Tooltip label={appearance === "dark" ? "Switch to light (D)" : "Switch to dark (D)"}>
              <button
                type="button"
                className="screens-sheet-icon-btn"
                aria-label={
                  appearance === "dark" ? "Switch to light appearance" : "Switch to dark appearance"
                }
                aria-pressed={appearance === "dark"}
                data-appearance-toggle={appearance}
                onClick={toggleAppearance}
              >
                <Glyph name={appearance === "dark" ? "moon" : "sun"} size={14} />
              </button>
            </Tooltip>

            <Tooltip label={backdrop === "glass" ? "Solid window surface" : "Preview over glass"}>
              <button
                type="button"
                className="screens-sheet-toggle-btn"
                aria-pressed={backdrop === "glass"}
                data-backdrop-toggle=""
                onClick={() => setBackdrop((prev) => (prev === "glass" ? "window" : "glass"))}
              >
                <Glyph name="layers-2" size={13} />
                <span>Glass</span>
              </button>
            </Tooltip>

            <div className="screens-sheet-lib-menu-wrap">
              <Tooltip label={anyLibraryUpdate ? "Libraries · update available" : "Libraries"}>
                <button
                  type="button"
                  className="screens-sheet-icon-btn"
                  aria-label="Libraries"
                  data-has-update={anyLibraryUpdate || undefined}
                  {...librariesMenu.button}
                >
                  <Glyph name="ellipsis" size={14} />
                  {anyLibraryUpdate && (
                    <span className="screens-sheet-update-dot" aria-hidden="true" />
                  )}
                </button>
              </Tooltip>
              <ActionMenu menu={librariesMenu} label="Libraries" groups={librariesMenuGroups} />
            </div>

            {onCreateComponent && (
              <Button
                size="xs"
                variant="primary"
                icon={<Glyph name="plus" size={12} />}
                disabled={Boolean(locked)}
                title={locked ?? "New component"}
                onClick={onCreateComponent}
              >
                New
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="screens-sheet-body" ref={bodyRef} onScroll={onBodyScroll}>
        {showComponents &&
          (groups.length === 0 ? (
            <div className="screens-sheet-empty">
              {trimmedQuery
                ? "No components match that search."
                : "No components yet. Make a frame into a component, or link a library."}
            </div>
          ) : (
            groups.map((group) => {
              // On All (or beside libraries, motions or marks) the local set gets its own heading,
              // so the section counts add up to the sidebar's `Components · N`.
              const showLocalHead =
                !group.library &&
                (activeSection === "all" ||
                  linkedLibraries.length > 0 ||
                  motionCount > 0 ||
                  marksCount > 0);
              return (
                <section key={group.key} className="screens-sheet-section" aria-label={group.title}>
                  {group.library && group.kit ? (
                    (() => {
                      const kit = group.kit;
                      const library = group.library;
                      return (
                        <LibrarySectionHead
                          kit={kit}
                          library={library}
                          count={group.items.length}
                          source={filesById.get(library.file)}
                          busyUpdate={busyUpdateKit === kit}
                          {...(locked !== undefined && { locked })}
                          onReviewUpdate={() => onReviewUpdate(kit)}
                          onUnlink={(keep) => onUnlinkLibrary(kit, keep)}
                          onOpenLibrary={() => onOpenLibrary(library.file)}
                        />
                      );
                    })()
                  ) : showLocalHead ? (
                    <div className="screens-sheet-section-head">
                      <h3 className="screens-sheet-section-title">Local components</h3>
                      <span className="screens-sheet-section-meta">{group.items.length}</span>
                    </div>
                  ) : null}
                  <div className="screens-comp-grid">
                    {group.items.map((item) => (
                      <ComponentCard
                        key={item.id}
                        doc={doc}
                        item={item}
                        appearance={appearance}
                        backdrop={backdrop}
                        selected={selectedComponent === item.id}
                        assetUrl={assetUrl}
                        onSelect={(id) => onSelectComponent(id)}
                        {...(onOpenWorkbench && { onOpenWorkbench })}
                      />
                    ))}
                  </div>
                </section>
              );
            })
          ))}

        {tokenOnlyLibraries.map(([kit, library]) => (
          <section
            key={`lib-only:${kit}`}
            className="screens-sheet-section"
            aria-label={library.title}
          >
            <LibrarySectionHead
              kit={kit}
              library={library}
              source={filesById.get(library.file)}
              busyUpdate={busyUpdateKit === kit}
              {...(locked !== undefined && { locked })}
              onReviewUpdate={() => onReviewUpdate(kit)}
              onUnlink={(keep) => onUnlinkLibrary(kit, keep)}
              onOpenLibrary={() => onOpenLibrary(library.file)}
            />
          </section>
        ))}

        {showMotions && (
          <MotionsGallery
            doc={doc}
            groups={motions}
            query={query}
            appearance={appearance}
            backdrop={backdrop}
            canOpenLibrary={(file) => filesById.has(file)}
            {...(locked !== undefined && { locked })}
            {...(onOpenMotion && { onOpenMotion })}
            onOpenLibrary={onOpenLibrary}
            {...(onApply && {
              onCopy: (item) => onApply([copyMotionOp(doc, item)], `Copy ${item.motion.name}`),
            })}
            renderLibraryHead={(group) => {
              if (!group.library || !group.kit) return null;
              const kit = group.kit;
              const library = group.library;
              return (
                <LibrarySectionHead
                  kit={kit}
                  library={library}
                  count={group.items.length}
                  source={filesById.get(library.file)}
                  busyUpdate={busyUpdateKit === kit}
                  {...(locked !== undefined && { locked })}
                  onReviewUpdate={() => onReviewUpdate(kit)}
                  onUnlink={(keep) => onUnlinkLibrary(kit, keep)}
                  onOpenLibrary={() => onOpenLibrary(library.file)}
                />
              );
            }}
          />
        )}

        {showMarks && (
          <MarksAndFonts
            doc={doc}
            query={query}
            appearance={appearance}
            backdrop={backdrop}
            assetUrl={assetUrl}
            catalogOpen={activeSection === "marks"}
          />
        )}
      </div>
    </section>
  );
}
