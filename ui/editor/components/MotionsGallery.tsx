// The Components Sheet's Motions section: every local and linked motion playing live in Light,
// Dark or Both, with its params as controls (held per card) and, for a linked motion, Open in
// its library and Copy to this file.
import { Button } from "@matter/ui";
import { type CSSProperties, useMemo, useState } from "react";
import { effectiveTokens } from "../../../src/model/library-view.js";
import { resolveMotionParams, resolveMotionTokens } from "../../../src/model/motions.js";
import { makeResolver } from "../../../src/model/tokens.js";
import type { DesignFile, MotionParamValue } from "../../../src/model/types.js";
import { MotionCanvas } from "../../art/MotionCanvas.js";
import { motionLight } from "../../art/motion-light.js";
import { Glyph } from "../glyph.js";
import type { SheetAppearance, SheetBackdrop } from "./ComponentCard.js";
import { type MotionGroup, modeForAppearance, type SheetMotion, stageVars } from "./model.js";
import { ParamControls } from "./ParamControls.js";

/** The size a motion plays at on its card. */
const SPECIMEN_W = 280;
const SPECIMEN_H = 180;

type CardProps = {
  readonly doc: DesignFile;
  readonly item: SheetMotion;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly canOpenLibrary: boolean;
  readonly locked?: string;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onCopy?: (item: SheetMotion) => void;
};

/**
 * One motion live in one mode, with the card's params. It reads light or dark from the ground
 * its stage paints, which in a file with one mode is the Light or Dark stage's own, not the mode's.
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
  onOpenLibrary,
  onCopy,
}: CardProps) {
  const [values, setValues] = useState<Readonly<Record<string, MotionParamValue>>>({});
  const surfaces: readonly ("light" | "dark")[] =
    appearance === "both" ? ["light", "dark"] : [appearance];
  const library = item.kit !== undefined ? item.library : undefined;
  return (
    <article
      className="screens-comp-card"
      data-motion-card={item.id}
      data-source={library ? "library" : "local"}
      aria-label={item.motion.name}
    >
      <header className="screens-comp-card-head">
        <span className="screens-comp-card-pick" data-static="">
          <Glyph name="sparkles" size={13} className="screens-row-glyph" />
          <span className="screens-comp-card-name">{item.motion.name}</span>
          <span className="screens-comp-card-badge">{library ? library.title : "Local"}</span>
        </span>
        <ParamControls
          label={`Parameters for ${item.motion.name}`}
          params={item.motion.params ?? {}}
          values={values}
          onValue={(name, value) => setValues((prev) => ({ ...prev, [name]: value }))}
        />
        {library && (
          <div className="screens-comp-card-acts">
            {canOpenLibrary && onOpenLibrary && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Glyph name="external-link" size={12} />}
                onClick={() => onOpenLibrary(library.file)}
              >
                Open in {library.title}
              </Button>
            )}
            {onCopy && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Glyph name="copy" size={12} />}
                disabled={Boolean(locked)}
                title={locked}
                onClick={() => onCopy(item)}
              >
                Copy to this file
              </Button>
            )}
          </div>
        )}
      </header>
      <div className="screens-comp-surfaces" data-both={appearance === "both" || undefined}>
        {surfaces.map((surface) => {
          const vars = stageVars(doc, surface);
          return (
            <div
              key={surface}
              className="screens-specimen-stage screens-motion-stage"
              data-surface={surface}
              data-backdrop={backdrop}
              style={vars as CSSProperties}
            >
              {appearance === "both" && (
                <span className="screens-specimen-mode-tag">
                  {surface === "light" ? "Light" : "Dark"}
                </span>
              )}
              <div className="screens-specimen-pane">
                <MotionSpecimen
                  doc={doc}
                  item={item}
                  surface={surface}
                  ground={vars["--sheet-ground"]}
                  values={values}
                />
              </div>
            </div>
          );
        })}
      </div>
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
  onOpenLibrary,
  onCopy,
}: {
  readonly doc: DesignFile;
  readonly groups: readonly MotionGroup[];
  readonly query: string;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly canOpenLibrary: (fileId: string) => boolean;
  readonly locked?: string;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onCopy?: (item: SheetMotion) => void;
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
      aria-label={group.library ? `Motions from ${group.library.title}` : "Local motions"}
    >
      <div className="screens-sheet-section-head">
        <h3 className="screens-sheet-section-title">
          {group.library
            ? `Motions from ${group.library.title} · v${group.library.rev}`
            : "Local motions"}
        </h3>
        <span className="screens-sheet-section-meta">{group.items.length}</span>
      </div>
      <div className="screens-comp-list">
        {group.items.map((item) => (
          <MotionCard
            key={item.id}
            doc={doc}
            item={item}
            appearance={appearance}
            backdrop={backdrop}
            canOpenLibrary={item.library ? canOpenLibrary(item.library.file) : false}
            {...(locked !== undefined && { locked })}
            {...(onOpenLibrary && { onOpenLibrary })}
            {...(onCopy && { onCopy })}
          />
        ))}
      </div>
    </section>
  ));
}
