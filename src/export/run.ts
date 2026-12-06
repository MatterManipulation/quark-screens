// Export as the backend runs it: build, check the destination, draw a still, write. Shared by
// the window's Export panel and the agent's `export` tool, so both save the same thing.
import { existsSync, readFileSync } from "node:fs";
import * as Effect from "effect/Effect";
import { sniff } from "../assets.js";
import type { DesignFile } from "../model/types.js";
import type { PictureJob, PictureReport } from "../pictures.js";
import {
  ExportFailed,
  ExportRefused,
  type PictureFailed,
  ScreenGone,
  StateGone,
} from "../service.js";
import { buildPacket, designCases, type Packet, type PacketFile, packetBytes } from "./packet.js";
import { type StillInput, stillPlan } from "./still.js";
import { bundledFont, packetRefusal, stillRefusal, writePacket, writeStill } from "./write.js";

type Draw = (
  job: PictureJob,
) => Effect.Effect<{ readonly png: Uint8Array; readonly report: PictureReport }, PictureFailed>;

const reason = (cause: unknown) =>
  (cause instanceof Error ? cause.message : String(cause)).slice(0, 200);

export function makeExports(assetsDir: string, draw: Draw) {
  const packet = (doc: DesignFile, title: string, version: number) =>
    Effect.tryPromise({
      try: () =>
        buildPacket({
          doc,
          title,
          version,
          picture: (id, extension) => {
            const path = `${assetsDir}/${id}.${extension}`;
            return existsSync(path) ? readFileSync(path) : undefined;
          },
          font: bundledFont,
        }),
      catch: (cause) => new ExportFailed({ reason: reason(cause) }),
    });

  const checkFolder = (folder: string) =>
    Effect.flatMap(
      Effect.promise(() => packetRefusal(folder)),
      (refused) => (refused ? Effect.fail(new ExportRefused({ reason: refused })) : Effect.void),
    );

  const savePacket = (built: Packet, folder: string) =>
    Effect.andThen(
      checkFolder(folder),
      Effect.tryPromise({
        try: () => writePacket(folder, built.files),
        catch: (cause) => new ExportFailed({ reason: reason(cause) }),
      }),
    );

  const checkStill = (path: string) =>
    Effect.flatMap(
      Effect.promise(() => stillRefusal(path)),
      (refused) => (refused ? Effect.fail(new ExportRefused({ reason: refused })) : Effect.void),
    );

  /** Draws the still; the answer names its size in pixels, as decoded from the file. */
  const still = (doc: DesignFile, title: string, input: StillInput) =>
    Effect.gen(function* () {
      const plan = stillPlan(doc, title, input);
      if (plan.gone !== undefined)
        return yield* plan.gone === "screen"
          ? new ScreenGone({ screen: plan.name })
          : new StateGone({ state: plan.name });
      const drawn = yield* draw({
        file: plan.file,
        cases: [plan.case],
        assets: assetsDir,
        scale: plan.scale,
        format: plan.format,
      });
      const found = sniff(drawn.png);
      return {
        plan,
        bytes: drawn.png,
        size: found ? `${found.w}×${found.h} px` : "unknown size",
        fonts: drawn.report.cases?.[0]?.fonts ?? [],
      };
    });

  const saveStill = (path: string, bytes: Uint8Array) =>
    Effect.andThen(
      checkStill(path),
      Effect.tryPromise({
        try: () => writeStill(path, bytes),
        catch: (cause) => new ExportFailed({ reason: reason(cause) }),
      }),
    );

  /**
   * The design itself beside the code: every screen and state in each mode as Screens draws it,
   * the implementer's visual target. A case that can't be drawn is left out, never fatal.
   */
  const designPictures = (doc: DesignFile, title: string) =>
    Effect.gen(function* () {
      const files: PacketFile[] = [];
      for (const { screen, state, mode } of designCases(doc)) {
        const drawn = yield* Effect.option(
          still(doc, title, { screen, ...(state && { state }), mode, scale: 1, format: "png" }),
        );
        if (drawn._tag === "Some")
          files.push({
            path: `design/${screen}/${state ?? "default"}-${mode}.png`,
            data: drawn.value.bytes,
          });
      }
      return files;
    });

  /** The packet with its design pictures, ready to write. */
  const withPictures = (built: Packet, doc: DesignFile, title: string) =>
    Effect.map(designPictures(doc, title), (pictures) => ({
      ...built,
      files: [...built.files, ...pictures],
    }));

  return {
    packet,
    savePacket,
    checkFolder,
    still,
    saveStill,
    checkStill,
    packetBytes,
    withPictures,
  };
}
