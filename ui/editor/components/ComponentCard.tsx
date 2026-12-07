// One component's variant matrix card on the Components Sheet: renders all primary variant
// options side-by-side in Light, Dark, or Both, over Window or Glass, with live secondary prop
// chips and number sliders; canvas layers inside play live.
import { Button } from "@matter/ui";
import { type CSSProperties, useMemo, useState } from "react";
import { withLibraries } from "../../../src/model/library-view.js";
import type { DesignFile, PropValue } from "../../../src/model/types.js";
import { Art } from "../../art/Art.js";
import { Glyph } from "../glyph.js";
import {
  modeForAppearance,
  primaryVariantProp,
  type SheetComponent,
  secondaryInteractiveProps,
  specimenScreen,
  stageVars,
} from "./model.js";
import { NumberChip } from "./ParamControls.js";

export type SheetAppearance = "light" | "dark" | "both";
export type SheetBackdrop = "window" | "glass";

type Props = {
  readonly doc: DesignFile;
  readonly item: SheetComponent;
  readonly appearance: SheetAppearance;
  readonly backdrop: SheetBackdrop;
  readonly selected: boolean;
  readonly uses: number;
  readonly assetUrl: (id: string) => string | undefined;
  readonly canOpenLibrary?: boolean;
  readonly busyDetach?: boolean;
  readonly locked?: string;
  readonly onSelect: (id: string) => void;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onDetach?: (componentId: string) => void;
};

const cap = (text: string) => (text ? text[0]?.toUpperCase() + text.slice(1) : text);

