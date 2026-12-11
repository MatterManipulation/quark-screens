// Compare a drawing with its reference picture. Both are measured at 1 design px per pixel at
// the screen's own size (the reference scaled once, by its declared factor); the verdict
// follows from per-layer facts (judge.ts). The picture is ours | reference | difference, with
// boxes on what differs, resized for display only after measuring.
import pixelmatch from "pixelmatch";
import { assetPath } from "../../src/model/files.js";
import { pictureBlank, pictureSheet } from "../../src/model/paint.js";
import type { DesignFile } from "../../src/model/types.js";
import type { CaseDiff, Declared as PinnedNotes } from "../../src/pictures.js";
import { drawBoxes, type LayerBox } from "./boxes.js";
import { contentMismatch, contentPixels } from "./content.js";

import { jpegStorage } from "./jpeg.js";
import { judge } from "./judge.js";
import type { Picture, Rect } from "./pixels.js";
import { factorOf, toDesignPx } from "./resample.js";
import { factWords, frameWords, isOff, leftoverWords, viewed } from "./verdict.js";

export type FileUrl = (path: string) => string;
let fileUrl: FileUrl = (path) => `file://${path}`;
export function setFileUrl(next: FileUrl) {
  fileUrl = next;
}

/** pixelmatch's settings for the difference picture (it judges nothing). */
const matching = { threshold: 0.12, includeAA: false, alpha: 0.25 } as const;

/** The sheet's scale: about 1600 px wide, so labels read at a glance. */
const sheetScale = (wide: number) => Math.min(2, Math.max(1, 1600 / wide));

const pictureOf = (source: CanvasImageSource, width: number, height: number): Picture => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.fillStyle = pictureBlank;
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  return { data: image.data, width, height };
};

const canvasOf = (picture: Picture) => {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas
    .getContext("2d")
    ?.putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.width), 0, 0);
  return canvas;
};

async function readReference(assetsDir: string, asset: string, file: DesignFile) {
  const meta = file.assets?.[asset];
  if (!meta) return;
  // Fetched as data, so the canvas stays readable (a cross-origin <img> would taint it).
  const response = await fetch(fileUrl(assetPath(assetsDir, asset, meta.type)));
  if (!response.ok) throw new Error(`the reference picture ${meta.name} couldn't be read.`);
  const blob = await response.blob();
  const image = await createImageBitmap(blob).catch(() => {
    throw new Error(`the reference picture ${meta.name} couldn't be decoded.`);
  });
  const storage =
    meta.type === "image/jpeg" ? jpegStorage(new Uint8Array(await blob.arrayBuffer())) : undefined;
  return { image, jpeg: meta.type === "image/jpeg", storage };
}

export type Measuring = {
  /** Our drawing at 1×, the whole screen. */
  readonly ours: HTMLCanvasElement;
  /** Our drawing as shown (any scale, cropped to `view` when there is one). */
  readonly shown: HTMLCanvasElement;
  readonly assetsDir: string;
  readonly asset: string;
  readonly file: DesignFile;
  readonly layers: readonly LayerBox[];
  readonly tolerance: number;
  readonly declared?: PinnedNotes;
  /** The part shown and judged (a layer's crop), in design px. */
  readonly view?: Rect;
  /** Draw every layer's box, not only those that differ. */
  readonly allBoxes?: boolean;
  /** Pixel budget for the finished comparison attachment (applied only after measuring). */
  readonly maxPixels?: number;
};

export async function compare(
  job: Measuring,
): Promise<{ canvas: HTMLCanvasElement; report: CaseDiff } | undefined> {
  const read = await readReference(job.assetsDir, job.asset, job.file);
  if (!read) return;
  try {
    return compared(job, read);
  } finally {
    // The decoded reference is drawn into the sheet; its memory isn't needed after.
    read.image.close();
  }
}

type Read = NonNullable<Awaited<ReturnType<typeof readReference>>>;

