// The review deck's stage: draws one screen, one component, or the `rest` card's rows.
// Memoised so typing in the comment box never re-renders art (Decision 11).
// One `<Art>` mounts per card and swaps Before/After props in place, never remounting.
// Motions stay stills in chat (`place === "preview"`) and play live only when opened big.
import { Button, Segmented, Tooltip } from "@matter/ui";
import {
  type CSSProperties,
  memo,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { screenById } from "../../src/model/edit.js";
import { effectiveComponents, withLibraries } from "../../src/model/library-view.js";
import type { DesignFile, PropValue, Screen } from "../../src/model/types.js";
import type { CardWire, PartWire } from "../../src/service.js";
import { Art } from "../art/Art.js";
import { stageVars, variantLabel } from "../editor/components/model.js";
import { SpecimenFit } from "../editor/components/SpecimenFit.js";
import {
  drawnLayer,
  widthKind,
  workbenchArtWidth,
  workbenchScreen,
} from "../editor/components/workbench-model.js";
import { modeLabel } from "../editor/Dock.js";
import { Glyph } from "../editor/glyph.js";
import { COMPARE_HOST_WIDTH, changedVariant } from "../editor/keep/ComponentPair.js";
import { type AssetUrlOf, SideView } from "../editor/keep/SideView.js";
import { groupTitles, partSide, splitPart } from "../editor/keep/values.js";
import { type CropRect, clampCropRect, type DeckSide, fitsSideBySide } from "./state.js";

export type DeckPlace = "preview" | "pane" | "window";

type Props = {
  readonly card: CardWire;
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly beforeAssetUrl: (id: string) => string | undefined;
  readonly afterAssetUrl: (id: string) => string | undefined;
  readonly assetUrlOf: AssetUrlOf;
  readonly side: DeckSide;
  readonly onSide: (side: DeckSide) => void;
  readonly mode: string;
  readonly place: DeckPlace;
  readonly onExpand?: (cardId: string) => void;
  readonly optionParts: readonly PartWire[];
};

const HOLD_MS = 180;
const DRAG_THRESHOLD_PX = 6;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.5;
const HUG_GUESS = 900;
const SIDE_GAP = 16;

const sideOptions = [
  { value: "before", label: "Before" },
  { value: "after", label: "After" },
] as const;

const changeTags: Readonly<Record<PartWire["change"], string | undefined>> = {
  added: "New",
  removed: "Removed",
  changed: undefined,
};

type RestGroup = {
  readonly kind: keyof typeof groupTitles;
  readonly items: readonly PartWire[];
};

function restGroups(
  ids: readonly string[],
  optionParts: readonly PartWire[],
): readonly RestGroup[] {
  const byId = new Map(optionParts.map((part) => [part.id, part]));
  const items: PartWire[] = ids.map((id) => {
    const found = byId.get(id);
    if (found) return found;
    const parsed = splitPart(id);
    const kind =
      parsed.kind === "token" ||
      parsed.kind === "component" ||
      parsed.kind === "link" ||
      parsed.kind === "picture" ||
      parsed.kind === "page"
        ? parsed.kind
        : "other";
    return {
      id,
      kind,
      name: parsed.key || id,
      change: "changed",
      needs: [],
    };
  });
  return (Object.keys(groupTitles) as (keyof typeof groupTitles)[])
    .map((kind) => ({ kind, items: items.filter((item) => item.kind === kind) }))
    .filter((group) => group.items.length > 0);
}

/** `rest` card: non-screen, non-component parts drawn as Before/After rows like Compare. */
function RestView({
  card,
  current,
  proposed,
  mode,
  assetUrlOf,
  optionParts,
}: {
  readonly card: CardWire;
  readonly current: DesignFile;
  readonly proposed: DesignFile;
  readonly mode: string;
  readonly assetUrlOf: AssetUrlOf;
  readonly optionParts: readonly PartWire[];
}) {
  const groups = useMemo(() => restGroups(card.parts, optionParts), [card.parts, optionParts]);
  if (groups.length === 0) {
    return <p className="screens-deck-absent">No other items changed.</p>;
  }
  return (
    <div className="screens-deck-rest">
      <div className="screens-deck-rest-head">
        <span>Before</span>
        <span>After</span>
      </div>
      {groups.map((group) => (
        <section
          key={group.kind}
          className="screens-deck-rest-group"
          aria-label={groupTitles[group.kind]}
        >
          <h3 className="screens-deck-rest-title">{groupTitles[group.kind]}</h3>
          <ul className="screens-deck-rest-rows">
            {group.items.map((part) => (
              <li key={part.id} className="screens-deck-rest-row" data-kind={part.kind}>
                <span className="screens-deck-rest-name">
                  <span className="screens-deck-rest-label">{part.name}</span>
                  {changeTags[part.change] && (
                    <span className="screens-deck-rest-tag">{changeTags[part.change]}</span>
                  )}
                </span>
                <SideView
                  side={partSide(current, part.id, mode, proposed)}
                  doc={current}
                  mode={mode}
                  assetUrlOf={assetUrlOf}
                />
                <SideView
                  side={partSide(proposed, part.id, mode, current)}
                  doc={proposed}
                  mode={mode}
                  assetUrlOf={assetUrlOf}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export const DeckStage = memo(function DeckStage({
  card,
  current,
  proposed,
  beforeAssetUrl,
  afterAssetUrl,
  assetUrlOf,
  side,
  onSide,
  mode,
  place,
  onExpand,
  optionParts,
}: Props) {
  const big = place !== "preview";
  const stageBodyRef = useRef<HTMLDivElement>(null);
  const artWrapRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ readonly w: number; readonly h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ readonly x: number; readonly y: number }>({ x: 0, y: 0 });
  const [showWhole, setShowWhole] = useState(false);
  const [holding, setHolding] = useState(false);
  const [panning, setPanning] = useState(false);
  const [measured, setMeasured] = useState<{
    readonly key: string;
    readonly rect: CropRect;
    readonly naturalW: number;
    readonly naturalH: number;
  }>();

  const pointerRef = useRef<{
    readonly id: number;
    readonly startX: number;
    readonly startY: number;
    readonly startPanX: number;
    readonly startPanY: number;
    readonly timer: ReturnType<typeof setTimeout> | undefined;
    held: boolean;
    dragged: boolean;
  } | null>(null);

  // Reset per-card zoom, pan and whole-screen override when switching cards.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setShowWhole(false);
    setHolding(false);
    setPanning(false);
  }, [card.id]);

  // Clean up any pending hold timer on unmount.
  useEffect(() => {
    return () => {
      if (pointerRef.current?.timer) clearTimeout(pointerRef.current.timer);
    };
  }, []);

  // Track available stage viewport size for exact fitting.
  useLayoutEffect(() => {
    const el = stageBodyRef.current;
    if (!el) return;
    const measureRoom = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setRoom((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measureRoom();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureRoom);
    observer.observe(el);
    return () => observer.disconnect();
  }, [card.kind]);

  const shownSide: DeckSide = holding ? "before" : side;
  const activeDoc = shownSide === "before" ? current : proposed;
  const activeAssetUrl = shownSide === "before" ? beforeAssetUrl : afterAssetUrl;

  // Screen card details.
  const screenId =
    card.kind === "screen" ? (card.screen ?? card.id.slice("screen:".length)) : undefined;
  const beforeScreen: Screen | undefined = screenId ? screenById(current, screenId) : undefined;
  const afterScreen: Screen | undefined = screenId ? screenById(proposed, screenId) : undefined;
  const activeScreen = shownSide === "before" ? beforeScreen : afterScreen;
  const stateFor = (scr: Screen | undefined) =>
    scr && card.state && scr.states?.some((s) => s.id === card.state) ? card.state : undefined;
  const beforeState = stateFor(beforeScreen);
  const afterState = stateFor(afterScreen);
  const activeState = stateFor(activeScreen);

  // Component card details (reuses ComponentPair's specimen approach).
  const componentId =
    card.kind === "component"
      ? (card.component ??
        (card.id.startsWith("component:") ? card.id.slice("component:".length) : card.id))
      : undefined;
  const beforeView = useMemo(() => withLibraries(current), [current]);
  const afterView = useMemo(() => withLibraries(proposed), [proposed]);
  const afterComponent = componentId ? afterView.components?.[componentId] : undefined;

  const cropKey =
    card.layer &&
    ((card.kind === "screen" && afterScreen) || (card.kind === "component" && afterComponent))
      ? `${card.id}:${card.layer}`
      : undefined;

  const shownVariant = useMemo(
    () =>
      componentId
        ? changedVariant(
            effectiveComponents(current)?.[componentId],
            effectiveComponents(proposed)?.[componentId],
          )
        : undefined,
    [componentId, current, proposed],
  );
  const compProps = useMemo<Readonly<Record<string, PropValue>>>(
    () => (shownVariant ? { [shownVariant.prop]: shownVariant.value } : {}),
    [shownVariant],
  );
  const activeView = shownSide === "before" ? beforeView : afterView;
  const activeComponent = componentId ? activeView.components?.[componentId] : undefined;
  const compSurface: "light" | "dark" = mode.toLowerCase().includes("dark") ? "dark" : "light";
  const compVars = useMemo(
    () => stageVars(activeView, compSurface) as CSSProperties,
    [activeView, compSurface],
  );
  const beforeCompScreen = useMemo(
    () =>
      componentId
        ? workbenchScreen(beforeView, componentId, compProps, COMPARE_HOST_WIDTH)
        : undefined,
    [beforeView, componentId, compProps],
  );
  const afterCompScreen = useMemo(
    () =>
      componentId
        ? workbenchScreen(afterView, componentId, compProps, COMPARE_HOST_WIDTH)
        : undefined,
    [afterView, componentId, compProps],
  );
  const beforeCompArtWidth = useMemo(
    () =>
      componentId
        ? workbenchArtWidth(beforeView, componentId, compProps, COMPARE_HOST_WIDTH)
        : undefined,
    [beforeView, componentId, compProps],
  );
  const afterCompArtWidth = useMemo(
    () =>
      componentId
        ? workbenchArtWidth(afterView, componentId, compProps, COMPARE_HOST_WIDTH)
        : undefined,
    [afterView, componentId, compProps],
  );
  const compScreen = shownSide === "before" ? beforeCompScreen : afterCompScreen;
  const compArtWidth = shownSide === "before" ? beforeCompArtWidth : afterCompArtWidth;
  const compHugW = activeComponent !== undefined && widthKind(activeComponent, compProps) === "hug";

  // Where pill text: screen/component name · state/variant · mode.
  const whereName =
    card.kind === "screen"
      ? (afterScreen?.name ?? beforeScreen?.name ?? card.title)
      : card.kind === "component"
        ? (afterView.components?.[componentId ?? ""]?.name ??
          beforeView.components?.[componentId ?? ""]?.name ??
          card.title)
        : card.title;
  const whereState =
    card.kind === "screen" && card.state
      ? (afterScreen?.states?.find((s) => s.id === card.state)?.name ??
        beforeScreen?.states?.find((s) => s.id === card.state)?.name ??
        card.state)
      : card.kind === "component" && shownVariant
        ? variantLabel(shownVariant.value)
        : undefined;
  const whereMode = proposed.tokens.modes.length > 1 || card.mode ? modeLabel(mode) : undefined;
  const whereTitle = [whereName, whereState, whereMode].filter(Boolean).join(" · ");

  // Screen and cropped-component fit math.
  const matchedMeasure = cropKey && measured?.key === cropKey ? measured : undefined;
  const screenW = card.kind === "screen" ? (activeScreen?.w ?? 1) : (matchedMeasure?.naturalW ?? 1);
  const screenH =
    card.kind === "screen"
      ? activeScreen
        ? activeScreen.h === "hug"
          ? HUG_GUESS
          : activeScreen.h
        : 1
      : (matchedMeasure?.naturalH ?? 1);
  const hasCrop = matchedMeasure !== undefined;
  const activeCrop = !showWhole ? matchedMeasure?.rect : undefined;
  const crop: CropRect = activeCrop ?? { x: 0, y: 0, w: screenW, h: screenH };
  const maxFit = activeCrop ? 2.5 : 1;
  const roomReady = room.w > 0 && room.h > 0;
  // Tall pictures with both sides show Before beside After when two fit at the single-picture scale.
  // Both are drawn in one frame, so a screen the change resized keeps the switch.
  const bothSides =
    (card.kind === "screen" &&
      beforeScreen !== undefined &&
      afterScreen !== undefined &&
      beforeScreen.w === afterScreen.w &&
      beforeScreen.h === afterScreen.h) ||
    (card.kind === "component" &&
      Boolean(
        cropKey &&
          hasCrop &&
          componentId &&
          beforeView.components?.[componentId] &&
          afterView.components?.[componentId],
      ));
  const sideBySide = bothSides && roomReady && fitsSideBySide(crop, room, maxFit, SIDE_GAP);
  const fitScale = roomReady ? Math.min(room.w / crop.w, room.h / crop.h, maxFit) : 0;
  const effectiveScale = fitScale * zoom;
  const clipW =
    zoom > 1 ? (sideBySide ? Math.max(1, (room.w - SIDE_GAP) / 2) : room.w) : crop.w * fitScale;
  const clipH = zoom > 1 ? room.h : crop.h * fitScale;
  const tx =
    effectiveScale > 0 ? (clipW / 2 + pan.x) / effectiveScale - (crop.x + crop.w / 2) : -crop.x;
  const ty =
    effectiveScale > 0 ? (clipH / 2 + pan.y) / effectiveScale - (crop.y + crop.h / 2) : -crop.y;

  // One crop rectangle measured on After and reused unchanged for Before (screens and components).
  useLayoutEffect(() => {
    if (!cropKey || !card.layer || (!sideBySide && shownSide !== "after")) return;
    if (measured?.key === cropKey) return;
    const wrap = artWrapRef.current;
    if (!wrap) return;
    const artEl = wrap.querySelector<HTMLElement>(".screens-art");
    if (!artEl) return;
    const layerAttr =
      card.kind === "component" && afterComponent
        ? drawnLayer(card.layer, afterComponent.root.id)
        : card.layer;
    const targetEl =
      artEl.querySelector<Element>(`[data-layer="${CSS.escape(layerAttr)}"]`) ??
      (layerAttr !== card.layer
        ? artEl.querySelector<Element>(`[data-layer="${CSS.escape(card.layer)}"]`)
        : null);
    const artRect = artEl.getBoundingClientRect();
    if (artRect.width <= 0 || artRect.height <= 0) return;
    // A layer the change hides has no box to look at: the whole screen or component shows.
    const box = targetEl?.getBoundingClientRect();
    const targetRect = box && box.width > 0 && box.height > 0 ? box : artRect;
    const naturalW =
      card.kind === "screen" && afterScreen ? afterScreen.w : artEl.offsetWidth || artRect.width;
    const pxPerDesign = artRect.width / naturalW;
    if (!Number.isFinite(pxPerDesign) || pxPerDesign <= 0) return;
    const naturalH =
      card.kind === "screen" && afterScreen
        ? afterScreen.h === "hug"
          ? Math.max(1, artRect.height / pxPerDesign)
          : afterScreen.h
        : artEl.offsetHeight || Math.max(1, artRect.height / pxPerDesign);
    const raw: CropRect = {
      x: (targetRect.left - artRect.left) / pxPerDesign,
      y: (targetRect.top - artRect.top) / pxPerDesign,
      w: targetRect.width / pxPerDesign,
      h: targetRect.height / pxPerDesign,
    };
    setMeasured({
      key: cropKey,
      rect: clampCropRect(raw, naturalW, naturalH),
      naturalW,
      naturalH,
    });
  }, [
    cropKey,
    card.kind,
    card.layer,
    afterScreen,
    afterComponent,
    sideBySide,
    shownSide,
    measured?.key,
    room.w,
    room.h,
  ]);

  // Pointer interactions: hold shows Before (when single); click opens big (preview); drag pans when zoomed.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (pointerRef.current?.timer) clearTimeout(pointerRef.current.timer);
    const entry = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      timer: sideBySide
        ? undefined
        : setTimeout(() => {
            if (pointerRef.current === entry && !entry.dragged) {
              entry.held = true;
              setHolding(true);
            }
          }, HOLD_MS),
      held: false,
      dragged: false,
    };
    pointerRef.current = entry;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const entry = pointerRef.current;
    if (!entry || entry.id !== event.pointerId) return;
    const dx = event.clientX - entry.startX;
    const dy = event.clientY - entry.startY;
    if (!entry.dragged && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      entry.dragged = true;
      if (entry.timer) clearTimeout(entry.timer);
      if (big && zoom > 1 && !entry.held) {
        setPanning(true);
      }
    }
    if (big && zoom > 1 && entry.dragged && !entry.held) {
      setPan({ x: entry.startPanX + dx, y: entry.startPanY + dy });
    }
  };

  const endPointer = (event: PointerEvent<HTMLDivElement>, allowClick: boolean) => {
    const entry = pointerRef.current;
    if (!entry || entry.id !== event.pointerId) return;
    if (entry.timer) clearTimeout(entry.timer);
    pointerRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    if (entry.held) {
      setHolding(false);
    } else if (allowClick && !entry.dragged && !big) {
      onExpand?.(card.id);
    }
    setPanning(false);
  };

  const zoomBy = (factor: number) => {
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev * factor).toFixed(2))));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  if (card.kind === "rest") {
    return (
      <div className="screens-deck-stage" data-kind="rest">
        <RestView
          card={card}
          current={current}
          proposed={proposed}
          mode={mode}
          assetUrlOf={assetUrlOf}
          optionParts={optionParts}
        />
      </div>
    );
  }

  return (
    <div
      className="screens-deck-stage"
      data-kind={card.kind}
      data-side-by-side={sideBySide ? "" : undefined}
      data-zoomed={zoom > 1 ? "" : undefined}
      data-holding={holding ? "" : undefined}
      data-panning={panning ? "" : undefined}
    >
      <span className="screens-deck-where" title={whereTitle}>
        <b className="screens-deck-where-name">{whereName}</b>
        {whereState && (
          <>
            <span className="screens-deck-where-dot" aria-hidden="true">
              ·
            </span>
            <span className="screens-deck-where-state">{whereState}</span>
          </>
        )}
        {whereMode && (
          <span className="screens-deck-extra">
            <span className="screens-deck-where-dot" aria-hidden="true">
              ·
            </span>
            <span>{whereMode}</span>
          </span>
        )}
      </span>

      {!sideBySide && (
        <Segmented
          label="Before or After"
          className="screens-deck-seg"
          value={shownSide}
          options={sideOptions}
          onChange={onSide}
        />
      )}

      <div
        className="screens-deck-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, true)}
        onPointerCancel={(e) => endPointer(e, false)}
        onWheel={
          big
            ? (event) => {
                if (!event.ctrlKey && !event.metaKey) return;
                event.preventDefault();
                zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15);
              }
            : undefined
        }
      >
        <div ref={stageBodyRef} className="screens-deck-room">
          {card.kind === "screen" ? (
            sideBySide && beforeScreen && afterScreen ? (
              <div className="screens-deck-pair">
                <div className="screens-deck-side-col">
                  <div
                    className="screens-deck-art-clip"
                    data-cropped={activeCrop ? "" : undefined}
                    style={{ width: clipW, height: clipH }}
                  >
                    <div
                      className="screens-deck-art-inner"
                      style={{
                        transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                        transformOrigin: "0 0",
                      }}
                    >
                      <Art
                        file={current}
                        screen={beforeScreen}
                        state={beforeState}
                        mode={mode}
                        assetUrl={beforeAssetUrl}
                        still
                        liveMotion={big}
                        inert
                      />
                    </div>
                  </div>
                  <span className="screens-deck-side-label">Before</span>
                </div>
                <div className="screens-deck-side-col">
                  <div
                    className="screens-deck-art-clip"
                    data-cropped={activeCrop ? "" : undefined}
                    style={{ width: clipW, height: clipH }}
                  >
                    <div
                      ref={artWrapRef}
                      className="screens-deck-art-inner"
                      style={{
                        transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                        transformOrigin: "0 0",
                      }}
                    >
                      <Art
                        file={proposed}
                        screen={afterScreen}
                        state={afterState}
                        mode={mode}
                        assetUrl={afterAssetUrl}
                        still
                        liveMotion={big}
                        inert
                      />
                    </div>
                  </div>
                  <span className="screens-deck-side-label">After</span>
                </div>
              </div>
            ) : activeScreen ? (
              <div
                className="screens-deck-art-clip"
                data-cropped={activeCrop ? "" : undefined}
                data-measuring={!roomReady ? "" : undefined}
                style={roomReady ? { width: clipW, height: clipH } : undefined}
              >
                <div
                  ref={artWrapRef}
                  className="screens-deck-art-inner"
                  style={
                    effectiveScale > 0
                      ? {
                          transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                          transformOrigin: "0 0",
                        }
                      : undefined
                  }
                >
                  <Art
                    file={activeDoc}
                    screen={activeScreen}
                    state={activeState}
                    mode={mode}
                    assetUrl={activeAssetUrl}
                    still
                    liveMotion={big}
                    inert
                  />
                </div>
              </div>
            ) : (
              <p className="screens-deck-absent">
                {shownSide === "before" ? "New in this change" : "Removed in this change"}
              </p>
            )
          ) : activeComponent && compScreen ? (
            cropKey ? (
              sideBySide && beforeCompScreen && afterCompScreen ? (
                <div className="screens-deck-pair">
                  <div className="screens-deck-side-col">
                    <div
                      className="screens-deck-art-clip screens-deck-specimen-clip"
                      data-surface={compSurface}
                      data-cropped={activeCrop ? "" : undefined}
                      style={{ ...compVars, width: clipW, height: clipH }}
                    >
                      <div
                        className="screens-deck-art-inner"
                        style={{
                          transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                          transformOrigin: "0 0",
                        }}
                      >
                        <Art
                          file={beforeView}
                          screen={beforeCompScreen}
                          {...(beforeCompArtWidth !== undefined && { width: beforeCompArtWidth })}
                          mode={mode}
                          assetUrl={beforeAssetUrl}
                          still
                          liveMotion={big}
                          specimen
                          inert
                        />
                      </div>
                    </div>
                    <span className="screens-deck-side-label">Before</span>
                  </div>
                  <div className="screens-deck-side-col">
                    <div
                      className="screens-deck-art-clip screens-deck-specimen-clip"
                      data-surface={compSurface}
                      data-cropped={activeCrop ? "" : undefined}
                      style={{ ...compVars, width: clipW, height: clipH }}
                    >
                      <div
                        ref={artWrapRef}
                        className="screens-deck-art-inner"
                        style={{
                          transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                          transformOrigin: "0 0",
                        }}
                      >
                        <Art
                          file={afterView}
                          screen={afterCompScreen}
                          {...(afterCompArtWidth !== undefined && { width: afterCompArtWidth })}
                          mode={mode}
                          assetUrl={afterAssetUrl}
                          still
                          liveMotion={big}
                          specimen
                          inert
                        />
                      </div>
                    </div>
                    <span className="screens-deck-side-label">After</span>
                  </div>
                </div>
              ) : (
                <div
                  className="screens-deck-art-clip screens-deck-specimen-clip"
                  data-surface={compSurface}
                  data-cropped={activeCrop ? "" : undefined}
                  data-measuring={!(roomReady && hasCrop) ? "" : undefined}
                  style={{
                    ...compVars,
                    ...(roomReady && hasCrop ? { width: clipW, height: clipH } : undefined),
                  }}
                >
                  <div
                    ref={artWrapRef}
                    className="screens-deck-art-inner"
                    style={
                      hasCrop && effectiveScale > 0
                        ? {
                            transform: `scale(${effectiveScale}) translate(${tx}px, ${ty}px)`,
                            transformOrigin: "0 0",
                          }
                        : undefined
                    }
                  >
                    <Art
                      file={activeView}
                      screen={compScreen}
                      {...(compArtWidth !== undefined && { width: compArtWidth })}
                      mode={mode}
                      assetUrl={activeAssetUrl}
                      still
                      liveMotion={big}
                      specimen
                      inert
                    />
                  </div>
                </div>
              )
            ) : (
              <div
                className="screens-deck-specimen"
                data-surface={compSurface}
                style={{
                  ...compVars,
                  ...(zoom > 1
                    ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }
                    : undefined),
                }}
              >
                <SpecimenFit
                  width={compArtWidth ?? compScreen.w}
                  hugW={compHugW}
                  maxHeight={room.h > 0 ? Math.max(80, room.h - 24) : undefined}
                >
                  <Art
                    file={activeView}
                    screen={compScreen}
                    {...(compArtWidth !== undefined && { width: compArtWidth })}
                    mode={mode}
                    assetUrl={activeAssetUrl}
                    still
                    liveMotion={big}
                    specimen
                    inert
                  />
                </SpecimenFit>
              </div>
            )
          ) : (
            <p className="screens-deck-absent">
              {shownSide === "before" ? "New in this change" : "Removed in this change"}
            </p>
          )}
        </div>
      </div>

      {!sideBySide && <span className="screens-deck-hold">Hold the picture to see before</span>}

      <span className="screens-deck-tools">
        {big ? (
          <>
            {zoom > 1 && (
              <Tooltip label="Reset zoom">
                <Button
                  size="xs"
                  variant="ghost"
                  className="screens-deck-zoom-pct"
                  aria-label="Reset zoom"
                  onClick={resetZoom}
                >
                  {Math.round(zoom * 100)}%
                </Button>
              </Tooltip>
            )}
            <Tooltip label="Zoom out">
              <Button
                size="xs"
                variant="ghost"
                aria-label="Zoom out"
                disabled={zoom <= MIN_ZOOM}
                icon={<Glyph name="zoom-out" size={14} />}
                onClick={() => zoomBy(1 / ZOOM_STEP)}
              />
            </Tooltip>
            <Tooltip label="Zoom in">
              <Button
                size="xs"
                variant="ghost"
                aria-label="Zoom in"
                disabled={zoom >= MAX_ZOOM}
                icon={<Glyph name="zoom-in" size={14} />}
                onClick={() => zoomBy(ZOOM_STEP)}
              />
            </Tooltip>
            {cropKey && (
              <Tooltip
                label={
                  showWhole
                    ? "Fit to change"
                    : card.kind === "component"
                      ? "Show whole component"
                      : "Show whole screen"
                }
              >
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={
                    showWhole
                      ? "Fit to change"
                      : card.kind === "component"
                        ? "Show whole component"
                        : "Show whole screen"
                  }
                  aria-pressed={showWhole}
                  icon={<Glyph name={showWhole ? "minimize-2" : "maximize-2"} size={14} />}
                  onClick={() => {
                    resetZoom();
                    setShowWhole((prev) => !prev);
                  }}
                />
              </Tooltip>
            )}
          </>
        ) : (
          onExpand && (
            <Button
              size="xs"
              variant="ghost"
              icon={<Glyph name="maximize-2" size={14} />}
              onClick={() => onExpand(card.id)}
            >
              Open big
            </Button>
          )
        )}
      </span>
    </div>
  );
});
