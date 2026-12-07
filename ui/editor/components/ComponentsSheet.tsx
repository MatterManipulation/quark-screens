// Components Sheet: searchable specimen gallery for local & linked components and motions,
// linked library pills with update review and unlink menus, and the Marks & Fonts grid.
import "./components-sheet.css";
import {
  ActionMenu,
  Button,
  type MenuGroups,
  SearchField,
  Segmented,
  Tooltip,
  useActionMenu,
} from "@matter/ui";
import { useMemo, useState } from "react";
import { screensUsing } from "../../../src/model/components.js";
import { effectiveMotions, withLibraries } from "../../../src/model/library-view.js";
import type { Op } from "../../../src/model/op-types.js";
import type { DesignFile, LinkedLibrary } from "../../../src/model/types.js";
import type { FileSummary } from "../../../src/service.js";
import { Glyph } from "../glyph.js";
import { ComponentCard, type SheetAppearance, type SheetBackdrop } from "./ComponentCard.js";
import { MarksAndFonts } from "./MarksAndFonts.js";
import { MotionsGallery } from "./MotionsGallery.js";
import { componentGroups, copyMotionOp, motionGroups } from "./model.js";

type SectionTab = "all" | "components" | "motions" | "marks";

type Props = {
  readonly doc: DesignFile;
  readonly files: readonly FileSummary[];
  readonly assetUrl: (id: string) => string | undefined;
  readonly selectedComponent: string | undefined;
  readonly busyUpdateKit?: string;
  readonly busyDetachId?: string;
  readonly locked?: string;
  readonly onSelectComponent: (id: string | undefined) => void;
  readonly onLinkLibrary: () => void;
  readonly onReviewUpdate: (kit: string) => void;
  readonly onUnlinkLibrary: (kit: string, keep: "used" | "none") => void;
  readonly onOpenLibrary: (fileId: string) => void;
  readonly onDetachComponent: (componentId: string) => void;
  /** Edits the file (one undo step): Copy to this file on a linked motion. */
  readonly onApply?: (ops: readonly Op[], label: string) => string | undefined;
};

function LibraryPill({
  kit,
  library,
  source,
  busyUpdate,
  locked,
  onReviewUpdate,
  onUnlink,
  onOpenLibrary,
}: {
  readonly kit: string;
  readonly library: LinkedLibrary;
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
  const groups: MenuGroups = [
    [
      ...(source ? [{ label: `Open ${library.title}`, onSelect: onOpenLibrary }] : []),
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
        label: "Unlink (keep used items locally)",
        disabled: locked,
        onSelect: () => onUnlink("used"),
      },
      {
        label: "Unlink (only if unused)",
        danger: true,
        disabled: locked,
        onSelect: () => onUnlink("none"),
      },
    ],
  ].filter((group) => group.length > 0);

  return (
    <div className="screens-lib-pill" data-kit={kit} data-update={hasUpdate || undefined}>
      <Glyph name="book-open" size={12} className="screens-lib-pill-glyph" />
      <span className="screens-lib-pill-title">{library.title}</span>
      <span className="screens-lib-pill-rev">· v{library.rev}</span>
      {hasUpdate && (
        <button
          type="button"
          className="screens-lib-pill-update"
          disabled={busyUpdate || Boolean(locked)}
          title={locked}
          onClick={onReviewUpdate}
        >
          {busyUpdate ? "Opening…" : `v${latestSaved} available · Review update`}
        </button>
      )}
      <Tooltip label={`Actions for ${library.title}`}>
        <Button
          size="xs"
          variant="ghost"
          aria-label={`Actions for ${library.title}`}
          icon={<Glyph name="ellipsis" size={12} />}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu menu={menu} label={library.title} groups={groups} />
    </div>
  );
}

