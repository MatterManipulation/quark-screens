// The window's own calls for 1.16: pin a picture (addAsset) and save a Version.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { Design, Library } from "../src/service.js";

function png(w: number, h: number): string {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  return Buffer.from(bytes).toString("base64");
}

const folder = join(import.meta.dirname, "..");

describe("window acts", () => {
  test(
    "a pinned picture is stored and answered with what the asset op needs",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const picture = yield* quark.call(Library.addAsset, {
              name: "Mira desk.png",
              data: png(390, 844),
            });
            expect(picture).toMatchObject({ type: "image/png", w: 390, h: 844, bytes: 24 });
            expect(picture.id).toMatch(/^p-[0-9a-f]{20}$/);
            const refused = yield* Effect.flip(
              quark.call(Library.addAsset, {
                name: "plan.svg",
                data: Buffer.from("<svg/>").toString("base64"),
              }),
            );
            expect(refused).toMatchObject({
              message: "Use PNG, JPEG, WebP, GIF, safe SVG or a WOFF2 font.",
            });
            const tooLarge = new Uint8Array(8 * 1024 * 1024 + 1);
            tooLarge.set(Buffer.from(png(390, 844), "base64"));
            const heavy = yield* Effect.flip(
              quark.call(Library.addAsset, {
                name: "huge.png",
                data: Buffer.from(tooLarge).toString("base64"),
              }),
            );
            expect(heavy).toMatchObject({ message: "Use a picture of up to 8 MB." });
            const empty = yield* Effect.flip(
              quark.call(Library.addAsset, { name: "x.png", data: "" }),
            );
            expect(empty).toMatchObject({ message: "Use a picture of up to 8 MB." });
          }),
        ),
      ),
    60_000,
  );

  test(
    "Save a version names the file as it stands, for the person",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const saved = yield* quark.call(Library.saveVersion, {
              file: made.file,
              note: "Before Tomas reviews",
            });
            const latest = () =>
              quark
                .call(Library.versions, { file: made.file, offset: 0 })
                .pipe(Effect.map(({ versions }) => versions[0]));
            expect(yield* latest()).toMatchObject({
              rev: saved.rev,
              note: "Before Tomas reviews",
              kind: "person",
              by: { kind: "person", name: "You" },
            });
            // Saving again without a note keeps that name.
            const plain = yield* quark.call(Library.saveVersion, { file: made.file });
            expect(plain.rev).toBe(saved.rev);
            expect(yield* latest()).toMatchObject({ note: "Before Tomas reviews" });
            const gone = yield* Effect.flip(quark.call(Library.saveVersion, { file: "nobody" }));
            expect(gone).toMatchObject({ code: "SCREENS_FILE_GONE" });
          }),
        ),
      ),
    60_000,
  );
});