function compared(job: Measuring, read: Read): { canvas: HTMLCanvasElement; report: CaseDiff } {
  const { image } = read;
  const ours = pictureOf(job.ours, job.ours.width, job.ours.height);
  const factor = factorOf(image.width, ours.width, job.declared?.scale);
  const reference = toDesignPx(pictureOf(image, image.width, image.height), factor);
  const declared = {
    ...(job.declared?.ignore && {
      ignore: job.declared.ignore.map(([x, y, w, h]) => ({ x0: x, y0: y, x1: x + w, y1: y + h })),
    }),
    ...(job.declared?.changing && { changing: job.declared.changing }),
    ...(job.declared?.specks && { specks: true }),
    // The file's own blocks line up with ours only when it is stored at 1 design px per pixel.
    ...(read.jpeg && { jpeg: read.storage ?? (true as const) }),
    factor,
  };
  const judged = judge(ours, reference, job.layers, { tolerance: job.tolerance }, declared);
  const { facts, leftovers, frame, verdict } = viewed(judged, job.view, judged.reference);
  // The difference picture and the share: where to look, not a verdict.
  const width = judged.reference.width;
  const height = judged.reference.height;
  const oursCut =
    width === ours.width && height === ours.height ? ours : pictureOf(job.ours, width, height);
  const diff = new ImageData(width, height);
  const changed = pixelmatch(
    oursCut.data,
    judged.reference.data,
    diff.data,
    width,
    height,
    matching,
  );
  const counts: Record<string, number> = {};
  for (const fact of facts) counts[fact.status] = (counts[fact.status] ?? 0) + 1;
  const report: CaseDiff = {
    verdict,
    tolerance: job.tolerance,
    mismatch: contentMismatch(
      changed,
      contentPixels(oursCut.data, judged.reference.data, width, height),
      width * height,
    ),
    counts,
    facts: facts.map((fact) => ({ status: fact.status, words: factWords(fact) })),
    leftovers: leftovers.map(leftoverWords),
    ...(frameWords(frame).length > 0 && { frame: frameWords(frame) }),
    ...(factor !== 1 && { factor: Math.round(factor * 1000) / 1000 }),
    ...(judged.specks > 0 && { specks: judged.specks }),
  };
  const named = facts.filter(isOff);
  const boxes: LayerBox[] = [
    ...job.layers.filter((layer) => job.allBoxes && !named.some((fact) => fact.layer === layer.id)),
    // Each layer that differs is boxed where the reference has it.
    ...named.map((fact) => ({
      id: fact.layer,
      x: fact.box.x0 + Math.round(fact.dx),
      y: fact.box.y0 + Math.round(fact.dy),
      w: fact.box.x1 - fact.box.x0,
      h: fact.box.y1 - fact.box.y0,
    })),
    ...leftovers.map((item, index) => ({
      id: `leftover ${index + 1}`,
      x: item.box.x0,
      y: item.box.y0,
      w: item.box.x1 - item.box.x0,
      h: item.box.y1 - item.box.y0,
    })),
  ];
  const hot = new Set([
    ...named.map((fact) => fact.layer),
    ...leftovers.map((_, i) => `leftover ${i + 1}`),
  ]);
  const canvas = sheet(
    job,
    image,
    factor,
    canvasOf({ data: diff.data, width, height }),
    boxes,
    hot,
  );
  return { canvas, report };
}

/** Portrait (or square) panels sit side by side; landscape panels stack so wide screens stay readable. */
export function sheetLayout(width: number, height: number, maxPixels?: number) {
  const gap = 16;
  const head = 26;
  const stacked = width > height;
  const totalW = stacked ? width : width * 3 + gap * 2;
  const totalH = stacked ? (height + head) * 3 + gap * 2 : height + head;
  const budget = Math.sqrt((maxPixels ?? 4_100_000) / (totalW * totalH));
  const k = stacked
    ? Math.min(2, 1440 / totalW, budget)
    : Math.min(sheetScale(totalW), maxPixels !== undefined ? budget : Number.POSITIVE_INFINITY);
  const panel = (index: number) =>
    stacked
      ? {
          left: 0,
          labelY: index * (height + head + gap) + 17,
          top: index * (height + head + gap) + head,
        }
      : { left: index * (width + gap), labelY: 17, top: head };
  return { stacked, totalW, totalH, k, panel };
}

/** ours | reference | difference over the view, each panel from its sharpest source. */
function sheet(
  job: Measuring,
  image: ImageBitmap,
  factor: number,
  diff: HTMLCanvasElement,
  boxes: readonly LayerBox[],
  hot: ReadonlySet<string>,
): HTMLCanvasElement {
  const view = job.view ?? { x0: 0, y0: 0, x1: job.ours.width, y1: job.ours.height };
  const width = view.x1 - view.x0;
  const height = view.y1 - view.y0;
  const { totalW, totalH, k, panel } = sheetLayout(width, height, job.maxPixels);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(totalW * k);
  canvas.height = Math.round(totalH * k);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.scale(k, k);
  context.fillStyle = pictureSheet.ground;
  context.fillRect(0, 0, totalW, totalH);
  context.font = '500 13px "Instrument Sans", sans-serif';
  const labels = ["Screens", "Reference", "Difference"];
  const sources: [CanvasImageSource, number, number, number, number][] = [
    [job.shown, 0, 0, job.shown.width, job.shown.height],
    [image, view.x0 * factor, view.y0 * factor, width * factor, height * factor],
    [diff, view.x0, view.y0, width, height],
  ];
  sources.forEach(([source, sx, sy, sw, sh], index) => {
    const { left, top, labelY } = panel(index);
    context.fillStyle = pictureSheet.ink;
    context.fillText(labels[index] ?? "", left, labelY);
    context.fillStyle = pictureBlank;
    context.fillRect(left, top, width, height);
    context.drawImage(source, sx, sy, sw, sh, left, top, width, height);
  });
  const shifted = boxes.map((box) => ({ ...box, x: box.x - view.x0, y: box.y - view.y0 }));
  for (const index of [1, 2]) {
    const { left, top } = panel(index);
    drawBoxes(context, shifted, hot, { left, top, width, height }, k);
  }
  return canvas;
}