export function ComponentsSheet({
  doc,
  files,
  assetUrl,
  selectedComponent,
  busyUpdateKit,
  busyDetachId,
  locked,
  onSelectComponent,
  onLinkLibrary,
  onReviewUpdate,
  onUnlinkLibrary,
  onOpenLibrary,
  onDetachComponent,
  onApply,
}: Props) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<SectionTab>("all");
  const [appearance, setAppearance] = useState<SheetAppearance>("both");
  const [backdrop, setBackdrop] = useState<SheetBackdrop>("window");

  const filesById = useMemo(() => new Map(files.map((file) => [file.id, file])), [files]);
  const groups = useMemo(() => componentGroups(doc, query), [doc, query]);
  const motions = useMemo(() => motionGroups(doc, query), [doc, query]);
  const hasMotions = useMemo(() => Object.keys(effectiveMotions(doc) ?? {}).length > 0, [doc]);
  const linkedLibraries = useMemo(() => Object.entries(doc.libraries ?? {}), [doc.libraries]);
  const viewDoc = useMemo(() => withLibraries(doc), [doc]);

  const usageMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const group of groups) {
      for (const item of group.items) {
        map.set(item.id, screensUsing(viewDoc, new Set([item.id])).size);
      }
    }
    return map;
  }, [groups, viewDoc]);

  // All on a file with motions but no components shows its motions, not an empty components box
  // (a search that finds neither still says so).
  const quietComponents =
    section === "all" && groups.length === 0 && hasMotions && (!query.trim() || motions.length > 0);
  const showComponents = (section === "all" || section === "components") && !quietComponents;
  const showMotions = section === "motions" || (section === "all" && hasMotions);
  const showMarks = section === "all" || section === "marks";

  return (
    <section className="screens-sheet" aria-label="Components">
      <header className="screens-sheet-head">
        <div className="screens-sheet-search">
          <SearchField
            label="Search components"
            placeholder="Search components, motions, marks, fonts"
            value={query}
            onValue={setQuery}
          />
        </div>
        <div className="screens-sheet-controls">
          <Segmented
            label="Section"
            className="screens-sheet-seg"
            value={section}
            options={[
              { value: "all", label: "All" },
              { value: "components", label: "Components" },
              { value: "motions", label: "Motions" },
              { value: "marks", label: "Marks & Fonts" },
            ]}
            onChange={(next) => setSection(next as SectionTab)}
          />
          <Segmented
            label="Appearance mode"
            className="screens-sheet-seg"
            value={appearance}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "both", label: "Both" },
            ]}
            onChange={(next) => setAppearance(next as SheetAppearance)}
          />
          <Segmented
            label="Backdrop"
            className="screens-sheet-seg"
            value={backdrop}
            options={[
              { value: "window", label: "Window" },
              { value: "glass", label: "Glass" },
            ]}
            onChange={(next) => setBackdrop(next as SheetBackdrop)}
          />
        </div>
      </header>

      <section className="screens-sheet-libs" aria-label="Linked libraries">
        {linkedLibraries.length > 0 && <span className="screens-sheet-libs-label">Libraries</span>}
        {linkedLibraries.map(([kit, library]) => (
          <LibraryPill
            key={kit}
            kit={kit}
            library={library}
            source={filesById.get(library.file)}
            busyUpdate={busyUpdateKit === kit}
            locked={locked}
            onReviewUpdate={() => onReviewUpdate(kit)}
            onUnlink={(keep) => onUnlinkLibrary(kit, keep)}
            onOpenLibrary={() => onOpenLibrary(library.file)}
          />
        ))}
        <Button
          size="xs"
          variant="ghost"
          icon={<Glyph name="plus" size={12} />}
          disabled={Boolean(locked)}
          title={locked}
          onClick={onLinkLibrary}
        >
          Link library
        </Button>
      </section>

      <div className="screens-sheet-body">
        {showComponents &&
          (groups.length === 0 ? (
            <div className="screens-sheet-empty">
              {query.trim()
                ? "No components match that search."
                : "No components yet. Make a frame into a component, or link a library."}
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.key} className="screens-sheet-section" aria-label={group.title}>
                <div className="screens-sheet-section-head">
                  <h3 className="screens-sheet-section-title">
                    {group.library ? `${group.title} · v${group.library.rev}` : group.title}
                  </h3>
                  <span className="screens-sheet-section-meta">{group.items.length}</span>
                </div>
                <div className="screens-comp-list">
                  {group.items.map((item) => (
                    <ComponentCard
                      key={item.id}
                      doc={doc}
                      item={item}
                      appearance={appearance}
                      backdrop={backdrop}
                      selected={selectedComponent === item.id}
                      uses={usageMap.get(item.id) ?? 0}
                      assetUrl={assetUrl}
                      canOpenLibrary={item.library ? filesById.has(item.library.file) : false}
                      busyDetach={busyDetachId === item.id}
                      locked={locked}
                      onSelect={(id) => onSelectComponent(id)}
                      onOpenLibrary={onOpenLibrary}
                      onDetach={onDetachComponent}
                    />
                  ))}
                </div>
              </section>
            ))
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
            onOpenLibrary={onOpenLibrary}
            {...(onApply && {
              onCopy: (item) => onApply([copyMotionOp(doc, item)], `Copy ${item.motion.name}`),
            })}
          />
        )}

        {showMarks && (
          <MarksAndFonts
            doc={doc}
            query={query}
            appearance={appearance}
            backdrop={backdrop}
            assetUrl={assetUrl}
          />
        )}
      </div>
    </section>
  );
}
