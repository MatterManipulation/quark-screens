// What `look` says in words: measured on the drawn screen, so it matches what a person sees.
import {
  contrast,
  neededContrast,
  over,
  parseColour,
  type Rgb,
  type Rgba,
} from "../../src/model/colour.js";
import { shownTree, templateOf } from "../../src/model/data.js";
import { screenById } from "../../src/model/edit.js";
import { linksAt } from "../../src/model/routes.js";
import type { DesignFile, Node } from "../../src/model/types.js";
import { boundsOf, zoomOf } from "./unzoom.js";

const maxProblems = 12;
/** Widest surface the 44×44 phone touch rule applies to. */
const phoneWidth = 520;

const rgba = (value: string) => parseColour(value);

function ground(element: Element): Rgb | "unknown" {
  let layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== "none") return "unknown";
    const color = rgba(style.backgroundColor);
    if (color && color[3] > 0) {
      layers = [...layers, color];
      if (color[3] >= 1) break;
    }
    if (node.classList.contains("screens-art")) break;
  }
  let base: Rgb = [255, 255, 255];
  for (const layer of layers.reverse()) base = over(layer, base);
  return base;
}

/** The layers drawn as words: a paragraph of styled runs holds spans, yet is one text layer. */
function textLayers(file: DesignFile, screenId: string, state?: string): Set<string> {
  const screen = screenById(file, screenId);
  const ids = new Set<string>();
  if (!screen) return ids;
  const visit = (node: Node) => {
    if (node.type === "text") ids.add(node.id);
    for (const child of node.children ?? []) visit(child);
  };
  visit(shownTree(file, screen, state));
  return ids;
}

type Ink = { readonly ratio: number; readonly needs: number; readonly words?: string };

/** How the words in `element` read against what lies under them; unknown on a picture. */
function inkOf(element: Element, words?: string): Ink | undefined {
  const style = getComputedStyle(element);
  const color = rgba(style.color);
  const back = ground(element);
  if (!color || back === "unknown" || color[3] <= 0.5) return undefined;
  const size = Number.parseFloat(style.fontSize) || 16;
  return {
    ratio: contrast(over(color, back), back),
    needs: neededContrast(size, Number(style.fontWeight)),
    ...(words !== undefined && { words }),
  };
}

const quoted = (text: string) => {
  const chars = [...text.trim()];
  return `“${chars.length > 18 ? `${chars.slice(0, 17).join("")}…` : chars.join("")}”`;
};

/** The words reading worst: the layer's own, or each run's colour on its own ground (a chip). */
function contrastProblem(id: string, element: HTMLElement): string | undefined {
  const runs = [...element.children].filter((child) => child.textContent?.trim());
  const inks = (
    element.childElementCount === 0
      ? [inkOf(element)]
      : runs.map((run) => inkOf(run, run.textContent ?? ""))
  ).filter((ink): ink is Ink => ink !== undefined && ink.ratio < ink.needs);
  const worst = inks.sort((a, b) => a.ratio / a.needs - b.ratio / b.needs)[0];
  if (!worst) return undefined;
  const on = worst.words === undefined ? "" : ` on ${quoted(worst.words)}`;
  return `${id}: contrast ${worst.ratio.toFixed(1)}:1${on} (needs ${worst.needs}:1)`;
}

export function measure(
  surface: HTMLElement,
  file: DesignFile,
  screenId: string,
  state?: string,
): string[] {
  const problems: string[] = [];
  const add = (text: string) => {
    if (problems.length < maxProblems) problems.push(text);
  };
  const screen = screenById(file, screenId);
  const zoom = zoomOf(surface);
  const bounds = boundsOf(surface, zoom);
  // The width it is drawn at, not the stored one: a phone design looked at wide isn't a phone.
  const phone = (bounds.width || screen?.w || 1000) <= phoneWidth;
  const pressable = new Set(
    linksAt(file, { screen: screenId, ...(state && { state }) })
      .filter((link) => (link.on ?? "press") === "press")
      .map((link) => link.from.layer),
  );
  const texts = textLayers(file, screenId, state);
  for (const element of surface.querySelectorAll<HTMLElement | SVGElement>("[data-layer]")) {
    const id = element.getAttribute("data-layer") ?? "";
    const style = getComputedStyle(element);
    const rect = boundsOf(element, zoom);
    const free = style.position === "absolute" || style.position === "fixed";
    const words = element.childElementCount === 0 || texts.has(id) || texts.has(templateOf(id));
    if (element instanceof HTMLElement && words && element.textContent) {
      // Measured on the text layer itself, so styled runs inside it count as its words.
      // A tight leading lets a face's ascent and descent pass its line box, which
      // scrollHeight counts; a real cut hides at least half a line.
      const size = Number.parseFloat(style.fontSize) || 16;
      const line = Number.parseFloat(style.lineHeight) || size * 1.2;
      if (
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + Math.max(2, line / 2)
      )
        add(`${id}: text is cut off`);
      const ink = contrastProblem(id, element);
      if (ink) add(ink);
    }
    if (!free && rect.width > 0) {
      if (rect.right > bounds.right + 1 || rect.left < bounds.left - 1)
        add(`${id} runs past the screen's edge`);
      const parent = element.parentElement?.closest<HTMLElement>("[data-layer]");
      if (parent && parent !== element) {
        const p = boundsOf(parent, zoom);
        const ps = getComputedStyle(parent);
        const clipped = ps.overflow !== "visible" || ps.overflowX !== "visible";
        // A negative margin reaches past the parent on purpose (a quiet button lining its
        // words up with the column); only what goes beyond it spills.
        const reach = (side: string) =>
          Math.max(0, -Number.parseFloat(style.getPropertyValue(`margin-${side}`)) || 0);
        const spill = Math.max(
          rect.right - p.right - reach("right"),
          p.left - rect.left - reach("left"),
          rect.bottom - p.bottom - reach("bottom"),
        );
        if (!clipped && spill > 1.5 && rect.right <= bounds.right + 1)
          add(`${id} spills out of ${parent.getAttribute("data-layer")} by ${Math.round(spill)}px`);
      }
    }
    if (phone && pressable.has(templateOf(id)) && (rect.width < 43.5 || rect.height < 43.5))
      add(
        `${id}: ${Math.round(rect.width)}×${Math.round(rect.height)} touch target (44×44 needed)`,
      );
  }
  return problems;
}
