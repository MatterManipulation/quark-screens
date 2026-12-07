// Unselected Inspector Style dials: live token-system exploration (Palette, Fonts,
// Corners, Density). Pure one-step token transforms with full Undo — zero hidden metadata.
import "./style-dials.css";
import { MenuField, Segmented } from "@matter/ui";
import { useState } from "react";
import type { Op } from "../../../src/model/edit.js";
import { effectiveTokens } from "../../../src/model/library-view.js";
import {
  activeCorners,
  activeDensity,
  activeFontPairing,
  activePalette,
  type CornerStop,
  cornerOptions,
  cornersOps,
  type DensityStop,
  densityOps,
  densityOptions,
  fontPairingOps,
  fontPairings,
  paletteOps,
  palettePresets,
} from "../../../src/model/style-dials.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";

export function StyleDials({
  doc,
  mode,
  onApply,
}: {
  readonly doc: DesignFile;
  readonly mode: string;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
}) {
  const [open, setOpen] = useState(true);
  const tokens = effectiveTokens(doc);
  const palette = activePalette(tokens);
  const pairing = activeFontPairing(tokens);
  const corners = activeCorners(tokens);
  const density = activeDensity(tokens);
  const hasCorners = cornersOps(tokens, corners).length > 0;
  const hasDensity = densityOps(tokens, density).length > 0;
  const dark = mode === "dark";

  return (
    <section className="screens-style" aria-label="Style">
      <div className="screens-style-bar">
        <button
          type="button"
          className="screens-style-head"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className="screens-style-title">Style</span>
          <Glyph name={open ? "chevron-down" : "chevron-right"} size={12} />
        </button>
      </div>
      {open && (
        <div className="screens-style-body">
          <div className="screens-style-row">
            <span className="screens-style-label">Palette</span>
            <fieldset className="screens-style-palettes" aria-label="Palette presets">
              {palettePresets.map((item) => {
                const isActive = palette === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="screens-style-swatch"
                    data-active={isActive || undefined}
                    aria-label={`${item.label} palette`}
                    aria-pressed={isActive}
                    title={item.label}
                    onClick={() => {
                      const ops = paletteOps(tokens, item.id);
                      if (ops.length) onApply(ops, `Switch to ${item.label} palette`);
                    }}
                  >
                    <span
                      className="screens-style-swatch-half"
                      style={{ background: dark ? item.darkGround : item.lightGround }}
                    />
                    <span
                      className="screens-style-swatch-half"
                      style={{ background: dark ? item.darkAccent : item.lightAccent }}
                    />
                  </button>
                );
              })}
            </fieldset>
          </div>

          <div className="screens-style-row">
            <span className="screens-style-label">Fonts</span>
            <MenuField
              size="sm"
              label="Font pairing"
              className="screens-insp-menu screens-style-control"
              value={pairing}
              options={[
                ...(pairing === "" ? [{ value: "", label: "Custom" }] : []),
                ...fontPairings.map((item) => ({
                  value: item.id,
                  label: item.label,
                  description:
                    item.display === item.sans ? item.display : `${item.display} + ${item.sans}`,
                  face: `"${item.display}"`,
                })),
              ]}
              onChange={(next) => {
                if (!next) return;
                const ops = fontPairingOps(tokens, next);
                const chosen = fontPairings.find((p) => p.id === next);
                if (ops.length) onApply(ops, `Switch to ${chosen?.label ?? next} fonts`);
              }}
            />
          </div>

          {hasCorners && (
            <div className="screens-style-row">
              <span className="screens-style-label">Corners</span>
              <div className="screens-style-control">
                <Segmented
                  label="Corner roundness"
                  className="screens-style-seg"
                  value={corners}
                  options={[...cornerOptions]}
                  onChange={(next) => {
                    const ops = cornersOps(tokens, next as CornerStop);
                    if (ops.length) onApply(ops, `Set corners to ${next}`);
                  }}
                />
              </div>
            </div>
          )}

          {hasDensity && (
            <div className="screens-style-row">
              <span className="screens-style-label">Density</span>
              <div className="screens-style-control">
                <Segmented
                  label="Spacing density"
                  className="screens-style-seg"
                  value={density}
                  options={[...densityOptions]}
                  onChange={(next) => {
                    const ops = densityOps(tokens, next as DensityStop);
                    if (ops.length) onApply(ops, `Set spacing to ${next}`);
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
