// Notes over a drawn screen: a numbered dot per note, and, in Comment mode, a click on a
// layer or a drag over a region to point a new note. Drawn over any `.screens-art` (the
// board's frames, Try it, the card, a review), whatever scales it.
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { boxFrom, isOpen, isRegion, type Note, type NoteBox } from "../../../src/model/comments.js";
import { templateOf } from "../../../src/model/data.js";
import { pinSpot, pressedLayer } from "./pin-place.js";

/** Where a new note points, before its words. */
export type Draft = { readonly layer?: string; readonly box: NoteBox; readonly name?: string };

type Props = {
  /** The notes pinned here (this screen, this state). */
  readonly notes: readonly Note[];
  readonly commenting: boolean;
  /** The note being read or written. */
  readonly active?: number;
  readonly draft?: Draft;
  readonly onOpen: (note: number) => void;
  readonly onDraft: (draft: Draft) => void;
  /** The screen's size in its own pixels. */
  readonly size: { readonly w: number; readonly h: number };
  /** Layers a press leads on from (on the board, where nothing is drawn pressable). */
  readonly linked?: ReadonlySet<string>;
};

const noLinks: ReadonlySet<string> = new Set();

/** From the art's pixels to this layer's, kept current as either moves or scales. */
type Geometry = { readonly x: number; readonly y: number; readonly k: number };

const artOf = (layer: HTMLElement | null) =>
  layer?.parentElement?.querySelector<HTMLElement>(".screens-art") ?? null;

function measure(layer: HTMLElement): Geometry | undefined {
  const art = artOf(layer);
  if (!art) return undefined;
  const a = art.getBoundingClientRect();
  const o = layer.getBoundingClientRect();
  const own = o.width / (layer.offsetWidth || 1) || 1;
  const drawn = a.width / (art.offsetWidth || 1) || 1;
  return { x: (a.x - o.x) / own, y: (a.y - o.y) / own, k: drawn / own };
}

/** A layer's box in the screen's pixels, if it is drawn now. */
function layerBox(art: HTMLElement, id: string): NoteBox | undefined {
  const el = art.querySelector(`[data-layer="${CSS.escape(id)}"]`);
  if (!el) return undefined;
  const a = art.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const k = a.width / (art.offsetWidth || 1) || 1;
  return { x: (r.x - a.x) / k, y: (r.y - a.y) / k, w: r.width / k, h: r.height / k };
}

/** What is drawn under a point. A still is inert, which hides it from the question too, so it
 * is lifted for as long as the question takes. */
function drawnUnder(art: HTMLElement, x: number, y: number): Element[] {
  const inert = art.hasAttribute("inert");
  art.removeAttribute("inert");
  const found = document.elementsFromPoint(x, y);
  art.toggleAttribute("inert", inert);
  return found;
}

function nameOf(el: Element): string | undefined {
  const text = el.textContent?.trim().replace(/\s+/g, " ");
  return text ? [...text].slice(0, 40).join("") : undefined;
}

