// One component's specimen plate on the Shelf: the specimen at true 1:1 size on `--sheet-ground`,
// a 24px caption bar underneath, and a natural card width (`--card-w`) the Shelf's wrapping rows
// grow from. Variants never stack: small ones stand side by side in one strip; when the strip would
// be too wide (or there are more than six), the default stands alone with a `Idle · 3` switcher.
import { ActionMenu, type MenuGroups, useActionMenu } from "@matter/ui";
import { type CSSProperties, useMemo, useState } from "react";
import { withLibraries } from "../../../src/model/library-view.js";
import type { DesignFile } from "../../../src/model/types.js";
import { Art } from "../../art/Art.js";
import { Glyph } from "../glyph.js";
import {
  modeForAppearance,
  primaryVariantProp,
  type SheetComponent,
  specimenLayout,
  specimenScreen,
  stageVars,
  variantLabel,
} from "./model.js";
import { SpecimenFit } from "./SpecimenFit.js";

export type SheetAppearance = "light" | "dark" | "both";
export type SheetBackdrop = "window" | "glass";

/** Tallest a specimen stands on a plate; a taller one scales down whole instead of being cropped. */
const SPECIMEN_MAX_H = 520;

type Props = {
  readonly doc: DesignFile;
  readonly item: SheetComponent;
  readonly appearance: "light" | "dark";
  readonly backdrop: SheetBackdrop;
  readonly selected: boolean;
  readonly assetUrl: (id: string) => string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onOpenWorkbench?: (id: string, variant?: string) => void;
};

