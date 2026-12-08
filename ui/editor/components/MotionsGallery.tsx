// Motions section on the Shelf: clean live canvas plates clipped by `--matter-radius-large`
// with a quiet 24px caption below (`Name · 30 fps`). A motion with params gets a quiet `Params`
// toggle in its caption that reveals choice, number and toggle controls beneath; closed, the
// plate stays clean.
import { ActionMenu, Button, type MenuGroups, Tooltip, useActionMenu } from "@matter/ui";
import { type CSSProperties, type ReactNode, useId, useMemo, useState } from "react";
import { effectiveTokens } from "../../../src/model/library-view.js";
import { resolveMotionParams, resolveMotionTokens } from "../../../src/model/motions.js";
import { makeResolver } from "../../../src/model/tokens.js";
import type { DesignFile, MotionParamValue } from "../../../src/model/types.js";
import { MotionCanvas } from "../../art/MotionCanvas.js";
import { motionLight } from "../../art/motion-light.js";
import { Glyph } from "../glyph.js";
import type { SheetBackdrop } from "./ComponentCard.js";
import { type MotionGroup, modeForAppearance, type SheetMotion, stageVars } from "./model.js";
import { ParamControls } from "./ParamControls.js";

/** Aspect-proportioned live canvas size for a motion plate on the Shelf. */
const SPECIMEN_W = 280;
const SPECIMEN_H = 168;

type CardProps = {
  readonly doc: DesignFile;
  readonly item: SheetMotion;
  readonly appearance: "light" | "dark";
  readonly backdrop: SheetBackdrop;
  readonly canOpenLibrary: boolean;
  readonly locked?: string;
  readonly onOpenMotion?: (motionId: string) => void;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onCopy?: (item: SheetMotion) => void;
};

/**
 * One motion playing live in the gallery's current appearance. Light/dark reads from the stage
 * ground so single-mode files still match the active Light or Dark shelf surface.
 */
function MotionSpecimen({
  doc,
  item,
  surface,
  ground,
  values,
}: {
  readonly doc: DesignFile;
  readonly item: SheetMotion;
  readonly surface: "light" | "dark";
  readonly ground: string;
  readonly values: Readonly<Record<string, MotionParamValue>>;
}) {
  const mode = modeForAppearance(doc.tokens.modes, surface);
  const tokens = effectiveTokens(doc);
  const resolve = useMemo(() => makeResolver(tokens, mode), [tokens, mode]);
  const resolved = useMemo(() => resolveMotionTokens(item.motion, resolve), [item.motion, resolve]);
  const params = useMemo(() => resolveMotionParams(item.motion, values), [item.motion, values]);
  return (
    <MotionCanvas
      motionId={item.id}
      motion={item.motion}
      width={SPECIMEN_W}
      height={SPECIMEN_H}
      mode={mode}
      light={motionLight(resolve, mode, ground)}
      tokens={resolved}
      params={params}
      active
      className="screens-motion-canvas"
    />
  );
}

