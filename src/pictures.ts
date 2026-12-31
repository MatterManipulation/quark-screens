import { randomUUID } from "node:crypto";
import { State } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import type { RefNotes } from "./model/types.js";
import { Capture, PictureFailed } from "./service.js";

/** What the reference's pinner declared (ignore areas, changing layers, specks, its scale). */
export type Declared = RefNotes;

export type PictureCase = {
  readonly screen: string;
  readonly state?: string;
  readonly mode: string;
  readonly width?: number;
  /** A reference picture (asset ID) to compare this case with. */
  readonly ref?: string;
  /** What its pinner declared about that picture. */
  readonly declared?: Declared;
};

export type PictureJob = {
  readonly file: unknown;
  readonly cases: readonly PictureCase[];
  readonly layer?: string;
  /** Draw every layer's box over each reference, not only the boxes of what differs. */
  readonly boxes?: boolean;
  /** px a layer may be off against a reference and still be in place (default 1). */
  readonly tolerance?: number;
  /** Read every layer's drawn box into each case's `boxes` (inside `layer` when cropped). */
  readonly drawn?: boolean;
  readonly assets: string;
  /** A still's own scale; a look fits its cases to a pixel budget. */
  readonly scale?: number;
  /** Fit budget when `scale` is unset (defaults: 2× max, 4M px). */
  readonly maxScale?: number;
  /** Higher scale cap used only when every case actually cropped to `layer`. */
  readonly cropScale?: number;
  readonly maxPixels?: number;
  readonly format?: "png" | "webp";
};

export type PictureReport = {
  readonly cases?: readonly {
    readonly screen: string;
    readonly state?: string;
    readonly mode: string;
    readonly size: string;
    readonly fonts?: readonly string[];
    readonly problems?: readonly string[];
    /** True when the requested `layer` crop wasn't drawn in this case, so the whole screen was shown. */
    readonly uncropped?: true;
    /** Against its reference: how much differs, and where. */
    readonly diff?: CaseDiff;
    /** With `drawn`: each layer's box as `boxWords` says it. */
    readonly boxes?: readonly string[];
  }[];
  readonly diff?: CaseDiff;
  /** How much smaller than its design the picture is drawn, when it is. */
  readonly scale?: number;
};

/** Against a reference: the verdict and the facts it follows from. matches: every layer within
 * the tolerance, alike and the same colour, nothing left over; in place: only text drawn by
 * another rasterizer; uncertain: a layer's facts can't be had; differs: anything else. */
export type CaseDiff = {
  readonly verdict: "matches" | "in place" | "uncertain" | "differs";
  readonly tolerance: number;
  /** How much of the drawn content differs (%): a rank of where to look, never the verdict. */
  readonly mismatch: number;
  /** Layers by what their facts say (same, glyphs, moved, resized, recoloured, redrawn,
   * missing, uncertain, ignored). */
  readonly counts: Readonly<Record<string, number>>;
  /** Every layer's fact, worst first. */
  readonly facts: readonly { readonly status: string; readonly words: string }[];
  /** What no layer explains: "only in the reference", "only in Screens", "drawn differently". */
  readonly leftovers: readonly string[];
  /** The page ground or the picture's size. */
  readonly frame?: readonly string[];
  /** The reference's screen px per design px, when not 1. */
  readonly factor?: number;
  /** Specks left out, as its pinner declared. */
  readonly specks?: number;
};

type Answer = { readonly png: Uint8Array; readonly report: PictureReport };
type Waiter = { readonly id: string; readonly answer: Deferred.Deferred<Answer, PictureFailed> };

/** The job as JSON text for the window (kept out of Effect bodies). */
function jobText(id: string, job: PictureJob): string {
  return JSON.stringify({ id, ...job });
}

const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const isPng = (bytes: Uint8Array) => signature.every((byte, i) => bytes[i] === byte);
const isWebp = (bytes: Uint8Array) =>
  bytes.length > 12 &&
  Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "RIFF" &&
  Buffer.from(bytes.subarray(8, 12)).toString("latin1") === "WEBP";
const maxBytes = 5_800_000;
const waitSeconds = 35;

export const makePictures = Effect.gen(function* () {
  const pending = yield* State.memory(Capture.pending, {});
  const lane = yield* Semaphore.make(1);
  const waiting = yield* Ref.make<Waiter | undefined>(undefined);

  const draw = (job: PictureJob, seconds = 20) =>
    Effect.gen(function* () {
      const id = randomUUID();
      const answer = yield* Deferred.make<Answer, PictureFailed>();
      return yield* Effect.scoped(
        Effect.gen(function* () {
          yield* lane.takeScoped(1).pipe(
            Effect.timeoutOrElse({
              duration: `${waitSeconds} seconds`,
              orElse: () =>
                Effect.fail(
                  new PictureFailed({
                    reason: `it waited ${waitSeconds} seconds behind other pictures. Ask again.`,
                  }),
                ),
            }),
          );
          return yield* Effect.acquireUseRelease(
            Effect.andThen(
              Ref.set(waiting, { id, answer }),
              pending.set({ job: jobText(id, job) }),
            ),
            () => Deferred.await(answer),
            () => Effect.andThen(Ref.set(waiting, undefined), pending.set({})),
          ).pipe(
            Effect.timeoutOrElse({
              duration: `${seconds} seconds`,
              orElse: () =>
                Effect.fail(
                  new PictureFailed({ reason: `it took longer than ${seconds} seconds.` }),
                ),
            }),
          );
        }),
      );
    });

  return {
    pending,
    done: Effect.fn(function* ({
      id,
      png,
      report,
      failed,
    }: {
      id: string;
      png?: string;
      report?: unknown;
      failed?: string;
    }) {
      const job = yield* Ref.get(waiting);
      if (job?.id !== id) return;
      const bytes = png ? Buffer.from(png, "base64") : undefined;
      if (bytes && bytes.length <= maxBytes && (isPng(bytes) || isWebp(bytes)))
        yield* Deferred.succeed(job.answer, {
          png: bytes,
          report: (report ?? {}) as PictureReport,
        });
      else
        yield* Deferred.fail(
          job.answer,
          new PictureFailed({ reason: failed ?? "the picture came back empty or too large." }),
        );
    }),
    draw,
  };
});
