// Our layers' boxes read off the drawn screen (what each is, whether it is see-through or
// clipped), and drawn over the reference so an agent sees which layer is off. Only
// `layerBoxes` reads the DOM.
import { boxWords } from "../../src/look-pages.js";
import { pictureBoxes } from "../../src/model/paint.js";
import type { Layer, LayerKind } from "./facts.js";
import { boundsOf, unzoomed, zoomOf } from "./unzoom.js";

export type LayerBox = Layer & {
  /** A text layer's first baseline, from the screen's top. */
  readonly baseline?: number;
};

/** The first line's baseline of the words a layer itself holds (not a child layer's). */
function baselineOf(element: Element, top: number, zoom: number): number | undefined {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    if (node.parentElement?.closest("[data-layer]") !== element) return undefined;
    const range = document.createRange();
    range.selectNodeContents(node);
    const first = range.getClientRects()[0];
    const line = first && unzoomed(first, zoom);
    const context = document.createElement("canvas").getContext("2d");
    if (!line || !context) return undefined;
    const style = getComputedStyle(element);
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = context.measureText("Hg");
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    if (!(ascent + descent > 0)) return undefined;
    // The range's box is the face's ascent plus descent: the baseline sits at the ascent's share.
    return line.top - top + (line.height * ascent) / (ascent + descent);
  }
  return undefined;
}

/** What a leaf draws: its own words, an icon, a picture, or a shape (a fill, a line, a field). */
function kindOf(element: Element, baseline: number | undefined): LayerKind {
  if (element.classList.contains("screens-chart")) return "shape";
  if (element.tagName === "IMG" || element.classList.contains("screens-image-wrap"))
    return "picture";
  if (baseline !== undefined) return "text";
  if (element.tagName.toLowerCase() === "svg" || element.querySelector("svg")) return "icon";
  return "shape";
}

const transparent = (colour: string) =>
  colour === "transparent" || /rgba\([^)]*,\s*0\)$/.test(colour.replace(/\s+/g, " "));

/** Whether it paints nothing of its own: no fill, border, shadow, outline, words or picture. */
function isClear(element: Element, kind: LayerKind | undefined): boolean {
  if (kind === "text" || kind === "icon" || kind === "picture") return false;
  const style = getComputedStyle(element);
  const border = ["Top", "Right", "Bottom", "Left"].some(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
      !transparent(style.getPropertyValue(`border-${side.toLowerCase()}-color`)),
  );
  return (
    transparent(style.backgroundColor) &&
    style.backgroundImage === "none" &&
    style.boxShadow === "none" &&
    !border &&
    ![...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim(),
    )
  );
}

/** Whether it, or anything holding it inside the surface, is drawn see-through. */
function isFaint(element: Element, surface: Element): boolean {
  for (let at: Element | null = element; at && at !== surface; at = at.parentElement)
    if (Number.parseFloat(getComputedStyle(at).opacity) < 0.99) return true;
  return false;
}

/** Whether a parent that clips, or the surface's edge, cuts any of it. */
function isClipped(element: Element, surface: HTMLElement, zoom: number): boolean {
  const own = boundsOf(element, zoom);
  const inside = (outer: ReturnType<typeof boundsOf>) =>
    own.left >= outer.left - 0.5 &&
    own.top >= outer.top - 0.5 &&
    own.right <= outer.right + 0.5 &&
    own.bottom <= outer.bottom + 0.5;
  if (!inside(boundsOf(surface, zoom))) return true;
  for (let at = element.parentElement; at && at !== surface; at = at.parentElement)
    if (getComputedStyle(at).overflow !== "visible" && !inside(boundsOf(at, zoom))) return true;
  return false;
}

