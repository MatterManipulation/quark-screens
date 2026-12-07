// Marks & Fonts section on the Components Sheet: custom project image/SVG assets (including
// carried library assets tagged with `kit`), Matter's built-in `matter:*` glyphs, and custom
// WOFF2 font faces on Light / Dark / Both tiles.
import { type CSSProperties, useEffect, useMemo } from "react";
import { matterIconNames } from "../../../src/model/icons.js";
import type { DesignFile } from "../../../src/model/types.js";
import { customFontFamily, registerDocFonts } from "../../art/fonts.js";
import { assetCatalog, filterAssets } from "../assets/model.js";
import { Glyph } from "../glyph.js";
import { iconWords } from "../inspector/IconPicker.js";
import type { SheetAppearance, SheetBackdrop } from "./ComponentCard.js";
import { libraryLabel, stageVars } from "./model.js";

type Props = {
  readonly doc: DesignFile;
  readonly query: string;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly assetUrl: (id: string) => string | undefined;
};

const matterIconSet = new Set(matterIconNames);

/** Concrete CSS font-weight for previewing a static weight (`"500"`) or variable range (`"100 900"`). */
function sampleFontWeight(weight: string | undefined): number {
  if (!weight) return 400;
  const parts = weight.trim().split(/\s+/).map(Number);
  const first = parts[0];
  const second = parts[1];
  if (!first || Number.isNaN(first)) return 400;
  if (second && !Number.isNaN(second)) return Math.max(first, Math.min(second, 400));
  return first;
}

/** Collect `matter:*` glyphs referenced anywhere in the file's screens, components, or libraries. */
function usedMatterGlyphs(doc: DesignFile): readonly string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("matter:") && matterIconSet.has(value)) found.add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value && typeof value === "object") {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(doc.pages);
  walk(doc.components);
  walk(doc.libraries);
  return matterIconNames.filter((name) => found.has(name));
}