export function MotionCard({
  doc,
  item,
  appearance,
  backdrop,
  canOpenLibrary,
  locked,
  onOpenMotion,
  onOpenLibrary,
  onCopy,
}: CardProps) {
  const menu = useActionMenu();
  const library = item.kit !== undefined ? item.library : undefined;
  const vars = useMemo(() => stageVars(doc, appearance), [doc, appearance]);
  const fps = item.motion.fps ?? 60;
  const declared = item.motion.params ?? {};
  const hasParams = Object.keys(declared).length > 0;
  const [paramsOpen, setParamsOpen] = useState(false);
  const [values, setValues] = useState<Readonly<Record<string, MotionParamValue>>>({});
  const paramsId = useId();

  const menuGroups: MenuGroups = useMemo(() => {
    if (!library) return [];
    const actions = [
      ...(canOpenLibrary && onOpenLibrary
        ? [{ label: `Open in ${library.title}`, onSelect: () => onOpenLibrary(library.file) }]
        : []),
      ...(onCopy
        ? [{ label: "Copy to this file", disabled: locked, onSelect: () => onCopy(item) }]
        : []),
    ];
    return actions.length ? [actions] : [];
  }, [library, canOpenLibrary, onOpenLibrary, onCopy, locked, item]);

  const specimen = (
    <MotionSpecimen
      doc={doc}
      item={item}
      surface={appearance}
      ground={vars["--sheet-ground"]}
      values={values}
    />
  );

  return (
    <article
      className="screens-motion-card"
      data-motion-card={item.id}
      data-source={library ? "library" : "local"}
      aria-label={item.motion.name}
    >
      {onOpenMotion ? (
        <button
          type="button"
          className="screens-specimen-plate screens-specimen-stage screens-motion-stage"
          aria-label={`Inspect ${item.motion.name}`}
          data-surface={appearance}
          data-backdrop={backdrop}
          data-interactive=""
          style={vars as CSSProperties}
          onClick={() => onOpenMotion(item.id)}
        >
          {specimen}
        </button>
      ) : (
        <div
          className="screens-specimen-plate screens-specimen-stage screens-motion-stage"
          data-surface={appearance}
          data-backdrop={backdrop}
          style={vars as CSSProperties}
        >
          {specimen}
        </div>
      )}

      <footer className="screens-comp-caption">
        <span className="screens-motion-caption-title">
          {onOpenMotion ? (
            <button
              type="button"
              className="screens-comp-caption-name"
              onClick={() => onOpenMotion(item.id)}
            >
              {item.motion.name}
            </button>
          ) : (
            <span className="screens-comp-caption-name" data-static="">
              {item.motion.name}
            </span>
          )}
          <span className="screens-motion-caption-fps">· {fps} fps</span>
        </span>
        {(hasParams || menuGroups.length > 0) && (
          <div className="screens-comp-caption-end">
            {hasParams && (
              <button
                type="button"
                className="screens-motion-params-toggle"
                aria-expanded={paramsOpen}
                aria-controls={paramsId}
                onClick={() => setParamsOpen((open) => !open)}
              >
                <span>Params</span>
                <Glyph name={paramsOpen ? "chevron-up" : "chevron-down"} size={11} />
              </button>
            )}
            {menuGroups.length > 0 && (
              <>
                <Tooltip label={`Actions for ${item.motion.name}`}>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`Actions for ${item.motion.name}`}
                    icon={<Glyph name="ellipsis" size={12} />}
                    {...menu.button}
                  />
                </Tooltip>
                <ActionMenu menu={menu} label={item.motion.name} groups={menuGroups} />
              </>
            )}
          </div>
        )}
      </footer>
      {hasParams && paramsOpen && (
        <div className="screens-motion-params" id={paramsId}>
          <ParamControls
            label={`Parameters for ${item.motion.name}`}
            params={declared}
            values={values}
            onValue={(name, value) => setValues((prev) => ({ ...prev, [name]: value }))}
          />
        </div>
      )}
    </article>
  );
}

export function MotionsGallery({
  doc,
  groups,
  query,
  appearance,
  backdrop,
  canOpenLibrary,
  locked,
  onOpenMotion,
  onOpenLibrary,
  onCopy,
  renderLibraryHead,
}: {
  readonly doc: DesignFile;
  readonly groups: readonly MotionGroup[];
  readonly query: string;
  readonly appearance: "light" | "dark";
  readonly backdrop: SheetBackdrop;
  readonly canOpenLibrary: (fileId: string) => boolean;
  readonly locked?: string;
  readonly onOpenMotion?: (motionId: string) => void;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onCopy?: (item: SheetMotion) => void;
  readonly renderLibraryHead?: (group: MotionGroup) => ReactNode;
}) {
  if (!groups.length)
    return (
      <div className="screens-sheet-empty">
        {query.trim() ? "No motions match that search." : "No motions yet."}
      </div>
    );
  return groups.map((group) => (
    <section
      key={`motions:${group.key}`}
      className="screens-sheet-section"
      aria-label={group.library ? `Motions from ${group.library.title}` : "Motions"}
    >
      {group.library && renderLibraryHead ? (
        renderLibraryHead(group)
      ) : (
        <div className="screens-sheet-section-head">
          <h3 className="screens-sheet-section-title">
            {group.library ? `${group.library.title} · v${group.library.rev}` : "Motions"}
          </h3>
          <span className="screens-sheet-section-meta">{group.items.length}</span>
        </div>
      )}
      <div className="screens-motions-grid">
        {group.items.map((item) => (
          <MotionCard
            key={item.id}
            doc={doc}
            item={item}
            appearance={appearance}
            backdrop={backdrop}
            canOpenLibrary={item.library ? canOpenLibrary(item.library.file) : false}
            {...(locked !== undefined && { locked })}
            {...(onOpenMotion && { onOpenMotion })}
            {...(onOpenLibrary && { onOpenLibrary })}
            {...(onCopy && { onCopy })}
          />
        ))}
      </div>
    </section>
  ));
}
