// Component Workbench: one component alone at 1:1 on a calm dot-grid stage. Edit picks its own
// layers right on the specimen (synced with the Component Inspector), with a breadcrumb and
// Escape stepping out; Try changes every prop live. Light, Dark or both side by side, over its
// plate or a glass backdrop, at 100% or fitted; fill-width components at a host width.
import "./component-workbench.css";
import { useMatterVariables } from "@matter/sdk/window";
import { Button, useWindowKeys } from "@matter/ui";
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { componentProvenance, withLibraries } from "../../../src/model/library-view.js";
import type {
  Component,
  Components,
  DesignFile,
  Node,
  PropValue,
  Screen,
} from "../../../src/model/types.js";
import { Art } from "../../art/Art.js";
import { Glyph, layerName } from "../glyph.js";
import { type ActiveVariant, resolveVariant } from "../inspector/target.js";
import {
  modeForAppearance,
  primaryVariantProp,
  secondaryInteractiveProps,
  stageVars,
  variantLabel,
} from "./model.js";
import { StateDock, TryStrip } from "./WorkbenchControls.js";
import {
  clampHostWidth,
  DEFAULT_HOST_WIDTH,
  drawnLayer,
  escapeTarget,
  HOST_WIDTH_PRESETS,
  isNestedInstance,
  layerPath,
  pickedLayer,
  widthKind,
  workbenchArtWidth,
  workbenchScreen,
} from "./workbench-model.js";

/** What Editor.tsx passes to open one component in the Workbench. */
export interface ComponentWorkbenchProps {
  readonly doc: DesignFile;
  /** A local component ID, or a linked one (`<kit>.<id>`). */
  readonly componentId: string;
  /** The primary variant to open on (a variant clicked on the gallery's plate). */
  readonly initialVariant?: string;
  readonly assetUrl: (id: string) => string | undefined;
  /** The component layer picked, shared with the Component Inspector; undefined: none. */
  readonly selectedLayer: string | undefined;
  readonly onSelectLayer: (layerId: string | undefined) => void;
  /** Back to the Components gallery: ‹ Components, or Escape with no inner layer picked. */
  readonly onBack: () => void;
  /** Reports when Studio switches between Edit and Try (Editor hides the Inspector in Try). */
  readonly onModeChange?: (mode: "edit" | "try") => void;
  /** Reports the active primary variant so ComponentInspector edits land in its delta. */
  readonly onVariantChange?: (variant: ActiveVariant | undefined) => void;
  readonly canOpenLibrary?: boolean;
  readonly busyDetach?: boolean;
  readonly locked?: string;
  readonly onOpenLibrary?: (fileId: string) => void;
  readonly onDetach?: (componentId: string) => void;
}

type BenchMode = "edit" | "try";
type Appearance = "light" | "dark" | "compare";
type Scale = "actual" | "fit";
type Values = Readonly<Record<string, PropValue>>;

type Mark = {
  readonly key: string;
  readonly kind: "selected" | "hover";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tag?: string;
  readonly note?: string;
  readonly flip?: boolean;
};

type TagBox = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

/** Room the stage leaves around the plates when fitting them. */
const FIT_MARGIN = 64;
const WIDTH_KEY_STEP = 10;
const TAG_HEIGHT = 20;
const TAG_GAP = 3;

