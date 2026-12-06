// One case measured: our drawing and its reference, both at 1 design px per pixel, our leaf
// layers' boxes, the agent's tolerance and what the reference's pinner declared. Pure.
import { type Layer, type LayerFact, layerFacts, type Rules } from "./facts.js";
import { type JpegStorage, likeJpeg } from "./jpeg.js";
import { type Edges, groundDiffers, type Leftover, leftovers } from "./leftovers.js";
import { lumaOf, type Picture, type Rect } from "./pixels.js";
import { enlarged, toDesignPx } from "./resample.js";
import { specks, withoutSpecks } from "./specks.js";
import { type Frame, ordered, type Verdict, verdictOf } from "./verdict.js";

/** What whoever pinned the reference declared about it. */
export type Declared = {
  /** Areas (design px) that are never compared: a clock, a live feed. */
  readonly ignore?: readonly Rect[];
  /** Layers that change every time they are drawn (a cursor, an animated picture). */
  readonly changing?: readonly string[];
  /** The ground has moving specks (stars): isolated specks on bare ground are left out. */
  readonly specks?: boolean;
  /** The reference is a JPEG: ours is compared as the same file would store it (its own
   * tables, when they apply at this scale; else only its colour at half resolution). */
  readonly jpeg?: true | JpegStorage;
  /** Design px per reference px the reference was drawn at (1: as ours). */
  readonly factor?: number;
};

export type Judged = {
  readonly verdict: Verdict;
  /** Worst first. */
  readonly facts: readonly LayerFact[];
  readonly leftovers: readonly Leftover[];
  readonly frame: Frame;
  /** The reference as compared (specks left out), for the difference picture. */
  readonly reference: Picture;
  /** Specks left out, as declared. */
  readonly specks: number;
};

/** The top-left `width` × `height` of a picture (a copy when it must shrink). */
export function cropTo(picture: Picture, wide: number, high: number): Picture {
  const width = Math.min(wide, picture.width);
  const height = Math.min(high, picture.height);
  if (picture.width === width && picture.height === height) return picture;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    data.set(
      picture.data.subarray(y * picture.width * 4, (y * picture.width + width) * 4),
      y * width * 4,
    );
  return { data, width, height };
}

/** A picture moved this far (px), in the middle of its layers, moved off one edge. */
const edgeShift = 0.25;

/** The screen edges the picture moved away from (its layers' middle place, across and down):
 * there the reference's outermost row or column holds what lay beyond the screen. */
function movedFrom(facts: readonly LayerFact[]): Edges {
  const placed = facts.filter((fact) => !["ignored", "uncertain", "missing"].includes(fact.status));
  const middle = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const dx = placed.length ? middle(placed.map((fact) => fact.dx)) : 0;
  const dy = placed.length ? middle(placed.map((fact) => fact.dy)) : 0;
  return {
    left: dx >= edgeShift,
    right: dx <= -edgeShift,
    top: dy >= edgeShift,
    bottom: dy <= -edgeShift,
  };
}

export function judge(
  oursWhole: Picture,
  referenceWhole: Picture,
  layers: readonly Layer[],
  rules: Rules,
  declared: Declared = {},
): Judged {
  const width = Math.min(oursWhole.width, referenceWhole.width);
  const height = Math.min(oursWhole.height, referenceWhole.height);
  const dw = referenceWhole.width - oursWhole.width;
  const dh = referenceWhole.height - oursWhole.height;
  const cut = cropTo(oursWhole, width, height);
  // Stored as the reference's file stores it, at the file's own size (its 8 × 8 blocks).
  const factor = declared.factor ?? 1;
  const storage = declared.jpeg === true ? undefined : declared.jpeg;
  const ours = !declared.jpeg
    ? cut
    : storage && factor !== 1
      ? cropTo(toDesignPx(likeJpeg(enlarged(cut, factor), storage), factor), width, height)
      : likeJpeg(cut, storage);
  const raw = cropTo(referenceWhole, width, height);
  const found = declared.specks ? specks(ours, raw) : [];
  const reference = found.length ? withoutSpecks(raw, ours, found) : raw;
  const planes = {
    ours: { luma: lumaOf(ours), width, height },
    reference: { luma: lumaOf(reference), width, height },
  };
  // A layer that changes every time is never compared, nor anything inside it. Areas are whole
  // pixels: one partly inside is left out.
  const areas = [
    ...(declared.ignore ?? []).map((area) => ({
      x0: Math.floor(area.x0),
      y0: Math.floor(area.y0),
      x1: Math.ceil(area.x1),
      y1: Math.ceil(area.y1),
    })),
    ...layers
      .filter((layer) => declared.changing?.includes(layer.id))
      .map((layer) => ({ x0: layer.x, y0: layer.y, x1: layer.x + layer.w, y1: layer.y + layer.h })),
  ];
  const { facts, accounted, text } = layerFacts(ours, reference, planes, layers, rules, {
    ...declared,
    ignore: areas,
    otherRenderer: !!declared.jpeg || (declared.factor ?? 1) !== 1,
  });
  const left = leftovers(
    ours,
    reference,
    layers,
    accounted,
    rules.tolerance,
    areas,
    movedFrom(facts),
    !!declared.jpeg,
  );
  const ground = groundDiffers(ours, reference, areas);
  // Shared by all text, and more than a tenth of a pixel or half a percent: worth saying.
  const shared =
    text &&
    (Math.abs(text.dx) >= 0.5 || Math.abs(text.dy) >= 0.5 || Math.abs(text.scale - 1) >= 0.005);
  const frame: Frame = {
    ...(shared && { text }),
    ...(ground && { ground }),
    ...((Math.abs(dw) > rules.tolerance || Math.abs(dh) > rules.tolerance) && {
      size: { dw, dh },
    }),
  };
  return {
    verdict: verdictOf(facts, left, frame),
    facts: ordered(facts),
    leftovers: left,
    frame,
    reference,
    specks: found.length,
  };
}
