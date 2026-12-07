// A drawn screen as a picture: its computed styles frozen into a standalone copy, drawn
// through an SVG image. The same input gives the same pixels, however many pictures came
// before it (see svgOf).
import type { DesignFile } from "../../src/model/types.js";
import { embeddedFontCss } from "./fonts.js";

export function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No data"));
    reader.onerror = () => reject(new Error("Couldn't read"));
    reader.readAsDataURL(blob);
  });
}

const skip = new Set(["transition", "animation", "animation-name", "transition-property"]);

/** Every picture in the surfaces decoded, so none is measured or copied half loaded. */
export async function settlePictures(surfaces: readonly HTMLElement[]): Promise<void> {
  await Promise.all(
    surfaces.flatMap((surface) =>
      [...surface.querySelectorAll("img")].map((img) =>
        typeof img.decode === "function" ? img.decode().catch(() => undefined) : undefined,
      ),
    ),
  );
}

/** Freeze computed styles and embed pictures and fonts so the rasterizer needs nothing outside. */
export async function freeze(
  surface: HTMLElement,
  custom?: {
    readonly file: DesignFile;
    readonly assetUrl: (id: string) => string | undefined;
  },
): Promise<{ markup: string; fonts: string[] }> {
  const copy = surface.cloneNode(true) as HTMLElement;
  const original = [surface, ...surface.querySelectorAll<Element>("*")];
  const duplicate = [copy, ...copy.querySelectorAll<Element>("*")];
  const families = new Set<string>();
  const images: Promise<void>[] = [];
  for (const [index, node] of original.entries()) {
    const clone = duplicate[index] as HTMLElement | SVGElement | undefined;
    if (!clone) continue;
    const computed = getComputedStyle(node);
    for (const name of computed) {
      if (name.startsWith("--") || skip.has(name)) continue;
      clone.style.setProperty(name, computed.getPropertyValue(name));
    }
    for (const family of computed.fontFamily.split(","))
      families.add(family.trim().replace(/^["']|["']$/g, ""));
    if (node instanceof HTMLImageElement && clone instanceof HTMLImageElement && node.currentSrc) {
      images.push(
        fetch(node.currentSrc)
          .then((response) => response.blob())
          .then(dataUrl)
          .then((url) => {
            clone.src = url;
          })
          .catch(() => undefined),
      );
    }
    if (node instanceof HTMLInputElement && clone instanceof HTMLInputElement)
      clone.setAttribute("value", node.value);
  }
  keepScroll(original, duplicate);
  const [fonts] = await Promise.all([
    embeddedFontCss(families, custom?.file, custom?.assetUrl),
    Promise.all(images),
  ]);
  const style = document.createElement("style");
  style.textContent = fonts.css;
  copy.prepend(style);
  copy.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  return { markup: new XMLSerializer().serializeToString(copy), fonts: fonts.used };
}

/** A copy loses where its boxes were scrolled to (a field kept above the keyboard): move their content instead. */
function keepScroll(original: readonly Element[], duplicate: readonly Element[]) {
  for (const [index, node] of original.entries()) {
    if (!node.scrollTop && !node.scrollLeft) continue;
    for (const child of duplicate[index]?.children ?? []) {
      if (!(child instanceof HTMLElement || child instanceof SVGElement)) continue;
      const own = child.style.transform;
      const shift = `translate(${-node.scrollLeft}px, ${-node.scrollTop}px)`;
      child.style.transform = own && own !== "none" ? `${shift} ${own}` : shift;
    }
  }
}

export type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/**
 * The SVG that draws a frozen surface (`width` × `height`, cropped to `crop`) at `scale`.
 * The scale and the crop are a transform on the content, not the SVG's viewBox: Chromium
 * draws a viewBox-scaled foreignObject a fraction of a pixel short on every picture after
 * the first in a burst (the last row half blank, an edge at a fractional y lighter), so the
 * same screen read differently look after look.
 */
export function svgOf(
  markup: string,
  width: number,
  height: number,
  scale: number,
  crop?: Box,
): string {
  const box = crop ?? { x: 0, y: 0, width, height };
  const w = Math.ceil(box.width * scale);
  const h = Math.ceil(box.height * scale);
  const place = `width:${width}px;height:${height}px;transform-origin:0 0;transform:translate(${-box.x * scale}px,${-box.y * scale}px) scale(${scale})`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<foreignObject x="0" y="0" width="${w}" height="${h}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="${place}">${markup}</div>` +
    "</foreignObject></svg>"
  );
}

export async function rasterize(
  markup: string,
  width: number,
  height: number,
  scale: number,
  crop?: Box,
): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOf(markup, width, height, scale, crop))}`;
  await image.decode();
  return image;
}
