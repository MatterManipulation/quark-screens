// Matter zooms its whole page: the person's window zoom times their density's (Compact draws
// at 90%), and a HiDPI screen's scale too. A quark's windows are drawn inside that page, so a
// design laid out there lands on other sub-pixels than at 1×. A picture freezes the drawn
// layout and lays it out again at 1× inside an SVG, where a text box frozen a hair narrower
// than its words wraps the last word. So pictures are drawn at 1× in the first place: their
// holder takes the zoom that cancels the page's, and what is read off them is read in 1× px.

const single = Math.fround;

/** The float32 `steps` away from `value` (a positive float32). */
function nextFloat(value: number, steps: number): number {
  const bits = new Uint32Array(new Float32Array([value]).buffer);
  bits[0] = (bits[0] ?? 0) + steps;
  return new Float32Array(bits.buffer)[0] ?? value;
}

/**
 * The CSS zoom that brings a page drawn at `ratio` (its devicePixelRatio) back to exactly 1×.
 * Blink keeps zoom in single precision and multiplies it down the tree, so this is the float
 * next to 1/ratio whose product with the page's is exactly 1; 1 when the page is at 1×.
 */
export function cancelZoom(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  const page = single(ratio);
  if (page === 1) return 1;
  const near = single(1 / page);
  for (const steps of [0, -1, 1, -2, 2, -3, 3]) {
    const candidate = nextFloat(near, steps);
    if (single(page * candidate) === 1) return candidate;
  }
  return near;
}

/** The zoom CSS gives `element` through its ancestors, page zoom aside (1 outside a browser). */
export function zoomOf(element: Element): number {
  const zoom = (element as Element & { readonly currentCSSZoom?: number }).currentCSSZoom;
  return typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

export type Bounds = {
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
};

/** Layout places boxes on a 1/64 px grid. */
const grid = 64;

/**
 * A box read off a drawn screen, in 1× px: divided by the zoom it was drawn at and put back on
 * layout's grid, so the division's float residue never shows. At 1× it is the box as read.
 */
export function unzoomed(rect: Bounds, zoom: number): Bounds {
  if (zoom === 1) return rect;
  const at = (value: number) => Math.round((value / zoom) * grid) / grid;
  const left = at(rect.left);
  const top = at(rect.top);
  const width = at(rect.width);
  const height = at(rect.height);
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
}

/** `element`'s box in 1× px, for an element drawn at `zoom` (its own, unless given). */
export function boundsOf(element: Element, zoom = zoomOf(element)): Bounds {
  return unzoomed(element.getBoundingClientRect(), zoom);
}
