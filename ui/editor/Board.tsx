import {
  forwardRef,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { drawnTree, ownerOf } from "../../src/model/components.js";
import { shownTree, templateOf } from "../../src/model/data.js";
import { applyOps, type Op, screenById } from "../../src/model/edit.js";
import { effectiveTokens } from "../../src/model/library-view.js";
import { findNode, stateTree } from "../../src/model/states.js";
import { drawnFrom } from "../../src/model/still.js";
import { makeResolver } from "../../src/model/tokens.js";
import type { DesignFile, Node, Page, Screen } from "../../src/model/types.js";
import { Art } from "../art/Art.js";
import { Arrows, useArrowPaths } from "./Arrows.js";
import { type Drop, dropAt } from "./board-drop.js";
import {
  anyInView,
  type FitHold,
  pageArea,
  refitArea,
  resizedScreen,
  screenArea,
  screenInView,
} from "./board-view.js";
import { EmptyFrames } from "./EmptyFrames.js";
import { Outline, SelectionHandles, TypingHere } from "./FrameMarks.js";
import { type Box, DropLine, type Handle } from "./HandMarks.js";
import { dragFreeOps, isFree, moveOps, pickLayer, resizeOps, type Scope } from "./hand.js";
import { Measure } from "./inspect/Measure.js";
import { SafeGuides, WidthFrames } from "./WidthFrames.js";

export type Camera = { readonly x: number; readonly y: number; readonly zoom: number };
export type BoardHandle = {
  readonly fit: (animate?: boolean) => void;
  readonly goTo: (screen: string) => void;
  readonly zoomBy: (factor: number) => void;
  /** The screen in the middle of the view, or the nearest. */
  readonly inView: () => string | undefined;
};

type Props = {
  readonly doc: DesignFile;
  readonly page: Page;
  readonly mode: string;
  readonly assetUrl: (id: string) => string | undefined;
  readonly screen: string | undefined;
  readonly selected: ReadonlySet<string>;
  readonly states: Readonly<Record<string, string>>;
  readonly onScreen: (screen: string | undefined) => void;
  readonly onLayer: (screen: string, layer: string, extend: boolean) => void;
  /** The width the chosen screen is edited at, when it isn't its own. */
  readonly editingWidth?: number;
  /** A pick in one of a screen's other widths: edits go to that width from now on. */
  readonly onPickAt: (
    screen: string,
    layer: string | undefined,
    extend: boolean,
    width: number,
  ) => void;
  readonly onMove: (screen: string, x: number, y: number) => void;
  readonly onCamera?: (camera: Camera) => void;
  /** A hand edit on the canvas: one undo step with its label. */
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  /** Says what a kept edit did that its label doesn't (typing merged styled words). */
  readonly onNote?: (words: string) => void;
  /** Notes pinned on a frame, and Comment mode's pointing (ui/editor/comments). */
  readonly pins?: (screen: Screen, state: string | undefined) => ReactNode;
  /** Inspect: the board measures and picks, and the hand edits nothing. */
  readonly inspect?: boolean;
  /** Comment mode: the board points at places, so editing marks step aside. */
  readonly commenting?: boolean;
  /** A saved Version shown in the file's place: the board pans, zooms and swipes, and
   * picks, moves and types nothing. */
  readonly still?: boolean;
  /** A phone's board: the chosen screen alone, fitted, and a swipe steps to the next. */
  readonly single?: { readonly onSwipe: (by: -1 | 1) => void };
  /** Hidden behind Try it: its canvas layers rest as stills, holding no live sandboxes. */
  readonly paused?: boolean;
};

type HandDrag =
  | {
      readonly kind: "layer";
      readonly screen: string;
      readonly layer: string;
      readonly x: number;
      readonly y: number;
      moved: boolean;
    }
  | {
      readonly kind: "resize";
      readonly screen: string;
      readonly layer: string;
      readonly handle: Handle;
      readonly box: Box;
      readonly x: number;
      readonly y: number;
      moved: boolean;
    };

const minZoom = 0.1;
const maxZoom = 4;
/** Room around the page when fitted; a phone's one screen takes nearly all of it. */
const fitPad = 72;
const singlePad = 16;
/** A swipe: this far across, and more across than down. */
const swipeLeast = 56;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const Board = forwardRef<BoardHandle, Props>(function Board(props, ref) {
  const { doc, page, mode, assetUrl, screen, selected, states, onScreen, onLayer, onMove } = props;
  const single = props.single;
  // A phone shows one screen: the chosen one, else the page's first.
  const alone = single
    ? (page.screens.find((item) => item.id === screen) ?? page.screens[0])
    : undefined;
  const room = useRef<HTMLDivElement>(null);
  const frames = useRef(new Map<string, HTMLDivElement>());
  const [camera, setCameraState] = useState<Camera>({ x: 80, y: 80, zoom: 0.5 });
  const [easing, setEasing] = useState(false);
  const [hover, setHover] = useState<{ screen: string; layer: string } | undefined>();
  const drag = useRef<
    | {
        kind: "pan" | "frame";
        id?: string;
        x: number;
        y: number;
        ox: number;
        oy: number;
        moved: boolean;
      }
    | undefined
  >(undefined);
  const [dragged, setDragged] = useState<{ id: string; x: number; y: number } | undefined>();
  const hand = useRef<HandDrag | undefined>(undefined);
  const [preview, setPreview] = useState<readonly Op[] | undefined>();
  const [drop, setDrop] = useState<Drop | undefined>();
  const [typing, setTyping] = useState<{ screen: string; layer: string } | undefined>();
  // What the board fitted itself to (the page, or a picked screen), not moved by the person
  // since: a room that resizes (a window snapped to half, widened) fits it again.
  const hold = useRef<FitHold | undefined>(undefined);
  const fittedArea = useRef<string | undefined>(undefined);
  // A drag ends in a click on the same spot; that click must not pick another layer.
  const swallowClick = useRef(false);

  // While the hand drags, the board draws the design as it would be after the drop.
  const shown = useMemo(() => {
    if (!preview) return doc;
    // Drawn only: the drop's edit is checked whole when it is kept.
    const result = applyOps(doc, preview, { validate: false });
    return result.ok ? result.file : doc;
  }, [doc, preview]);
  const scopeOf = (id: string): Scope => ({
    screen: id,
    ...(states[id] && { state: states[id] }),
  });
  const treeOf = (id: string): Node | undefined => {
    const item = page.screens.find((s) => s.id === id);
    return item ? stateTree(item, states[id]) : undefined;
  };

  const chosenIn = (id: string) =>
    id === screen && selected.size === 1 && props.editingWidth === undefined
      ? [...selected][0]
      : undefined;

  const startLayerDrag = (item: Screen, event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || item.id !== screen || selected.size !== 1 || typing) return;
    if (props.inspect || props.still) return;
    if (props.editingWidth !== undefined) return;
    const [layer] = [...selected];
    const hit = (event.target as Element).closest("[data-layer]");
    // A layer inside an instance stays where its component puts it.
    if (!layer || layer === item.root.id || !hit || ownerOf(layer)) return;
    // Only a press on the chosen layer (or inside it) drags it.
    const chosen = (event.target as Element).closest(`[data-layer="${CSS.escape(layer)}"]`);
    if (!chosen) return;
    event.stopPropagation();
    hand.current = {
      kind: "layer",
      screen: item.id,
      layer,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
    // Held by what was pressed, not the frame: a press that isn't a drag then still clicks,
    // and double-clicks, the words under it.
    (event.target as Element).setPointerCapture(event.pointerId);
  };
  const startResize = (
    item: Screen,
    layer: string,
    handle: Handle,
    box: Box,
    event: PointerEvent<HTMLElement>,
  ) => {
    hand.current = {
      kind: "resize",
      screen: item.id,
      layer,
      handle,
      box,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const letGo = () => {
    hand.current = undefined;
    setPreview(undefined);
    setDrop(undefined);
  };
  const handMove = (event: PointerEvent<HTMLElement>) => {
    const h = hand.current;
    if (!h) return false;
    // Let go unheard: what was pressed went before it became a drag.
    if (!event.buttons) {
      letGo();
      return false;
    }
    const dx = (event.clientX - h.x) / camera.zoom;
    const dy = (event.clientY - h.y) / camera.zoom;
    if (!h.moved && Math.hypot(dx * camera.zoom, dy * camera.zoom) < 3) return true;
    // From here the board holds the pointer: what was pressed may go while it is dragged.
    if (!h.moved && h.kind === "layer") event.currentTarget.setPointerCapture(event.pointerId);
    h.moved = true;
    const scope = scopeOf(h.screen);
    if (h.kind === "resize") {
      setPreview(
        resizeOps(h.layer, scope, {
          ...(h.handle !== "s" && { w: h.box.w + dx }),
          ...(h.handle !== "e" && { h: h.box.h + dy }),
        }),
      );
      return true;
    }
    const node = findNode(treeOf(h.screen) ?? ({} as Node), h.layer);
    if (node && isFree(node)) {
      const shown = screenById(doc, h.screen);
      const resolve = makeResolver(effectiveTokens(doc), shown?.mode ?? mode).value;
      setPreview(dragFreeOps(node, scope, dx, dy, resolve));
    } else
      setDrop(
        dropAt(
          frames.current.get(h.screen),
          treeOf(h.screen),
          h.screen,
          h.layer,
          event.clientX,
          event.clientY,
        ),
      );
    return true;
  };
  const handUp = () => {
    const h = hand.current;
    if (!h) return false;
    letGo();
    if (h.moved) {
      swallowClick.current = true;
      const tree = treeOf(h.screen);
      if (h.kind === "resize" && preview) props.onApply(preview, "Resize layer");
      else if (preview) props.onApply(preview, "Move layer");
      else if (drop && tree) {
        const ops = moveOps(tree, scopeOf(h.screen), h.layer, drop.parent, drop.at);
        if (ops) props.onApply(ops, "Move layer");
      }
    }
    return true;
  };

  const setCamera = useCallback(
    (next: Camera, animate = false) => {
      const ease = animate && !reduced();
      setEasing(ease);
      setCameraState(next);
      props.onCamera?.(next);
    },
    [props.onCamera],
  );

  const fitTo = useCallback(
    (
      area: { x: number; y: number; w: number; h: number },
      animate: boolean,
      most = 1,
      pad = fitPad,
    ) => {
      const el = room.current;
      if (!el) return;
      fittedArea.current = `${area.x},${area.y},${area.w},${area.h}`;
      const zoom = Math.max(
        minZoom,
        Math.min(most, (el.clientWidth - pad * 2) / area.w, (el.clientHeight - pad * 2) / area.h),
      );
      setCamera(
        {
          zoom,
          x: (el.clientWidth - area.w * zoom) / 2 - area.x * zoom,
          y: (el.clientHeight - area.h * zoom) / 2 - area.y * zoom,
        },
        animate,
      );
    },
    [setCamera],
  );

  const goTo = useCallback(
    (id: string) => {
      const target = page.screens.find((item) => item.id === id);
      if (!target) return;
      const most = Math.max(camera.zoom, 0.6);
      hold.current = { kind: "screen", id, most };
      fitTo(screenArea(target), true, most);
    },
    [page.screens, fitTo, camera.zoom],
  );

  /** A phone's one screen, fitted whole with its caption, never larger than itself. */
  const fitAlone = useCallback(
    (item: Screen, animate: boolean) => {
      fitTo(screenArea(item), animate, 1, singlePad);
    },
    [fitTo],
  );

  useImperativeHandle(
    ref,
    () => ({
      fit: (animate = true) => {
        if (alone) return fitAlone(alone, animate);
        hold.current = { kind: "page" };
        fitTo(pageArea(page.screens), animate);
      },
      goTo,
      zoomBy: (factor) => {
        const el = room.current;
        if (!el) return;
        hold.current = undefined;
        const zoom = Math.max(minZoom, Math.min(maxZoom, camera.zoom * factor));
        const cx = el.clientWidth / 2;
        const cy = el.clientHeight / 2;
        setCamera(
          {
            zoom,
            x: cx - ((cx - camera.x) * zoom) / camera.zoom,
            y: cy - ((cy - camera.y) * zoom) / camera.zoom,
          },
          true,
        );
      },
      inView: () =>
        screenInView(
          page.screens,
          camera,
          room.current?.clientWidth ?? 0,
          room.current?.clientHeight ?? 0,
        ),
    }),
    [fitTo, fitAlone, goTo, page.screens, camera, setCamera, alone],
  );

  // Fit the page when it opens — or focus the picked screen when opened straight at one.
  const fitted = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (single) return;
    if (fitted.current === page.id) return;
    fitted.current = page.id;
    const picked = screen ? page.screens.find((item) => item.id === screen) : undefined;
    if (picked) {
      hold.current = { kind: "screen", id: picked.id, most: 1 };
      fitTo(screenArea(picked), false, 1);
    } else {
      hold.current = { kind: "page" };
      fitTo(pageArea(page.screens), false);
    }
  }, [page, fitTo, single, screen]);

  // Off a phone, what the board fitted (the page, or the picked screen) is fitted again as
  // its room changes size, so a window snapped to half keeps the picked screen in view.
  const refit = useRef(() => {});
  refit.current = () => {
    const again = refitArea(hold.current, page.screens);
    if (again) fitTo(again.area, false, again.most);
  };
  useLayoutEffect(() => {
    const el = room.current;
    if (single || !el) return;
    const watch = new ResizeObserver(() => refit.current());
    watch.observe(el);
    return () => watch.disconnect();
  }, [single]);

  // An old Version may have nothing where the person left the view.
  const lost = useRef<() => boolean>(() => false);
  lost.current = () => {
    const el = room.current;
    if (!props.still || !el || !page.screens.length) return false;
    return !anyInView(page.screens, camera, el.clientWidth, el.clientHeight);
  };

  // While the person hasn't moved the view, keep it fitted as screens are added, replaced or resized.
  useLayoutEffect(() => {
    if (single) return;
    const nothingSeen = !hold.current && lost.current();
    if (nothingSeen) hold.current = { kind: "page" };
    const held = hold.current;
    if (!held) return;
    if (held.kind === "screen" && !page.screens.some((item) => item.id === held.id))
      hold.current = { kind: "page" };
    const target = refitArea(hold.current, page.screens);
    if (!target) return;
    const key = `${target.area.x},${target.area.y},${target.area.w},${target.area.h}`;
    if (key === fittedArea.current && !nothingSeen) return;
    fitTo(target.area, false, target.most);
  }, [single, page.screens, fitTo]);

  // A phone fits its one screen as it changes, and as the room turns or a bar takes room.
  const aloneSize = alone && `${alone.id}:${alone.x}:${alone.y}:${alone.w}:${alone.h}`;
  const fitNow = useRef(fitAlone);
  fitNow.current = fitAlone;
  const shownAlone = useRef(alone);
  shownAlone.current = alone;
  useLayoutEffect(() => {
    const el = room.current;
    if (!aloneSize || !el) return;
    const refit = () => {
      if (shownAlone.current) fitNow.current(shownAlone.current, false);
    };
    refit();
    const watch = new ResizeObserver(refit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [aloneSize]);

  // The chosen screen given another device or page size is fitted again, so it never runs
  // under the panels; another screen resized elsewhere leaves the view where it is.
  const sized = useRef(page.screens);
  useLayoutEffect(() => {
    const before = sized.current;
    sized.current = page.screens;
    const resized = before === page.screens ? undefined : resizedScreen(before, page.screens);
    if (resized && resized === screen) goTo(resized);
  }, [page.screens, goTo, screen]);

  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      hold.current = undefined;
      setEasing(false);
      setCameraState((current) => {
        let next: Camera;
        if (event.ctrlKey || event.metaKey) {
          const rect = el.getBoundingClientRect();
          const px = event.clientX - rect.left;
          const py = event.clientY - rect.top;
          const zoom = Math.max(
            minZoom,
            Math.min(maxZoom, current.zoom * Math.exp(-event.deltaY * 0.0022)),
          );
          next = {
            zoom,
            x: px - ((px - current.x) * zoom) / current.zoom,
            y: py - ((py - current.y) * zoom) / current.zoom,
          };
        } else next = { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY };
        return next;
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // A phone's swipe across the board steps to the screen before or after; the click a
  // swipe ends in picks nothing.
  const swipe = useRef<{ x: number; y: number; id: number } | undefined>(undefined);
  const swipeDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    // A new press: nothing is left of one let go unheard, or of a click that never came
    // because the drop redrew what was pressed.
    letGo();
    swallowClick.current = false;
    if (!single) return;
    // A gesture that starts on the comment layer is that layer's alone: dragging a region
    // there never steps to the next screen.
    const target = event.target;
    if (props.commenting && target instanceof Element && target.closest(".screens-pins")) {
      swipe.current = undefined;
      return;
    }
    swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const swipeUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipe.current;
    swipe.current = undefined;
    if (!single || !start || start.id !== event.pointerId) return;
    if (hand.current?.moved || typing) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < swipeLeast || Math.abs(dx) < Math.abs(dy) * 2) return;
    swallowClick.current = true;
    single.onSwipe(dx < 0 ? 1 : -1);
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    const caption = (event.target as HTMLElement).closest<HTMLElement>("[data-caption]");
    // A phone's one screen stays where it is: its caption only picks it.
    if (caption && event.button === 0 && !single && !props.still) {
      const id = caption.dataset.caption ?? "";
      const item = page.screens.find((s) => s.id === id);
      if (!item) return;
      drag.current = {
        kind: "frame",
        id,
        x: event.clientX,
        y: event.clientY,
        ox: item.x,
        oy: item.y,
        moved: false,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if ((event.target as HTMLElement).closest(".screens-frame") && event.button === 0) return;
    drag.current = {
      kind: "pan",
      x: event.clientX,
      y: event.clientY,
      ox: camera.x,
      oy: camera.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (handMove(event)) return;
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    // A phone's board stays fitted: a drag there is a swipe.
    if (d.kind === "pan" && single) return;
    if (d.kind === "pan") {
      hold.current = undefined;
      setEasing(false);
      setCameraState((current) => ({ ...current, x: d.ox + dx, y: d.oy + dy }));
    } else if (d.id)
      setDragged({
        id: d.id,
        x: Math.round(d.ox + dx / camera.zoom),
        y: Math.round(d.oy + dy / camera.zoom),
      });
  };
  const up = () => {
    if (handUp()) return;
    const d = drag.current;
    drag.current = undefined;
    if (!d) return;
    if (d.kind === "frame" && d.id) {
      if (d.moved && dragged) {
        hold.current = undefined;
        onMove(d.id, dragged.x, dragged.y);
      } else onScreen(d.id);
      setDragged(undefined);
    } else if (!d.moved && !props.still) onScreen(single ? alone?.id : undefined);
  };

  const pick = (item: Screen, event: React.MouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      event.stopPropagation();
      return;
    }
    if (props.still) return;
    const target = (event.target as HTMLElement).closest<HTMLElement | SVGElement>("[data-layer]");
    const hit = target?.getAttribute("data-layer");
    event.stopPropagation();
    // The screen's own ground picks the screen, as its caption does.
    if (!hit) return onScreen(item.id);
    // Picking walks the drawn tree: a click takes the instance, a double-click goes inside.
    const layer = pickLayer(shownTree(doc, item, states[item.id]), hit, chosenIn(item.id), {
      deepest: event.metaKey || event.ctrlKey,
    });
    // A row a repeat drew is its first row's layer: that is the one to change.
    if (layer) onLayer(item.id, templateOf(layer), event.shiftKey);
    else onScreen(item.id);
  };

  const sharedRef = useRef<{
    readonly file: DesignFile;
    readonly mode: string;
    readonly rev: number;
  }>({
    file: shown,
    mode,
    rev: 0,
  });
  if (
    sharedRef.current.mode !== mode ||
    (sharedRef.current.file !== shown &&
      drawnFrom.some((key) => sharedRef.current.file[key] !== shown[key]))
  ) {
    sharedRef.current = { file: shown, mode, rev: sharedRef.current.rev + 1 };
  }
  const shared = sharedRef.current.rev;
  const arrowPaths = useArrowPaths({
    doc: shown,
    page,
    frames: frames.current,
    zoom: camera.zoom,
    states,
    moved: dragged,
    active: screen,
    mode,
    enabled: !single,
  });
  const inverse = 1 / camera.zoom;
  return (
    <div
      ref={room}
      className="screens-board"
      data-easing={easing || undefined}
      data-single={single ? "" : undefined}
      onPointerDownCapture={swipeDown}
      onPointerUpCapture={swipeUp}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={
        {
          "--screens-zoom": camera.zoom,
          backgroundPosition: `${camera.x}px ${camera.y}px`,
          backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`,
        } as React.CSSProperties
      }
    >
      <div
        className="screens-world"
        style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
        onTransitionEnd={() => setEasing(false)}
      >
        {!single && <Arrows paths={arrowPaths} zoom={camera.zoom} part="lines" />}
        {(shown.pages.find((p) => p.id === page.id) ?? page).screens
          .filter((item) => !alone || item.id === alone.id)
          .map((item) => {
            const at = dragged?.id === item.id ? dragged : item;
            const state = states[item.id];
            const stateName = state ? item.states?.find((s) => s.id === state)?.name : undefined;
            const active = item.id === screen;
            const tree = stateTree(item, state);
            // While another width is edited, the selection shows on that frame instead.
            const here = active && props.editingWidth === undefined;
            return [
              <div
                key={item.id}
                className="screens-frame"
                data-active={here || undefined}
                style={{ left: at.x, top: at.y, width: item.w }}
                ref={(el) => {
                  if (el) frames.current.set(item.id, el);
                  else frames.current.delete(item.id);
                }}
              >
                <div
                  className="screens-caption"
                  data-caption={item.id}
                  style={{ transform: `scale(${inverse})`, width: item.w * camera.zoom }}
                >
                  <span className="screens-caption-name">{item.name}</span>
                  {stateName && <span className="screens-caption-state">{stateName}</span>}
                  {active && (
                    <span className="screens-caption-size">
                      {item.w} × {item.h === "hug" ? "auto" : item.h}
                    </span>
                  )}
                </div>
                {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the layers list is the keyboard route to the same selection */}
                <div
                  className="screens-frame-art"
                  onClick={(event) => pick(item, event)}
                  onPointerDown={(event) => startLayerDrag(item, event)}
                  onDoubleClick={(event) => {
                    if (props.still) return;
                    // One level deeper; on words, type them in place.
                    const hit = (event.target as HTMLElement)
                      .closest("[data-layer]")
                      ?.getAttribute("data-layer");
                    const tree = shownTree(shown, item, state);
                    const deeper = hit
                      ? pickLayer(tree, hit, chosenIn(item.id), { deeper: true })
                      : undefined;
                    if (!deeper) return;
                    const next = templateOf(deeper);
                    onLayer(item.id, next, false);
                    if (findNode(tree, next)?.type === "text" && !props.inspect)
                      setTyping({ screen: item.id, layer: next });
                  }}
                  onPointerMove={(event) => {
                    if (hand.current) return setHover(undefined);
                    const layer =
                      (event.target as HTMLElement)
                        .closest("[data-layer]")
                        ?.getAttribute("data-layer") ?? undefined;
                    if (layer !== hover?.layer || item.id !== hover?.screen)
                      setHover(layer ? { screen: item.id, layer } : undefined);
                  }}
                  onPointerLeave={() => setHover(undefined)}
                >
                  <Art
                    file={shown}
                    screen={item}
                    state={state}
                    mode={mode}
                    assetUrl={assetUrl}
                    still
                    liveMotion={!props.paused && (active || hover?.screen === item.id)}
                    tree={tree}
                  />
                  <SafeGuides screen={item} />
                  {!props.inspect && !props.commenting && !props.still && (
                    <EmptyFrames
                      frame={frames.current.get(item.id) ?? null}
                      tree={tree}
                      shared={shared}
                    />
                  )}
                  {here && selected.size === 1 && !typing && !drop && !props.inspect && (
                    <SelectionHandles
                      frame={frames.current.get(item.id) ?? null}
                      layer={[...selected][0] ?? ""}
                      version={tree}
                      shared={shared}
                      onStart={(handle, box, event) =>
                        startResize(item, [...selected][0] ?? "", handle, box, event)
                      }
                    />
                  )}
                  {drop?.screen === item.id && <DropLine line={drop.line} />}
                  {typing?.screen === item.id && frames.current.get(item.id) && (
                    <TypingHere
                      frame={frames.current.get(item.id) as HTMLElement}
                      layer={typing.layer}
                      version={tree}
                      shared={shared}
                      // The stored words, so typing keeps a {data.name} binding visible.
                      node={
                        findNode(tree, typing.layer) ??
                        findNode(drawnTree(shown, item, state), typing.layer)
                      }
                      onDone={(fields, label, note) => {
                        setTyping(undefined);
                        if (!fields) return;
                        const ops: Op[] = [
                          { op: "set", ...scopeOf(item.id), layers: [typing.layer], fields },
                        ];
                        if (!props.onApply(ops, label) && note) props.onNote?.(note);
                      }}
                    />
                  )}
                  {here &&
                    [...selected].map((layer) => (
                      <Outline
                        key={layer}
                        frame={frames.current.get(item.id) ?? null}
                        layer={layer}
                        version={tree}
                        shared={shared}
                        kind="selected"
                      />
                    ))}
                  {props.inspect && hover?.screen === item.id && (
                    <Measure
                      frame={frames.current.get(item.id) ?? null}
                      hover={hover.layer}
                      picked={here && selected.size === 1 ? [...selected][0] : undefined}
                    />
                  )}
                  {!props.inspect &&
                    !props.still &&
                    hover?.screen === item.id &&
                    !(here && selected.has(hover.layer)) && (
                      <Outline
                        frame={frames.current.get(item.id) ?? null}
                        layer={hover.layer}
                        version={tree}
                        shared={shared}
                        kind="hover"
                      />
                    )}
                  {props.pins?.(item, state)}
                </div>
              </div>,
              !single && (
                <WidthFrames
                  key={`${item.id}/widths`}
                  doc={shown}
                  screen={dragged?.id === item.id ? { ...item, x: at.x, y: at.y } : item}
                  state={state}
                  mode={mode}
                  zoom={camera.zoom}
                  assetUrl={assetUrl}
                  editing={active ? props.editingWidth : undefined}
                  selected={selected}
                  shared={shared}
                  onPick={(layer, extend, width) => {
                    if (!props.still) props.onPickAt(item.id, layer, extend, width);
                  }}
                />
              ),
            ];
          })}
        {!single && <Arrows paths={arrowPaths} zoom={camera.zoom} part="labels" />}
      </div>
    </div>
  );
});