export function PinLayer({
  notes,
  commenting,
  active,
  draft,
  onOpen,
  onDraft,
  size,
  linked = noLinks,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry>();
  // Where each layer note's layer is drawn now: the dot follows its layer.
  const [moved, setMoved] = useState<ReadonlyMap<number, NoteBox>>(new Map());
  const press = useRef<{ x: number; y: number; id: number } | undefined>(undefined);
  const [dragged, setDragged] = useState<NoteBox>();

  useLayoutEffect(() => {
    const el = ref.current;
    const art = artOf(el);
    if (!el || !art) return;
    const update = () => {
      const next = measure(el);
      setGeo((last) =>
        next && last && last.x === next.x && last.y === next.y && last.k === next.k ? last : next,
      );
      const boxes = new Map<number, NoteBox>();
      for (const note of notes) {
        const box = note.layer ? layerBox(art, note.layer) : undefined;
        if (box) boxes.set(note.n, box);
      }
      setMoved((last) => (sameBoxes(last, boxes) ? last : boxes));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(art);
    observer.observe(el);
    return () => observer.disconnect();
  });

  /** A pointer's spot in the screen's pixels. */
  const spot = (event: PointerEvent) => {
    const art = artOf(ref.current);
    if (!art) return { x: 0, y: 0 };
    const a = art.getBoundingClientRect();
    const k = a.width / (art.offsetWidth || 1) || 1;
    return { x: (event.clientX - a.x) / k, y: (event.clientY - a.y) / k };
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (!commenting || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    press.current = { ...spot(event), id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    event.stopPropagation();
    const box = boxFrom(start, spot(event), size);
    setDragged(isRegion(box) ? box : undefined);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (!start || start.id !== event.pointerId) return;
    event.stopPropagation();
    press.current = undefined;
    setDragged(undefined);
    const end = spot(event);
    const box = boxFrom(start, end, size);
    if (isRegion(box)) return onDraft({ box });
    onDraft(pointed(event.clientX, event.clientY, end));
  };

  /** What a click points at: the deepest layer under it, or the spot on the screen's ground. */
  const pointed = (clientX: number, clientY: number, at: { x: number; y: number }): Draft => {
    const art = artOf(ref.current);
    // The screen's own root: a screen drawn beneath comes before it.
    const root = art?.querySelector(":scope > [data-layer]");
    const deepest = art
      ? drawnUnder(art, clientX, clientY).find(
          (el) => art.contains(el) && el.hasAttribute("data-layer") && el !== root,
        )
      : undefined;
    // A tap on a button's words means the button: the part a person presses.
    const hit = art && deepest ? pressedLayer(deepest, art, linked) : deepest;
    const id = hit?.getAttribute("data-layer");
    const box = art && id ? layerBox(art, id) : undefined;
    if (!hit || !id || !box) return { box: boxFrom(at, at, size) };
    return { layer: templateOf(id), box: rounded(box), name: nameOf(hit) };
  };

  const local = (box: NoteBox) =>
    geo && {
      left: geo.x + box.x * geo.k,
      top: geo.y + box.y * geo.k,
      width: box.w * geo.k,
      height: box.h * geo.k,
    };
  const shownDraft = dragged ?? draft?.box;
  const draftAt = shownDraft && local(shownDraft);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: pointing at a spot is a pointer act; each note's dot is a button, and the Comments panel lists every note
    <div
      ref={ref}
      className="screens-pins"
      data-commenting={commenting || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        press.current = undefined;
        setDragged(undefined);
      }}
      onClick={(event) => commenting && event.stopPropagation()}
      // A drag to point at a region never selects the design's words.
      onMouseDown={(event) => commenting && event.preventDefault()}
    >
      {draftAt && (
        <div
          className="screens-pin-target"
          data-region={!draft?.layer || dragged ? "" : undefined}
          style={draftAt}
        />
      )}
      {geo &&
        notes.map((note) => {
          const box = moved.get(note.n) ?? note.box;
          const spot = pinSpot(box, size.w);
          const at = local({ x: spot.x, y: spot.y, w: 0, h: 0 });
          if (!at) return null;
          return (
            <button
              key={note.n}
              type="button"
              className="screens-pin"
              data-open={isOpen(note) || undefined}
              data-active={active === note.n || undefined}
              data-lean={spot.lean}
              style={{ left: at.left, top: at.top }}
              aria-label={`Note ${note.n}: ${note.words}`}
              title={note.words}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onOpen(note.n);
              }}
            >
              {note.n}
            </button>
          );
        })}
    </div>
  );
}

function rounded(box: NoteBox): NoteBox {
  return {
    x: Math.max(0, Math.round(box.x)),
    y: Math.max(0, Math.round(box.y)),
    w: Math.round(box.w),
    h: Math.round(box.h),
  };
}

function sameBoxes(a: ReadonlyMap<number, NoteBox>, b: ReadonlyMap<number, NoteBox>) {
  if (a.size !== b.size) return false;
  for (const [n, box] of b) {
    const old = a.get(n);
    if (!old || old.x !== box.x || old.y !== box.y || old.w !== box.w || old.h !== box.h)
      return false;
  }
  return true;
}