function matchesGlyph(name: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${name} ${iconWords(name)}`.toLowerCase();
  return words.every((word) => hay.includes(word));
}

function MatterGlyphGrid({
  glyphs,
  label,
  appearance,
  backdrop,
  surfaces,
  lightVars,
  darkVars,
}: {
  readonly glyphs: readonly string[];
  readonly label: string;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly surfaces: readonly ("light" | "dark")[];
  readonly lightVars: CSSProperties;
  readonly darkVars: CSSProperties;
}) {
  return (
    <ul className="screens-marks-grid" aria-label={label}>
      {glyphs.map((name) => {
        const title = iconWords(name);
        return (
          <li key={name} className="screens-mark-tile" data-glyph={name}>
            <div className="screens-mark-preview" data-both={appearance === "both" || undefined}>
              {surfaces.map((surface) => (
                <div
                  key={surface}
                  className="screens-mark-well"
                  data-surface={surface}
                  data-backdrop={backdrop}
                  style={surface === "light" ? lightVars : darkVars}
                >
                  <Glyph name={name} size={28} />
                </div>
              ))}
            </div>
            <div className="screens-mark-meta">
              <div className="screens-mark-title-row">
                <span className="screens-mark-name" title={title}>
                  {title}
                </span>
                <span className="screens-comp-card-badge">Matter</span>
              </div>
              <span className="screens-mark-sub">{name}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function MarksAndFonts({ doc, query, appearance, backdrop, assetUrl }: Props) {
  useEffect(() => {
    void registerDocFonts(doc, assetUrl);
  }, [doc, assetUrl]);

  const entries = useMemo(() => filterAssets(assetCatalog(doc), query), [doc, query]);
  const marks = useMemo(
    () => entries.filter((entry) => entry.asset.type !== "font/woff2"),
    [entries],
  );
  const fonts = useMemo(
    () => entries.filter((entry) => entry.asset.type === "font/woff2"),
    [entries],
  );
  const usedGlyphs = useMemo(() => usedMatterGlyphs(doc), [doc]);
  const usedGlyphSet = useMemo(() => new Set(usedGlyphs), [usedGlyphs]);
  const filteredUsedGlyphs = useMemo(
    () => usedGlyphs.filter((name) => matchesGlyph(name, query)),
    [usedGlyphs, query],
  );
  const filteredRefGlyphs = useMemo(
    () => matterIconNames.filter((name) => !usedGlyphSet.has(name) && matchesGlyph(name, query)),
    [usedGlyphSet, query],
  );

  const surfaces: readonly ("light" | "dark")[] =
    appearance === "both" ? ["light", "dark"] : [appearance];
  const lightVars = useMemo(() => stageVars(doc, "light") as CSSProperties, [doc]);
  const darkVars = useMemo(() => stageVars(doc, "dark") as CSSProperties, [doc]);
  const trimmed = query.trim();
  const primaryCount = marks.length + fonts.length + filteredUsedGlyphs.length;

  if (primaryCount === 0 && (!trimmed || filteredRefGlyphs.length === 0)) {
    return (
      <section className="screens-sheet-section" aria-label="Marks & Fonts">
        <div className="screens-sheet-section-head">
          <h3 className="screens-sheet-section-title">Marks &amp; Fonts</h3>
        </div>
        <div className="screens-sheet-empty">
          {trimmed
            ? "No marks or fonts match that search."
            : "No custom marks or fonts in this file yet."}
        </div>
        {!trimmed && filteredRefGlyphs.length > 0 && (
          <details className="screens-marks-ref">
            <summary className="screens-marks-ref-summary">
              Built-in Matter glyphs · {filteredRefGlyphs.length}
            </summary>
            <MatterGlyphGrid
              glyphs={filteredRefGlyphs}
              label="Built-in Matter glyphs"
              appearance={appearance}
              backdrop={backdrop}
              surfaces={surfaces}
              lightVars={lightVars}
              darkVars={darkVars}
            />
          </details>
        )}
      </section>
    );
  }

  return (
    <section className="screens-sheet-section" aria-label="Marks & Fonts">
      <div className="screens-sheet-section-head">
        <h3 className="screens-sheet-section-title">Marks &amp; Fonts</h3>
        <span className="screens-sheet-section-meta">
          {primaryCount > 0 ? primaryCount : filteredRefGlyphs.length}
        </span>
      </div>

      {marks.length > 0 && (
        <ul className="screens-marks-grid" aria-label="Marks and pictures">
          {marks.map((entry) => {
            const url = assetUrl(entry.id);
            const from = entry.asset.kit ? libraryLabel(doc, entry.asset.kit) : undefined;
            return (
              <li key={entry.id} className="screens-mark-tile" data-asset={entry.id}>
                <div
                  className="screens-mark-preview"
                  data-both={appearance === "both" || undefined}
                >
                  {surfaces.map((surface) => (
                    <div
                      key={surface}
                      className="screens-mark-well"
                      data-surface={surface}
                      data-backdrop={backdrop}
                      style={surface === "light" ? lightVars : darkVars}
                    >
                      {url ? (
                        <img src={url} alt={entry.label} draggable={false} />
                      ) : (
                        <Glyph name="image" size={18} />
                      )}
                    </div>
                  ))}
                </div>
                <div className="screens-mark-meta">
                  <div className="screens-mark-title-row">
                    <span className="screens-mark-name" title={entry.label}>
                      {entry.label}
                    </span>
                    {from && <span className="screens-comp-card-badge">{from}</span>}
                  </div>
                  <span className="screens-mark-sub">
                    {entry.kind} · {entry.asset.w}×{entry.asset.h}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {filteredUsedGlyphs.length > 0 && (
        <MatterGlyphGrid
          glyphs={filteredUsedGlyphs}
          label="Matter glyphs used"
          appearance={appearance}
          backdrop={backdrop}
          surfaces={surfaces}
          lightVars={lightVars}
          darkVars={darkVars}
        />
      )}

      {fonts.length > 0 && (
        <ul className="screens-marks-grid" aria-label="Custom fonts">
          {fonts.map((entry) => {
            const family = customFontFamily(entry.asset);
            const from = entry.asset.kit ? libraryLabel(doc, entry.asset.kit) : undefined;
            const descriptor =
              entry.asset.style === "italic"
                ? `${entry.asset.weight ?? "400"} italic`
                : (entry.asset.weight ?? "400");
            return (
              <li key={entry.id} className="screens-mark-tile" data-font={entry.id}>
                <div
                  className="screens-mark-preview"
                  data-both={appearance === "both" || undefined}
                >
                  {surfaces.map((surface) => (
                    <div
                      key={surface}
                      className="screens-mark-well"
                      data-surface={surface}
                      data-backdrop={backdrop}
                      style={surface === "light" ? lightVars : darkVars}
                    >
                      <div
                        className="screens-font-sample"
                        style={{
                          fontFamily: `"${family}"`,
                          fontStyle: entry.asset.style ?? "normal",
                          fontWeight: sampleFontWeight(entry.asset.weight),
                        }}
                      >
                        <span className="screens-font-aa">Aa</span>
                        <span className="screens-font-line">The quick brown fox</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="screens-mark-meta">
                  <div className="screens-mark-title-row">
                    <span className="screens-mark-name" title={family}>
                      {family}
                    </span>
                    {from && <span className="screens-comp-card-badge">{from}</span>}
                  </div>
                  <span className="screens-mark-sub">WOFF2 · {descriptor}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {filteredRefGlyphs.length > 0 &&
        (trimmed && primaryCount === 0 ? (
          <MatterGlyphGrid
            glyphs={filteredRefGlyphs}
            label="Built-in Matter glyphs"
            appearance={appearance}
            backdrop={backdrop}
            surfaces={surfaces}
            lightVars={lightVars}
            darkVars={darkVars}
          />
        ) : (
          <details className="screens-marks-ref">
            <summary className="screens-marks-ref-summary">
              {usedGlyphs.length > 0
                ? `More Matter glyphs · ${filteredRefGlyphs.length}`
                : `Built-in Matter glyphs · ${filteredRefGlyphs.length}`}
            </summary>
            <MatterGlyphGrid
              glyphs={filteredRefGlyphs}
              label="Built-in Matter glyphs"
              appearance={appearance}
              backdrop={backdrop}
              surfaces={surfaces}
              lightVars={lightVars}
              darkVars={darkVars}
            />
          </details>
        ))}
    </section>
  );
}
