// Marks & Fonts section on the Shelf:
// - Project SVG/PNG marks and used `matter:*` glyphs as crisp 56x56 plates with a 22px mark
//   centered and name on hover/tooltip; remaining built-in `matter:*` glyphs behind a disclosure.
// - Custom WOFF2 fonts as full-width 56px specimen rows at 24px with family & weight faint on right.
import { Tooltip } from "@matter/ui";
import { type CSSProperties, useEffect, useMemo } from "react";
import { matterIconNames } from "../../../src/model/icons.js";
import type { DesignFile } from "../../../src/model/types.js";
import { customFontFamily, registerDocFonts } from "../../art/fonts.js";
import { assetCatalog, filterAssets } from "../assets/model.js";
import { Glyph } from "../glyph.js";
import { iconWords } from "../inspector/IconPicker.js";
import type { SheetAppearance, SheetBackdrop } from "./ComponentCard.js";
import { libraryLabel, stageVars, usedMatterGlyphs } from "./model.js";

type Props = {
  readonly doc: DesignFile;
  readonly query: string;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly assetUrl: (id: string) => string | undefined;
  /** On the Marks & Fonts tab of a file with no marks or fonts yet, show the built-in glyphs open. */
  readonly catalogOpen?: boolean;
};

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

function matchesGlyph(name: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${name} ${iconWords(name)}`.toLowerCase();
  return words.every((word) => hay.includes(word));
}

function MatterGlyphGrid({
  glyphs,
  label,
  surface,
  backdrop,
  vars,
}: {
  readonly glyphs: readonly string[];
  readonly label: string;
  readonly surface: "light" | "dark";
  readonly backdrop: SheetBackdrop;
  readonly vars: CSSProperties;
}) {
  return (
    <ul className="screens-marks-grid" aria-label={label}>
      {glyphs.map((name) => {
        const title = iconWords(name);
        const hint = `${title} · ${name}`;
        return (
          <li key={name} className="screens-mark-tile" data-glyph={name}>
            <Tooltip label={hint}>
              <div
                role="img"
                className="screens-mark-well"
                data-surface={surface}
                data-backdrop={backdrop}
                style={vars}
                aria-label={hint}
              >
                <Glyph name={name} size={22} />
              </div>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

export function MarksAndFonts({
  doc,
  query,
  appearance,
  backdrop,
  assetUrl,
  catalogOpen = false,
}: Props) {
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

  const surface: "light" | "dark" = appearance === "dark" ? "dark" : "light";
  const vars = useMemo(() => stageVars(doc, surface) as CSSProperties, [doc, surface]);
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
          <details className="screens-marks-ref" open={catalogOpen}>
            <summary className="screens-marks-ref-summary">
              Built-in Matter glyphs · {filteredRefGlyphs.length}
            </summary>
            <MatterGlyphGrid
              glyphs={filteredRefGlyphs}
              label="Built-in Matter glyphs"
              surface={surface}
              backdrop={backdrop}
              vars={vars}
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
            const hint = from ? `${entry.label} · ${from}` : entry.label;
            return (
              <li key={entry.id} className="screens-mark-tile" data-asset={entry.id}>
                <Tooltip label={hint}>
                  <div
                    role="img"
                    className="screens-mark-well"
                    data-surface={surface}
                    data-backdrop={backdrop}
                    style={vars}
                    aria-label={hint}
                  >
                    {url ? (
                      <img src={url} alt={entry.label} draggable={false} />
                    ) : (
                      <Glyph name="image" size={22} />
                    )}
                  </div>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}

      {filteredUsedGlyphs.length > 0 && (
        <MatterGlyphGrid
          glyphs={filteredUsedGlyphs}
          label="Matter glyphs used"
          surface={surface}
          backdrop={backdrop}
          vars={vars}
        />
      )}

      {fonts.length > 0 && (
        <ul className="screens-font-list" aria-label="Custom fonts">
          {fonts.map((entry) => {
            const family = customFontFamily(entry.asset);
            const from = entry.asset.kit ? libraryLabel(doc, entry.asset.kit) : undefined;
            const descriptor =
              entry.asset.style === "italic"
                ? `${entry.asset.weight ?? "400"} italic`
                : (entry.asset.weight ?? "400");
            return (
              <li
                key={entry.id}
                className="screens-font-row"
                data-font={entry.id}
                data-surface={surface}
                data-backdrop={backdrop}
                style={vars}
              >
                <span
                  className="screens-font-sample"
                  style={{
                    fontFamily: `"${family}"`,
                    fontStyle: entry.asset.style ?? "normal",
                    fontWeight: sampleFontWeight(entry.asset.weight),
                  }}
                >
                  {family} — The quick brown fox
                </span>
                <span className="screens-font-meta">
                  {family} · {descriptor}
                  {from ? ` · ${from}` : ""}
                </span>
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
            surface={surface}
            backdrop={backdrop}
            vars={vars}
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
              surface={surface}
              backdrop={backdrop}
              vars={vars}
            />
          </details>
        ))}
    </section>
  );
}