export function ComponentCard({
  doc,
  item,
  appearance,
  backdrop,
  selected,
  uses,
  assetUrl,
  canOpenLibrary,
  busyDetach,
  locked,
  onSelect,
  onOpenLibrary,
  onDetach,
}: Props) {
  const viewDoc = useMemo(() => withLibraries(doc), [doc]);
  const primary = useMemo(() => primaryVariantProp(item.component), [item.component]);
  const secondary = useMemo(() => secondaryInteractiveProps(item.component), [item.component]);
  const [overrides, setOverrides] = useState<Readonly<Record<string, PropValue>>>({});

  const activeSecondary = useMemo(() => {
    const props: Record<string, PropValue> = {};
    for (const prop of secondary) {
      const val = overrides[prop.name];
      if (val !== undefined) props[prop.name] = val;
    }
    return props;
  }, [secondary, overrides]);

  const cells = useMemo(() => {
    if (!primary) {
      return [
        {
          key: "default",
          label: undefined as string | undefined,
          screen: specimenScreen(viewDoc, item.id, activeSecondary),
        },
      ];
    }
    return primary.options.map((option) => ({
      key: option,
      label: cap(option),
      screen: specimenScreen(viewDoc, item.id, { ...activeSecondary, [primary.name]: option }),
    }));
  }, [primary, viewDoc, item.id, activeSecondary]);

  const surfaces: readonly ("light" | "dark")[] =
    appearance === "both" ? ["light", "dark"] : [appearance];

  const linkedLibrary = item.kit !== undefined ? item.library : undefined;
  const isLinked = linkedLibrary !== undefined;

  return (
    <article
      className="screens-comp-card"
      data-component={item.id}
      data-source={isLinked ? "library" : "local"}
      data-selected={selected || undefined}
      aria-label={item.component.name}
    >
      <header className="screens-comp-card-head">
        <button
          type="button"
          className="screens-comp-card-pick"
          aria-pressed={selected}
          onClick={() => onSelect(item.id)}
        >
          <Glyph name="component" size={13} className="screens-row-glyph" />
          <span className="screens-comp-card-name">{item.component.name}</span>
          <span className="screens-comp-card-badge">
            {linkedLibrary ? linkedLibrary.title : "Local"}
          </span>
        </button>
        {uses > 0 && (
          <span className="screens-comp-card-uses">
            {uses === 1 ? "1 screen" : `${uses} screens`}
          </span>
        )}
        {secondary.length > 0 && (
          <fieldset
            className="screens-comp-chips"
            aria-label={`Properties for ${item.component.name}`}
          >
            {secondary.map((prop) => {
              if (prop.kind === "number") {
                const value = overrides[prop.name];
                return (
                  <NumberChip
                    key={prop.name}
                    name={prop.name}
                    min={prop.min}
                    max={prop.max}
                    {...(prop.step !== undefined && { step: prop.step })}
                    value={typeof value === "number" ? value : prop.default}
                    onValue={(next) => setOverrides((prev) => ({ ...prev, [prop.name]: next }))}
                  />
                );
              }
              if (prop.kind === "toggle") {
                const current =
                  typeof overrides[prop.name] === "boolean"
                    ? (overrides[prop.name] as boolean)
                    : prop.default;
                return (
                  <button
                    key={prop.name}
                    type="button"
                    className="screens-prop-chip"
                    aria-pressed={current}
                    onClick={(event) => {
                      event.stopPropagation();
                      setOverrides((prev) => ({ ...prev, [prop.name]: !current }));
                    }}
                  >
                    <span className="screens-prop-chip-dot" aria-hidden="true" />
                    <span className="screens-prop-chip-val">{cap(prop.name)}</span>
                  </button>
                );
              }
              const current =
                typeof overrides[prop.name] === "string" &&
                prop.options.includes(overrides[prop.name] as string)
                  ? (overrides[prop.name] as string)
                  : prop.default;
              const nextIndex = (prop.options.indexOf(current) + 1) % prop.options.length;
              const nextOption = prop.options[nextIndex] ?? prop.default;
              return (
                <button
                  key={prop.name}
                  type="button"
                  className="screens-prop-chip"
                  title={`${cap(prop.name)}: ${prop.options.join(" · ")}`}
                  aria-label={`${cap(prop.name)}: ${current}. Switch to ${nextOption}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setOverrides((prev) => ({ ...prev, [prop.name]: nextOption }));
                  }}
                >
                  <span className="screens-prop-chip-label">{cap(prop.name)}</span>
                  <span className="screens-prop-chip-val">{cap(current)}</span>
                </button>
              );
            })}
          </fieldset>
        )}
        {linkedLibrary && (
          <div className="screens-comp-card-acts">
            {canOpenLibrary && onOpenLibrary && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Glyph name="external-link" size={12} />}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenLibrary(linkedLibrary.file);
                }}
              >
                Open in {linkedLibrary.title}
              </Button>
            )}
            {onDetach && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Glyph name="copy" size={12} />}
                busy={busyDetach}
                disabled={Boolean(locked)}
                title={locked}
                onClick={(event) => {
                  event.stopPropagation();
                  onDetach(item.id);
                }}
              >
                Copy to this file
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="screens-comp-surfaces" data-both={appearance === "both" || undefined}>
        {surfaces.map((surface) => {
          const mode = modeForAppearance(doc.tokens.modes, surface);
          const vars = stageVars(doc, surface) as CSSProperties;
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection uses the card header button
            // biome-ignore lint/a11y/noStaticElementInteractions: stage click mirrors card header button
            <div
              key={surface}
              className="screens-specimen-stage"
              data-surface={surface}
              data-backdrop={backdrop}
              style={vars}
              onClick={() => onSelect(item.id)}
            >
              {appearance === "both" && (
                <span className="screens-specimen-mode-tag">
                  {surface === "light" ? "Light" : "Dark"}
                </span>
              )}
              <div className="screens-specimen-pane">
                {cells.map((cell) => (
                  <div key={cell.key} className="screens-specimen-cell" data-variant={cell.key}>
                    <div className="screens-specimen-art">
                      <Art
                        file={viewDoc}
                        screen={cell.screen}
                        mode={mode}
                        assetUrl={assetUrl}
                        still
                        liveMotion
                        inert
                      />
                    </div>
                    {cell.label && <span className="screens-specimen-caption">{cell.label}</span>}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </article>
  );
}