/** Every element drawing `layer` inside `host`, in document order (including repeated rows). */
function drawnElements(host: Element, layer: string, rootId: string): Element[] {
  const want = drawnLayer(layer, rootId);
  return [...host.querySelectorAll("[data-layer]")].filter((element) => {
    const value = element.getAttribute("data-layer");
    return value === want || (value !== null && value.replace(/#\d+$/, "") === want);
  });
}

function sameMarks(a: readonly Mark[], b: readonly Mark[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function tagRectOf(
  x: number,
  y: number,
  h: number,
  flip: boolean,
  tag: string,
  note?: string,
): TagBox {
  const text = note ? `${tag} · ${note}` : tag;
  const estWidth = Math.max(48, text.length * 6.5 + 16);
  const top = flip ? y + h + TAG_GAP : y - TAG_GAP - TAG_HEIGHT;
  return { left: x - 1, right: x - 1 + estWidth, top, bottom: top + TAG_HEIGHT };
}

function boxesOverlap(a: TagBox, b: TagBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Unified segmented control used across Studio's header toolbar (supports crisp SVG glyphs). */
function BenchSegmented<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly value: Value;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
    readonly icon?: ReactNode;
  }[];
  readonly onChange: (value: Value) => void;
}) {
  const name = useId();
  return (
    <div className="screens-bench-seg" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <label
            key={option.value}
            className="screens-bench-seg-opt"
            data-active={active || undefined}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={active}
              onChange={() => onChange(option.value)}
            />
            {option.icon}
            <span>{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}

/** One 1:1 plate: the specimen on its ground, with a host-width handle for fill components. */
function Plate({
  file,
  screen,
  artWidth,
  mode,
  surface,
  state,
  label,
  assetUrl,
  resize,
}: {
  readonly file: DesignFile;
  readonly screen: Screen;
  readonly artWidth?: number;
  readonly mode: string;
  readonly surface: "light" | "dark";
  readonly state?: string;
  readonly label?: string;
  readonly assetUrl: (id: string) => string | undefined;
  readonly resize?: {
    readonly width: number;
    readonly scale: number;
    readonly onWidth: (width: number) => void;
  };
}) {
  const drag = useRef<{ readonly x: number; readonly width: number } | undefined>(undefined);
  const vars = useMemo(() => stageVars(file, surface) as CSSProperties, [file, surface]);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!resize) return;
    event.preventDefault();
    event.stopPropagation();
    drag.current = { x: event.clientX, width: resize.width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!resize || !from) return;
    resize.onWidth(clampHostWidth(from.width + (event.clientX - from.x) / (resize.scale || 1)));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = undefined;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!resize) return;
    const step = event.shiftKey ? WIDTH_KEY_STEP * 10 : WIDTH_KEY_STEP;
    if (event.key === "ArrowLeft") resize.onWidth(clampHostWidth(resize.width - step));
    else if (event.key === "ArrowRight") resize.onWidth(clampHostWidth(resize.width + step));
    else return;
    event.preventDefault();
  };
  return (
    <figure className="screens-bench-plate-cell" data-surface={surface}>
      <div
        className="screens-bench-plate"
        data-surface={surface}
        {...(state !== undefined && { "data-plate-state": state })}
        style={vars}
      >
        <Art
          file={file}
          screen={screen}
          {...(artWidth !== undefined && { width: artWidth })}
          mode={mode}
          assetUrl={assetUrl}
          still
          liveMotion
          specimen
        />
        {resize && (
          // biome-ignore lint/a11y/useSemanticElements: a draggable splitter, not a rule
          <div
            className="screens-bench-width-handle screens-bench-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Host width"
            aria-valuenow={resize.width}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        )}
      </div>
      {label && <figcaption className="screens-bench-caption">{label}</figcaption>}
    </figure>
  );
}

function Breadcrumb({
  component,
  components,
  path,
  nested,
  onSelect,
}: {
  readonly component: Component;
  readonly components: Components | undefined;
  readonly path: readonly Node[];
  readonly nested: boolean;
  readonly onSelect: (layer: string) => void;
}) {
  return (
    <nav className="screens-bench-crumbs" aria-label="Layer path">
      {path.map((node, index) => {
        const last = index === path.length - 1;
        const name = index === 0 ? component.name : layerName(node, components);
        return (
          <span key={node.id} className="screens-bench-crumb">
            {index > 0 && (
              <span className="screens-bench-crumb-sep" aria-hidden="true">
                ›
              </span>
            )}
            <button
              type="button"
              className="screens-bench-crumb-button"
              aria-current={last ? "location" : undefined}
              onClick={() => onSelect(node.id)}
            >
              {name}
            </button>
          </span>
        );
      })}
      {nested && <span className="screens-bench-owner">Nested instance in {component.name}</span>}
    </nav>
  );
}

function Bench({
  doc,
  componentId,
  initialVariant,
  assetUrl,
  selectedLayer,
  onSelectLayer,
  onBack,
  onModeChange,
  onVariantChange,
  canOpenLibrary,
  busyDetach,
  locked,
  onOpenLibrary,
  onDetach,
}: ComponentWorkbenchProps) {
  const viewDoc = useMemo(() => withLibraries(doc), [doc]);
  const component = viewDoc.components?.[componentId];
  const provenance = componentProvenance(doc, componentId);
  const library = provenance?.kind === "library" ? doc.libraries?.[provenance.kit] : undefined;

  // Opens in Matter's own appearance, as the gallery does.
  const matterScheme = useMatterVariables()["color-scheme"];
  const [mode, setMode] = useState<BenchMode>("edit");
  const [appearance, setAppearance] = useState<Appearance>(() =>
    matterScheme === "dark" || matterScheme === "light"
      ? matterScheme
      : doc.tokens.modes[0]?.toLowerCase().includes("dark")
        ? "dark"
        : "light",
  );
  const [scale, setScale] = useState<Scale>("actual");
  const [glass, setGlass] = useState(false);
  const [allStates, setAllStates] = useState(false);
  // A fill component with its own max width opens at that width, not wider.
  const [hostWidth, setHostWidth] = useState(() => {
    const maxW = component?.root.maxW;
    return typeof maxW === "number" && maxW < DEFAULT_HOST_WIDTH
      ? clampHostWidth(maxW)
      : DEFAULT_HOST_WIDTH;
  });
  const [values, setValues] = useState<Values>(() => {
    const variant = component && initialVariant ? primaryVariantProp(component) : undefined;
    return variant && initialVariant && variant.options.includes(initialVariant)
      ? { [variant.name]: initialVariant }
      : {};
  });
  const [hover, setHover] = useState<string>();
  const [fit, setFit] = useState(1);
  const [marks, setMarks] = useState<readonly Mark[]>([]);

  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const plates = useRef<HTMLDivElement>(null);

  const primary = useMemo(
    () => (component ? primaryVariantProp(component) : undefined),
    [component],
  );
  const secondary = useMemo(
    () => (component ? secondaryInteractiveProps(component) : []),
    [component],
  );
  const editing = mode === "edit";
  const showAllStates = editing && allStates && Boolean(primary);
  const currentPrimary =
    primary &&
    (typeof values[primary.name] === "string" &&
    primary.options.includes(values[primary.name] as string)
      ? (values[primary.name] as string)
      : primary.default);
  const activeVariant = useMemo<ActiveVariant | undefined>(
    () =>
      primary && currentPrimary !== undefined
        ? { prop: primary.name, value: currentPrimary }
        : undefined,
    [primary, currentPrimary],
  );
  useEffect(() => {
    onVariantChange?.(activeVariant);
  }, [onVariantChange, activeVariant]);

  const activeTree = useMemo(() => {
    if (!component) return undefined;
    return resolveVariant(component, activeVariant)?.tree ?? component.root;
  }, [component, activeVariant]);

  const kind = component ? widthKind(component, values) : "hug";
  const zoom = scale === "fit" ? fit : 1;
  const rootId = component?.root.id ?? "";
  const components = viewDoc.components;

  const setValue = (name: string, value: PropValue) =>
    setValues((prev) => ({ ...prev, [name]: value }));

  const changeMode = (next: BenchMode) => {
    setMode(next);
    setHover(undefined);
    if (next === "try") setAllStates(false);
    onModeChange?.(next);
  };

  const surfaces: readonly ("light" | "dark")[] =
    appearance === "compare" ? ["light", "dark"] : [appearance];
  // One specimen screen per state shown, kept while nothing it draws changes: Art is memoised,
  // so hovering and picking never redraw the specimen (and live motions keep running).
  const cells = useMemo(() => {
    const states: readonly (string | undefined)[] =
      showAllStates && primary ? primary.options : [undefined];
    return states.map((state) => {
      const cellProps =
        state !== undefined && primary ? { ...values, [primary.name]: state } : values;
      return {
        state,
        screen: workbenchScreen(viewDoc, componentId, cellProps, hostWidth),
        artWidth: workbenchArtWidth(viewDoc, componentId, cellProps, hostWidth),
      };
    });
  }, [showAllStates, primary, viewDoc, componentId, values, hostWidth]);

  // Marks: the picked and hovered layers' outlines over every plate, measured after each draw.
  const measure = () => {
    const host = board.current;
    if (!host || !editing || !component || !activeTree) {
      setMarks((prev) => (prev.length ? [] : prev));
      return;
    }
    const origin = host.getBoundingClientRect();
    const next: Mark[] = [];
    const selectedTagBoxes: TagBox[] = [];
    const add = (layer: string | undefined, markKind: Mark["kind"]) => {
      if (!layer) return;
      const node = layerPath(activeTree, layer).at(-1);
      if (!node) return;
      const name = layer === rootId ? component.name : layerName(node, components);
      const nested = layer !== rootId && isNestedInstance(activeTree, layer);
      const note = nested ? `Nested instance in ${component.name}` : undefined;
      drawnElements(host, layer, rootId).forEach((element, index) => {
        const rect = element.getBoundingClientRect();
        const x = rect.left - origin.left;
        const y = rect.top - origin.top;
        const w = rect.width;
        const h = rect.height;
        const flip = y < TAG_HEIGHT + TAG_GAP + 4;
        let showTag = index === 0;
        if (showTag) {
          const box = tagRectOf(x, y, h, flip, name, note);
          if (markKind === "selected") {
            selectedTagBoxes.push(box);
          } else if (selectedTagBoxes.some((taken) => boxesOverlap(taken, box))) {
            showTag = false;
          }
        }
        next.push({
          key: `${markKind}:${index}`,
          kind: markKind,
          x,
          y,
          w,
          h,
          ...(flip && { flip }),
          ...(showTag && { tag: name }),
          ...(showTag && note && { note }),
        });
      });
    };
    add(selectedLayer, "selected");
    if (hover !== selectedLayer) add(hover, "hover");
    setMarks((prev) => (sameMarks(prev, next) ? prev : next));
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;
  useLayoutEffect(() => measureRef.current());

  // Fit: the plates scaled to BOTH the stage's width and height, never above 1:1.
  useLayoutEffect(() => {
    if (scale !== "fit") return;
    const outer = stage.current;
    const inner = plates.current;
    if (!outer || !inner) return;
    const refit = () => {
      const current = Number(inner.style.zoom || 1) || 1;
      const rect = inner.getBoundingClientRect();
      const naturalW = rect.width / current;
      const naturalH = rect.height / current;
      const roomW = outer.clientWidth - FIT_MARGIN;
      const roomH = outer.clientHeight - FIT_MARGIN;
      const wScale = naturalW > 0 && roomW > 0 ? roomW / naturalW : 1;
      const hScale = naturalH > 0 && roomH > 0 ? roomH / naturalH : 1;
      const next = Math.min(1, wScale, hScale);
      setFit((prev) => (Math.abs(prev - next) < 0.01 ? prev : next));
    };
    refit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      refit();
      measureRef.current();
    });
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [scale]);

  useLayoutEffect(() => {
    const host = board.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureRef.current());
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useWindowKeys((event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (activeTree && selectedLayer && selectedLayer !== rootId)
        onSelectLayer(escapeTarget(activeTree, selectedLayer));
      else onBack();
      return;
    }
    // The dock's keys work where the dock is: Try has its own strip.
    if (!editing || !primary) return;
    if (/^[1-9]$/.test(event.key)) {
      const option = primary.options[Number(event.key) - 1];
      if (option === undefined) return;
      event.preventDefault();
      setAllStates(false);
      setValue(primary.name, option);
    } else if (event.key.toLowerCase() === "a" && !event.shiftKey) {
      event.preventDefault();
      setAllStates((on) => !on);
    }
  });

  const pickAt = (target: EventTarget | null) => {
    const element = target instanceof Element ? target.closest("[data-layer]") : null;
    const drawn = element?.getAttribute("data-layer");
    return drawn ? pickedLayer(drawn, rootId) : undefined;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!editing) return;
    const next = pickAt(event.target)?.layer;
    if (next !== hover) setHover(next);
  };
  const onStageClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!editing) return;
    const target = event.target instanceof Element ? event.target : null;
    if (
      target?.closest(
        ".screens-bench-dock, .screens-bench-crumbs, .screens-bench-crumb, .screens-bench-width-handle, .screens-bench-resize, .screens-bench-widthbar",
      )
    )
      return;
    const picked = pickAt(target);
    if (picked) {
      event.preventDefault();
      if (showAllStates && primary) {
        const plateState = target?.closest("[data-plate-state]")?.getAttribute("data-plate-state");
        if (plateState) setValue(primary.name, plateState);
      }
    }
    onSelectLayer(picked?.layer);
  };

  const header = (
    <header className="screens-bench-head">
      <div className="screens-bench-lead">
        <Button size="sm" variant="ghost" onClick={onBack} aria-label="Back to Components">
          ‹ Components
        </Button>
        <span className="screens-bench-slash" aria-hidden="true">
          /
        </span>
        <h2 className="screens-bench-name">{component?.name ?? componentId}</h2>
        {library && (
          <>
            <span className="screens-bench-pill">
              From {library.title} · v{library.rev}
            </span>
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
            {onDetach && (
              <Button
                size="xs"
                variant="ghost"
                icon={<Glyph name="copy" size={12} />}
                busy={busyDetach}
                disabled={Boolean(locked)}
                title={locked}
                onClick={() => onDetach(componentId)}
              >
                Copy to this file
              </Button>
            )}
          </>
        )}
      </div>
      {component && (
        <div className="screens-bench-tools">
          <BenchSegmented<BenchMode>
            label="Mode"
            value={mode}
            options={[
              { value: "edit", label: "Edit" },
              { value: "try", label: "Try" },
            ]}
            onChange={changeMode}
          />
          <span className="screens-bench-rule" aria-hidden="true" />
          <BenchSegmented<Scale>
            label="Scale"
            value={scale}
            options={[
              { value: "actual", label: "100%" },
              { value: "fit", label: "Fit" },
            ]}
            onChange={setScale}
          />
          <span className="screens-bench-rule" aria-hidden="true" />
          <BenchSegmented<Appearance>
            label="Appearance"
            value={appearance}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              {
                value: "compare",
                label: "Compare",
                icon: <Glyph name="columns-2" size={12} />,
              },
            ]}
            onChange={setAppearance}
          />
          <button
            type="button"
            className="screens-bench-seg-toggle"
            aria-pressed={glass}
            title="Glass backdrop"
            onClick={() => setGlass((on) => !on)}
          >
            Glass
          </button>
        </div>
      )}
    </header>
  );

  if (!component || !activeTree)
    return (
      <section className="screens-bench" aria-label="Component Workbench">
        {header}
        <p className="screens-bench-gone">This component isn't in the file any more.</p>
      </section>
    );

  const path =
    editing && selectedLayer && selectedLayer !== rootId
      ? layerPath(activeTree, selectedLayer)
      : [];

  return (
    <section
      className="screens-bench"
      aria-label={`${component.name} Workbench`}
      data-mode={mode}
      data-component={componentId}
    >
      {header}
      <div className="screens-bench-body">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: stage click picks specimen layers or clears selection */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard picking uses Escape, the breadcrumb, and the Inspector's layers */}
        <div
          className="screens-bench-stage"
          ref={stage}
          data-backdrop={glass ? "glass" : "plate"}
          onClick={onStageClick}
        >
          {(path.length > 1 || kind === "fill") && (
            <div className="screens-bench-stage-top">
              <div className="screens-bench-stage-center">
                {path.length > 1 && (
                  <Breadcrumb
                    component={component}
                    components={components}
                    path={path}
                    nested={isNestedInstance(activeTree, selectedLayer ?? "")}
                    onSelect={(layer) => onSelectLayer(layer)}
                  />
                )}
              </div>
              <div className="screens-bench-stage-end">
                {kind === "fill" && (
                  <fieldset
                    className="screens-bench-widthbar screens-bench-widths"
                    aria-label="Host width"
                  >
                    <output className="screens-bench-readout" aria-label="Host width">
                      {hostWidth}px
                    </output>
                    <span className="screens-bench-rule" aria-hidden="true" />
                    {HOST_WIDTH_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="screens-bench-segment"
                        aria-pressed={hostWidth === preset}
                        onClick={() => setHostWidth(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                  </fieldset>
                )}
              </div>
            </div>
          )}
          <div
            className="screens-bench-board"
            ref={board}
            data-scale={scale}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(undefined)}
          >
            <div
              className="screens-bench-plates"
              ref={plates}
              data-layout={appearance === "compare" && !showAllStates ? "side-by-side" : "stack"}
              style={zoom === 1 ? undefined : ({ zoom } as CSSProperties)}
            >
              {surfaces.map((surface) => (
                <div key={surface} className="screens-bench-row" data-surface={surface}>
                  {cells.map(({ state, screen, artWidth }) => {
                    const label =
                      [
                        appearance === "compare" ? variantLabel(surface) : undefined,
                        state !== undefined ? variantLabel(state) : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ") || undefined;
                    return (
                      <Plate
                        key={state ?? "one"}
                        file={viewDoc}
                        screen={screen}
                        {...(artWidth !== undefined && { artWidth })}
                        mode={modeForAppearance(doc.tokens.modes, surface)}
                        surface={surface}
                        {...(state !== undefined && { state })}
                        {...(label && { label })}
                        assetUrl={assetUrl}
                        {...(kind === "fill" && {
                          resize: { width: hostWidth, scale: zoom, onWidth: setHostWidth },
                        })}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
            {editing && (
              <div className="screens-bench-marks" aria-hidden="true">
                {marks.map((mark) => (
                  <div
                    key={mark.key}
                    className="screens-bench-mark"
                    data-kind={mark.kind}
                    style={{ left: mark.x, top: mark.y, width: mark.w, height: mark.h }}
                  >
                    {mark.tag && (
                      <span
                        className="screens-bench-tag"
                        data-placement={mark.flip ? "below" : undefined}
                      >
                        {mark.tag}
                        {mark.note && (
                          <span className="screens-bench-tag-note"> · {mark.note}</span>
                        )}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {editing && (
            <StateDock
              primary={primary}
              secondary={secondary}
              values={values}
              allStates={showAllStates}
              onValue={setValue}
              onAllStates={setAllStates}
            />
          )}
        </div>
        {!editing && (
          <TryStrip
            component={component}
            values={values}
            onValue={setValue}
            onReset={() => setValues({})}
          />
        )}
      </div>
    </section>
  );
}

/** The Workbench for one component; opening another starts it fresh. */
export function ComponentWorkbench(props: ComponentWorkbenchProps) {
  return <Bench key={props.componentId} {...props} />;
}
