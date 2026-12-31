import { type QuarkViewProps, useCall, useLive } from "@matter/sdk/window";
import { useLayoutEffect, useMemo, useRef } from "react";
import { screenById } from "../../src/model/edit.js";
import { assetUrlIn } from "../../src/model/files.js";
import { withLibraries } from "../../src/model/library-view.js";
import { pictureSheet } from "../../src/model/paint.js";
import type { DesignFile } from "../../src/model/types.js";
import { widthLabel } from "../../src/model/widths.js";
import type { PictureCase, PictureJob, PictureReport } from "../../src/pictures.js";

type CaseDiff = NonNullable<NonNullable<PictureReport["cases"]>[number]["diff"]>;

import { Capture } from "../../src/service.js";
import { Art } from "./Art.js";
import { layerBoxes, listedBoxes } from "./boxes.js";
import { compare, setFileUrl } from "./compare.js";
import { registerDocFonts, registerFonts } from "./fonts.js";
import { measure } from "./measure.js";
import { lanes } from "./measured-host.js";
import { settleMotions } from "./motion-capture.js";
import { dataUrl, freeze, rasterize, settlePictures } from "./raster.js";
import { placeForPicture } from "./scroll.js";
import { boundsOf, cancelZoom, zoomOf } from "./unzoom.js";

const maxPixels = 4_000_000;
const maxScale = 2;
/** Motion stills are drawn at least this crisp, whatever scale the picture itself takes. */
const motionStillScale = 2;
const label = 28;
const gap = 24;

/** The drawing scale for a capture job: an explicit still scale, or fit to its budget. */
export function captureScale(
  fullW: number,
  fullH: number,
  job: Pick<PictureJob, "scale" | "maxScale" | "cropScale" | "maxPixels">,
  cropped = false,
): number {
  if (job.scale !== undefined) return job.scale;
  const cap = cropped ? (job.cropScale ?? job.maxScale ?? maxScale) : (job.maxScale ?? maxScale);
  return Math.min(cap, Math.sqrt((job.maxPixels ?? maxPixels) / (fullW * fullH)));
}

type Job = PictureJob & { readonly id: string };