/** Every drawn layer's box (the root and what a screen beneath draws aside), in screen px. */
export function layerBoxes(surface: HTMLElement): LayerBox[] {
  const zoom = zoomOf(surface);
  const bounds = boundsOf(surface, zoom);
  const root = surface.querySelector(":scope > [data-layer]");
  return [...surface.querySelectorAll<HTMLElement | SVGElement>("[data-layer]")].flatMap(
    (element): LayerBox[] => {
      if (element === root) return [];
      const rect = boundsOf(element, zoom);
      if (rect.width < 1 || rect.height < 1) return [];
      const frame = element.querySelector("[data-layer]") !== null;
      const baseline = frame ? undefined : baselineOf(element, bounds.top, zoom);
      const kind = frame ? undefined : kindOf(element, baseline);
      return [
        {
          id: element.getAttribute("data-layer") ?? "",
          x: Math.round(rect.left - bounds.left),
          y: Math.round(rect.top - bounds.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          ...(frame && { frame: true as const }),
          ...(kind && { kind }),
          ...(isClear(element, kind) && { clear: true as const }),
          ...(!frame && isFaint(element, surface) && { faint: true as const }),
          ...(!frame && isClipped(element, surface, zoom) && { clipped: true as const }),
          ...(baseline !== undefined && { baseline: Math.round(baseline * 2) / 2 }),
        },
      ];
    },
  );
}

/** The boxes a look lists, as words: every layer's, or the cropped layer's and what it holds. */
export function listedBoxes(boxes: readonly LayerBox[], layer?: Element | null): string[] {
  const held =
    layer &&
    new Set(
      [layer, ...layer.querySelectorAll("[data-layer]")].map((at) => at.getAttribute("data-layer")),
    );
  return boxes.filter((box) => !held || held.has(box.id)).map(boxWords);
}

type Placed = { x: number; y: number; w: number; h: number };
const hits = (a: Placed, b: Placed) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Draws the boxes over a panel at (left, top) in the sheet's 1× units; `k` is the sheet's
 * scale, so lines stay one device pixel and labels a readable size. Named layers first. */
export function drawBoxes(
  context: CanvasRenderingContext2D,
  boxes: readonly LayerBox[],
  named: ReadonlySet<string>,
  panel: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  k: number,
) {
  context.save();
  context.beginPath();
  context.rect(panel.left, panel.top, panel.width, panel.height);
  context.clip();
  for (const box of boxes) {
    const hot = named.has(box.id);
    context.globalAlpha = hot ? 1 : box.frame ? 0.45 : 0.8;
    context.strokeStyle = hot
      ? pictureBoxes.named
      : box.frame
        ? pictureBoxes.frame
        : pictureBoxes.leaf;
    context.lineWidth = (hot ? 2 : 1) / k;
    context.strokeRect(
      panel.left + box.x + 0.5 / k,
      panel.top + box.y + 0.5 / k,
      box.w - 1 / k,
      box.h - 1 / k,
    );
    if (box.baseline !== undefined) {
      context.strokeStyle = pictureBoxes.baseline;
      context.lineWidth = 1 / k;
      context.beginPath();
      context.moveTo(panel.left + box.x, panel.top + box.baseline);
      context.lineTo(panel.left + box.x + box.w, panel.top + box.baseline);
      context.stroke();
    }
  }
  context.globalAlpha = 1;
  const size = 12 / k;
  context.font = `600 ${size}px "Instrument Sans", sans-serif`;
  context.textBaseline = "top";
  const placed: Placed[] = [];
  const order = [
    ...boxes.filter((box) => named.has(box.id)),
    ...boxes.filter((box) => !named.has(box.id) && !box.frame),
  ];
  for (const box of order) {
    const w = context.measureText(box.id).width + 6 / k;
    const h = size + 4 / k;
    const above = box.y - h >= 0;
    const spot = {
      x: panel.left + Math.max(0, Math.min(box.x, panel.width - w)),
      y: panel.top + (above ? box.y - h : box.y),
      w,
      h,
    };
    if (placed.some((other) => hits(other, spot))) continue;
    placed.push(spot);
    context.fillStyle = named.has(box.id) ? pictureBoxes.named : pictureBoxes.leaf;
    context.fillRect(spot.x, spot.y, spot.w, spot.h);
    context.fillStyle = pictureBoxes.label;
    context.fillText(box.id, spot.x + 3 / k, spot.y + 2 / k);
  }
  context.restore();
}