export function ComponentCard({
  doc,
  item,
  appearance,
  backdrop,
  selected,
  assetUrl,
  onSelect,
  onOpenWorkbench,
}: Props) {
  const viewDoc = useMemo(() => withLibraries(doc), [doc]);
  const primary = useMemo(() => primaryVariantProp(item.component), [item.component]);
  const layout = useMemo(() => specimenLayout(item.component), [item.component]);
  const variantCount = layout.variantCount;
  const usesSwitcher = Boolean(primary && variantCount > 1 && !layout.sideBySide);

  const [pickedVariant, setPickedVariant] = useState<string | undefined>();
  const [hoveredVariant, setHoveredVariant] = useState<string | undefined>();
  const switcherMenu = useActionMenu();

  const activeVariant = primary
    ? pickedVariant && primary.options.includes(pickedVariant)
      ? pickedVariant
      : primary.default
    : undefined;

  const hostWidth = item.component.root.w === "fill" ? layout.cellW : undefined;

  const cells = useMemo(() => {
    if (!primary) {
      return [
        {
          key: "default",
          variant: undefined as string | undefined,
          label: undefined as string | undefined,
          screen: specimenScreen(viewDoc, item.id, undefined, hostWidth),
        },
      ];
    }
    if (usesSwitcher) {
      const option = activeVariant ?? primary.default;
      return [
        {
          key: option,
          variant: option,
          label: undefined as string | undefined,
          screen: specimenScreen(viewDoc, item.id, { [primary.name]: option }, hostWidth),
        },
      ];
    }
    return primary.options.map((option) => ({
      key: option,
      variant: option,
      label: variantLabel(option),
      screen: specimenScreen(viewDoc, item.id, { [primary.name]: option }, hostWidth),
    }));
  }, [primary, usesSwitcher, activeVariant, viewDoc, item.id, hostWidth]);

  const multiInteractive = !usesSwitcher && variantCount > 1;
  const mode = modeForAppearance(doc.tokens.modes, appearance);
  const vars = useMemo(() => stageVars(doc, appearance) as CSSProperties, [doc, appearance]);
  const cardStyle = useMemo(
    () => ({ "--card-w": `${layout.cardW}px` }) as CSSProperties,
    [layout.cardW],
  );
  const isLinked = item.kit !== undefined && item.library !== undefined;

  const open = (variant?: string) => {
    onSelect(item.id);
    onOpenWorkbench?.(item.id, variant);
  };

  const switcherGroups: MenuGroups = useMemo(() => {
    if (!primary || !usesSwitcher) return [];
    return [
      primary.options.map((option) => ({
        kind: "choice" as const,
        label: variantLabel(option),
        checked: option === activeVariant,
        onSelect: () => setPickedVariant(option),
      })),
    ];
  }, [primary, usesSwitcher, activeVariant]);

  const pane = (
    <div
      className="screens-specimen-pane"
      data-band={layout.band}
      data-multi={multiInteractive || undefined}
    >
      {cells.map((cell) => {
        const specimen = (
          <SpecimenFit
            width={cell.screen.w}
            hugW={Boolean(cell.screen.hugW)}
            maxHeight={SPECIMEN_MAX_H}
          >
            <Art
              file={viewDoc}
              screen={cell.screen}
              mode={mode}
              assetUrl={assetUrl}
              still
              liveMotion
              inert
              specimen
            />
          </SpecimenFit>
        );
        if (!multiInteractive) {
          return (
            <div key={cell.key} className="screens-specimen-cell" data-variant={cell.key}>
              {specimen}
            </div>
          );
        }
        return (
          <button
            key={cell.key}
            type="button"
            className="screens-specimen-cell"
            data-variant={cell.key}
            data-interactive=""
            aria-label={`${item.component.name}: ${cell.label ?? cell.key}`}
            onMouseEnter={() => setHoveredVariant(cell.variant)}
            onMouseLeave={() =>
              setHoveredVariant((prev) => (prev === cell.variant ? undefined : prev))
            }
            onFocus={() => setHoveredVariant(cell.variant)}
            onBlur={() => setHoveredVariant((prev) => (prev === cell.variant ? undefined : prev))}
            onClick={(event) => {
              event.stopPropagation();
              open(cell.variant);
            }}
          >
            {specimen}
            {cell.label && <span className="screens-specimen-caption">{cell.label}</span>}
          </button>
        );
      })}
    </div>
  );

  return (
    <article
      className="screens-comp-card"
      data-component={item.id}
      data-band={layout.band}
      data-layout={layout.sideBySide ? "strip" : "single"}
      data-source={isLinked ? "library" : "local"}
      data-selected={selected || undefined}
      aria-label={item.component.name}
      style={cardStyle}
    >
      {multiInteractive ? (
        // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation uses the variant buttons and caption button
        // biome-ignore lint/a11y/noStaticElementInteractions: background click mirrors caption button without nesting interactive controls
        <div
          className="screens-specimen-plate screens-specimen-stage"
          data-surface={appearance}
          data-backdrop={backdrop}
          style={vars}
          onClick={() => open(activeVariant)}
        >
          {pane}
        </div>
      ) : (
        <button
          type="button"
          className="screens-specimen-plate screens-specimen-stage"
          aria-label={`Open ${item.component.name}`}
          data-surface={appearance}
          data-backdrop={backdrop}
          style={vars}
          onClick={() => open(activeVariant)}
        >
          {pane}
        </button>
      )}

      <footer className="screens-comp-caption">
        <button
          type="button"
          className="screens-comp-caption-name"
          aria-pressed={selected}
          onClick={() => open(activeVariant)}
        >
          {item.component.name}
        </button>

        {usesSwitcher && primary && activeVariant ? (
          <div className="screens-comp-caption-end">
            <button
              type="button"
              className="screens-variant-switcher"
              aria-label={`Switch ${primary.name} (${variantLabel(activeVariant)}, ${variantCount} options)`}
              {...switcherMenu.button}
              onClick={(event) => {
                event.stopPropagation();
                switcherMenu.button.onClick(event);
              }}
            >
              <span>
                {variantLabel(activeVariant)} · {variantCount}
              </span>
              <Glyph name="chevron-down" size={11} />
            </button>
            <ActionMenu
              menu={switcherMenu}
              label={`${item.component.name} ${primary.name}`}
              groups={switcherGroups}
            />
          </div>
        ) : variantCount > 1 ? (
          <span className="screens-comp-caption-meta">
            {hoveredVariant ? (
              <span className="screens-comp-caption-hover">{variantLabel(hoveredVariant)}</span>
            ) : (
              <>
                {variantCount <= 4 && (
                  <span className="screens-variant-dots" aria-hidden="true">
                    {primary?.options.map((opt) => (
                      <span key={opt} className="screens-variant-dot" />
                    ))}
                  </span>
                )}
                <span>{variantCount} variants</span>
              </>
            )}
          </span>
        ) : null}
      </footer>
    </article>
  );
}