/** Our drawing at exactly 1 design px per pixel, the whole screen: what `look` measures. */
async function measuring(markup: string, width: number, height: number) {
  const image = await rasterize(markup, width, height, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return canvas;
}

function caseLabel(file: DesignFile, item: PictureCase) {
  const screen = screenById(file, item.screen);
  const state = item.state
    ? (screen?.states?.find((s) => s.id === item.state)?.name ?? item.state)
    : "Default";
  const width = item.width && screen && item.width !== screen.w ? widthLabel(file, item.width) : "";
  return [screen?.name ?? item.screen, state, item.mode, width].filter(Boolean).join(" · ");
}

async function draw(
  job: Job,
  surfaces: HTMLElement[],
  assetUrl: (id: string) => string | undefined,
  /** Aborted once nobody waits for the picture: it ran out of time, or a case failed. */
  signal: AbortSignal,
): Promise<{ png: string; report: PictureReport }> {
  const file = job.file as DesignFile;
  await registerFonts();
  await registerDocFonts(file, assetUrl);
  await document.fonts.ready;
  await settlePictures(surfaces);
  // Canvas layers as deterministic stills before freeze() clones them; each surface's own
  // compile, init and frame failures become its case's problems.
  const view = withLibraries(file);
  const stillScale = Math.max(motionStillScale, job.scale ?? motionStillScale);
  const motionErrors: string[][] = [];
  for (const surface of surfaces) {
    const errors = await settleMotions([surface], view, { scale: stillScale });
    motionErrors.push([...errors.values()].flat());
  }
  // Only now, with fonts, pictures and stills in: placed earlier, the browser moves a scrolled
  // frame to keep its words in view as they grow.
  for (const surface of surfaces) placeForPicture(surface);
  const frames = await Promise.all(
    surfaces.map(async (surface, index) => {
      const item = job.cases[index] as PictureCase;
      // Read in 1× px: the holder cancels the page's zoom (see unzoom.ts).
      const zoom = zoomOf(surface);
      const rect = boundsOf(surface, zoom);
      const problems = [
        ...measure(surface, file, item.screen, item.state, job.layer),
        ...(motionErrors[index] ?? []),
      ];
      const target = job.layer
        ? surface.querySelector<HTMLElement>(`[data-layer="${CSS.escape(job.layer)}"]`)
        : null;
      const crop = target
        ? (() => {
            const r = boundsOf(target, zoom);
            return new DOMRect(r.x - rect.x, r.y - rect.y, r.width, r.height);
          })()
        : undefined;
      // Our layers' boxes: each is looked for in the reference (the whole screen, even when
      // the picture is cropped to one layer).
      const boxes = item.ref || job.drawn ? layerBoxes(surface) : undefined;
      const listed = job.drawn && boxes ? listedBoxes(boxes, target) : undefined;
      const frozen = await freeze(surface, { file, assetUrl });
      return { item, rect, problems, crop, frozen, boxes, listed };
    }),
  );
  const single = frames.length === 1;
  const cell = frames.map(
    (frame) => frame.crop ?? new DOMRect(0, 0, frame.rect.width, frame.rect.height),
  );
  const columns = Math.min(frames.length, Math.max(1, Math.ceil(Math.sqrt(frames.length * 1.6))));
  const rows = Math.ceil(frames.length / columns);
  const cellW = Math.max(...cell.map((c) => c.width));
  const cellH = Math.max(...cell.map((c) => c.height));
  const fullW = single ? cellW : columns * cellW + (columns - 1) * gap;
  const fullH = single ? cellH : rows * (cellH + label) + (rows - 1) * gap;
  // A still asks for its own scale (1× or 2×); a look fits what it shows into its budget.
  // A crop that missed falls back to the whole-screen scale.
  const cropped = Boolean(job.layer) && frames.every((frame) => frame.crop !== undefined);
  const scale = captureScale(fullW, fullH, job, cropped);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(fullW * scale);
  canvas.height = Math.ceil(fullH * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  if (!single) {
    context.fillStyle = pictureSheet.ground;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const images: HTMLImageElement[] = [];
  const diffs: (CaseDiff | undefined)[] = [];
  let picture = canvas;
  const drawCase = async (index: number, frame: (typeof frames)[number]) => {
    const c = cell[index] as DOMRect;
    const image = await rasterize(
      frame.frozen.markup,
      frame.rect.width,
      frame.rect.height,
      scale,
      frame.crop,
    );
    signal.throwIfAborted();
    // Each case against its own reference; one case alone shows ours, the reference and
    // the difference side by side.
    const own = document.createElement("canvas");
    own.width = Math.ceil(c.width * scale);
    own.height = Math.ceil(c.height * scale);
    own.getContext("2d")?.drawImage(image, 0, 0, own.width, own.height);
    // Measured on its own raster: the whole screen at 1×, whatever the sheet's scale or crop.
    const compared = frame.item.ref
      ? await compare({
          ours: await measuring(frame.frozen.markup, frame.rect.width, frame.rect.height),
          shown: own,
          assetsDir: job.assets,
          asset: frame.item.ref,
          file,
          layers: frame.boxes ?? [],
          tolerance: job.tolerance ?? 1,
          signal,
          ...(frame.item.declared && { declared: frame.item.declared }),
          ...(frame.crop && {
            view: {
              x0: Math.round(frame.crop.x),
              y0: Math.round(frame.crop.y),
              x1: Math.round(frame.crop.x + frame.crop.width),
              y1: Math.round(frame.crop.y + frame.crop.height),
            },
          }),
          ...(job.boxes && { allBoxes: true }),
          ...(job.maxPixels !== undefined && { maxPixels: job.maxPixels }),
        })
      : undefined;
    images[index] = image;
    diffs[index] = compared?.report;
    if (single && compared) picture = compared.canvas;
  };
  // Comparisons run in workers, so several at once; plain cases gain nothing from it.
  const left = [...frames.entries()];
  const lane = async () => {
    for (let next = left.shift(); next; next = left.shift()) {
      signal.throwIfAborted();
      await drawCase(...next);
    }
  };
  await Promise.all(
    Array.from({ length: frames.some((frame) => frame.item.ref) ? lanes : 1 }, lane),
  );
  // Painted in order: a long label reaches into the next cell.
  for (const [index, frame] of frames.entries()) {
    const c = cell[index] as DOMRect;
    const x = single ? 0 : (index % columns) * (cellW + gap);
    const y = single ? 0 : Math.floor(index / columns) * (cellH + label + gap);
    const diff = diffs[index];
    if (!single) {
      context.fillStyle = pictureSheet.ink;
      context.font = `500 ${13 * scale}px "Instrument Sans", sans-serif`;
      const words = caseLabel(file, frame.item);
      context.fillText(
        diff ? `${words} · ${diff.verdict} (${diff.mismatch}%)` : words,
        x * scale,
        (y + 18) * scale,
      );
    }
    context.drawImage(
      images[index] as HTMLImageElement,
      x * scale,
      (y + (single ? 0 : label)) * scale,
      c.width * scale,
      c.height * scale,
    );
  }
  const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await encode(picture, job.format === "webp" ? "image/webp" : "image/png", 0.95);
  // Look pictures must fit under Matter's 4 MB tool-result cap (~2.6 MB raw before base64).
  if (blob && !job.format && blob.size > 2_600_000) {
    for (const quality of [0.9, 0.78]) {
      const next = await encode(picture, "image/webp", quality);
      if (next && next.size < blob.size) blob = next;
      if (blob.size <= 2_600_000) break;
    }
    let current = picture;
    for (let step = 0; step < 3 && blob.size > 2_600_000; step++) {
      const smaller = document.createElement("canvas");
      smaller.width = Math.max(1, Math.round(current.width * 0.75));
      smaller.height = Math.max(1, Math.round(current.height * 0.75));
      smaller.getContext("2d")?.drawImage(current, 0, 0, smaller.width, smaller.height);
      current = smaller;
      const next = await encode(current, "image/webp", 0.78);
      if (next && next.size < blob.size) blob = next;
    }
  }
  if (!blob) throw new Error("No picture");
  return {
    png: (await dataUrl(blob)).split(",")[1] ?? "",
    report: {
      cases: frames.map((frame, index) => ({
        screen: frame.item.screen,
        ...(frame.item.state && { state: frame.item.state }),
        mode: frame.item.mode,
        size: `${Math.round(frame.rect.width)}×${Math.round(frame.rect.height)}`,
        fonts: frame.frozen.fonts.filter(
          (family) => !/system-ui|sans-serif|serif|monospace|ui-monospace/.test(family),
        ),
        ...(frame.problems.length && { problems: frame.problems }),
        ...(job.layer && !frame.crop && { uncropped: true as const }),
        ...(diffs[index] && { diff: diffs[index] }),
        ...(frame.listed && { boxes: frame.listed }),
      })),
    },
  };
}

function Drawing({ job, fileUrl }: { job: Job; fileUrl: (path: string) => string }) {
  const holder = useRef<HTMLDivElement>(null);
  const { run } = useCall(Capture.done);
  const file = job.file as DesignFile;
  const assetUrl = useMemo(
    () => assetUrlIn(file, job.assets, fileUrl),
    [file, job.assets, fileUrl],
  );
  useLayoutEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    const surfaces = [
      ...(holder.current?.querySelectorAll<HTMLElement>(":scope > .screens-art") ?? []),
    ];
    draw(job, surfaces, assetUrl, signal).then(
      ({ png, report }) => signal.aborted || void run({ id: job.id, png, report: report as never }),
      (error: unknown) => {
        if (signal.aborted) return;
        // One case failed: the others stop too.
        stop.abort();
        void run({
          id: job.id,
          failed: (error instanceof Error ? error.message : "drawing stopped.").slice(0, 300),
        });
      },
    );
    return () => stop.abort();
  }, [job, run, assetUrl]);
  // Laid out at exactly 1×, whatever Matter's zoom, density or screen: the picture lays the
  // frozen copy out again at 1×, so a layout made at another zoom wraps words differently.
  const zoom = cancelZoom(window.devicePixelRatio);
  return (
    <div
      ref={holder}
      aria-hidden="true"
      style={{
        position: "fixed",
        left: -100_000,
        top: 0,
        display: "flex",
        alignItems: "flex-start",
        gap: 40,
        pointerEvents: "none",
        ...(zoom !== 1 && { zoom }),
      }}
    >
      {job.cases.map((item) => {
        const screen = screenById(file, item.screen);
        return screen ? (
          <Art
            key={`${item.screen}/${item.state}/${item.mode}/${item.width}`}
            file={file}
            screen={screen}
            state={item.state}
            mode={item.mode}
            width={item.width}
            assetUrl={assetUrl}
            still
            capture
            inert
          />
        ) : null;
      })}
    </div>
  );
}

export function CaptureController({ client }: QuarkViewProps) {
  const text = useLive(Capture.pending, (state) => state.job);
  const job = useMemo(() => (text ? (JSON.parse(text) as Job) : undefined), [text]);
  setFileUrl((path) => client.fileUrl(path));
  return job ? <Drawing key={job.id} job={job} fileUrl={(path) => client.fileUrl(path)} /> : null;
}
