// A layer's drawn size and place on the board, so switching Hug or Fill to Fixed, or the
// flow to Free, keeps what shows.
import { type DrawnPlace, round } from "./values.js";

function layerOnBoard(screen: string, layer: string): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  const caption = document.querySelector(`[data-caption="${CSS.escape(screen)}"]`);
  const frame = caption?.closest(".screens-frame");
  return frame?.querySelector<HTMLElement>(`[data-layer="${CSS.escape(layer)}"]`) ?? undefined;
}

/** Where the layer is drawn inside its parent's padding edge, as `top` and `left` place it
 * (the margin box), in design pixels: layout offsets, so the board's zoom and a rotation
 * don't count. Undefined when it isn't drawn on the board. */
export function drawnPlace(screen: string, layer: string): DrawnPlace | undefined {
  const target = layerOnBoard(screen, layer);
  // Pins place a layer from its parent layer's padding edge: only then are offsets pins.
  if (!target?.offsetParent?.hasAttribute("data-layer")) return undefined;
  const style = getComputedStyle(target);
  return {
    top: round(target.offsetTop - (Number.parseFloat(style.marginTop) || 0), 0),
    left: round(target.offsetLeft - (Number.parseFloat(style.marginLeft) || 0), 0),
    w: target.offsetWidth,
    h: target.offsetHeight,
  };
}

export function drawnSize(screen: string, layer: string): { w: number; h: number } | undefined {
  if (typeof document === "undefined") return undefined;
  const caption = document.querySelector(`[data-caption="${CSS.escape(screen)}"]`);
  const frame = caption?.closest(".screens-frame");
  const art = frame?.querySelector<HTMLElement>(".screens-art");
  const target = frame?.querySelector(`[data-layer="${CSS.escape(layer)}"]`);
  if (!art || !target) return undefined;
  const scale = art.getBoundingClientRect().width / (art.offsetWidth || 1) || 1;
  const box = target.getBoundingClientRect();
  return { w: round(box.width / scale, 0), h: round(box.height / scale, 0) };
}
