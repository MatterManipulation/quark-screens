// What `look` says in words: measured on the drawn screen, so it matches what a person sees.
import {
  contrast,
  neededContrast,
  over,
  parseColour,
  type Rgb,
  type Rgba,
} from "../../src/model/colour.js";
import { shownBelow } from "../../src/model/contrast.js";
import { shownTree, templateOf } from "../../src/model/data.js";
import { screenById } from "../../src/model/edit.js";
import { linksAt } from "../../src/model/routes.js";
import type { DesignFile, Node } from "../../src/model/types.js";
import { boundsOf, zoomOf } from "./unzoom.js";

const maxProblems = 12;
/** Widest surface the 44×44 phone touch rule applies to. */
const phoneWidth = 520;

const rgba = (value: string) => parseColour(value);

/** Split comma-separated CSS background-image layers while keeping rgb()/rgba() intact. */
function splitBgLayers(bg: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < bg.length; i++) {
    const ch = bg[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(bg.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = bg.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/** Parse a solid-colour layer emitted by `paintCss`: `linear-gradient(c, c)`. */
function solidGradientLayer(layer: string): Rgba | undefined {
  const match = /^linear-gradient\((.*)\)$/i.exec(layer);
  if (!match) return undefined;
  const stops = splitBgLayers(match[1] ?? "");
  if (stops.length !== 2) return undefined;
  const a = rgba(stops[0] ?? "");
  const b = rgba(stops[1] ?? "");
  if (!a || !b) return undefined;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] ? a : undefined;
}

function ground(element: Element): Rgb | "unknown" {
  let layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const own: Rgba[] = [];
    if (style.backgroundImage !== "none") {
      for (const part of splitBgLayers(style.backgroundImage)) {
        const solid = solidGradientLayer(part);
        if (!solid) return "unknown";
        if (solid[3] > 0) own.push(solid);
      }
    }
    const color = rgba(style.backgroundColor);
    if (color && color[3] > 0) own.push(color);
    let opaque = false;
    for (const item of own) {
      layers = [...layers, item];
      if (item[3] >= 1) {
        opaque = true;
        break;
      }
    }
    if (opaque) break;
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
  return `${id}: contrast ${shownBelow(worst.ratio, worst.needs)}:1${on} (needs ${worst.needs}:1)`;
}

export function measure(
  surface: HTMLElement,
  file: DesignFile,
  screenId: string,
  state?: string,
  /** The layer looked at: its own problems come first. */
  layer?: string,
): string[] {
  const own: string[] = [];
  const rest: string[] = [];
  let add = (text: string) => void rest.push(text);
  const within = layer === undefined ? undefined : `[data-layer="${CSS.escape(layer)}"]`;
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
    const to = within && element.closest(within) ? own : rest;
    add = (text) => void to.push(text);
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
  const problems = [...own, ...rest];
  const left = problems.length - maxProblems;
  if (left <= 0) return problems;
  return [
    ...problems.slice(0, maxProblems),
    `${left} more problems: look with a layer, whose own come first`,
  ];
}
