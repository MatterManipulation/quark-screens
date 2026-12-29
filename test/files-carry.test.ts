// A design file can't be lost and moves whole: pictures by path, Save a copy / Open a copy, a
// damaged archive changing nothing, Deleted with Restore, Delete for good after a safety copy
// that brings it back, and the agent's create from and export of a whole file.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { afterAll, describe, expect, test } from "vitest";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const outside = mkdtempSync(join(tmpdir(), "screens-carry-"));
afterAll(() => rmSync(outside, { recursive: true, force: true }));
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

/** A PNG header Screens reads the size from, with a seed so each is its own picture. */
function png(seed: number, size = 64): Buffer {
  const bytes = Buffer.alloc(size);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.writeUInt32BE(120, 16);
  bytes.writeUInt32BE(80, 20);
  bytes.writeUInt32BE(seed, 40);
  return bytes;
}

describe("a design file moves whole and can't be lost", () => {
  test(
    "pictures by path, Save and Open a copy, a damaged copy, Deleted, safety copies",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({
              folder,
              permissions: { export: true },
              answer: () => "confirmed",
            });
            const made = answer(
              yield* quark.agent.call(Design.create, { title: "Studio desk" }),
            ) as { file: string };
            const file = made.file;

            // Five pictures of 1 MB each go in by path in one call; the person says yes once.
            const paths = [1, 2, 3, 4, 5].map((seed) => {
              const path = join(outside, `desk-${seed}.png`);
              writeFileSync(path, png(seed, 1024 * 1024));
              return path;
            });
            const askedBefore = quark.asked.length;
            const added = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [
                  ...paths.map((path, index) => ({ op: "asset", id: `desk${index + 1}`, path })),
                  {
                    op: "layer",
                    screen: "screen-1",
                    node: { id: "hero", type: "image", src: "desk1", w: 120, h: 80 },
                  },
                ],
              }),
            );
            expect(added.pictures).toEqual(["desk1", "desk2", "desk3", "desk4", "desk5"]);
            expect(quark.asked.length - askedBefore).toBe(1);
            expect(JSON.stringify(quark.asked.at(-1))).toMatch(/Add 5 pictures to the design\?/);
            const refused = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file,
                ops: [{ op: "asset", path: join(outside, "none.png") }],
              }),
            );
            expect(String(JSON.stringify(refused))).toMatch(/there's no file/);
            yield* quark.agent.call(Design.saveVersion, { file, note: "Pictures in" });

            // Save a copy, then Open a copy: a new file beside it, the same design and pictures.
            const target = join(outside, "Studio desk");
            const saved = yield* quark.call(Library.exportFile, { file, path: target });
            expect(saved.path).toBe(`${target}.screens`);
            // The chooser approved "Studio desk"; "Studio desk.screens" now exists unseen, so a
            // second save under that name is refused and the first stays as it was.
            const first = readFileSync(saved.path);
            const again = yield* Effect.flip(
              quark.call(Library.exportFile, { file, path: target }),
            );
            expect(again).toMatchObject({ _tag: "SCREENS_EXPORT_REFUSED" });
            expect(JSON.stringify(again)).toMatch(/Studio desk\.screens is already there/);
            expect(readFileSync(saved.path).equals(first)).toBe(true);
            // Picking that file itself in the chooser (which asked) replaces it.
            yield* quark.call(Library.exportFile, { file, path: saved.path });

            // Safety copies past their days go at the next copy check even when nothing
            // changed (the newest always stays).
            const safety = join(quark.dataDir, "safety");
            const day = 24 * 60 * 60 * 1000;
            for (const [name, age] of [
              ["2026-01-01T00-00-00Z-timer", 40],
              ["2026-01-02T00-00-00Z-timer", 39],
            ] as const) {
              mkdirSync(join(safety, name), { recursive: true });
              writeFileSync(
                join(safety, name, "copy.json"),
                JSON.stringify({ name, at: Date.now() - age * day, reason: "timer", files: [] }),
              );
            }
            const opened = yield* quark.call(Library.importFile, { path: saved.path });
            expect(opened.title).toBe("Studio desk 2");
            expect(existsSync(join(safety, "2026-01-01T00-00-00Z-timer"))).toBe(false);
            expect(opened.id).not.toBe(file);
            const original = yield* quark.call(Library.wholeFile, { file });
            const copy = yield* quark.call(Library.wholeFile, { file: opened.id });
            expect(copy.doc).toBe(original.doc);
            expect(copy.rev).toBe(original.rev);
            const versionsOf = (id: string) =>
              Effect.map(quark.call(Library.versions, { file: id, offset: 0 }), (v) =>
                v.versions.map((item) => [item.rev, item.note]),
              );
            expect(yield* versionsOf(opened.id)).toEqual(yield* versionsOf(file));

            // A damaged copy changes nothing and says why in one line.
            const bytes = readFileSync(saved.path);
            const damaged = Buffer.from(bytes);
            const at = damaged.indexOf(png(3, 1024 * 1024).subarray(0, 48)) + 40;
            damaged[at] = (damaged[at] ?? 0) ^ 0xff;
            writeFileSync(join(outside, "damaged.screens"), damaged);
            const countBefore = (yield* quark.read(Library.files)).files.length;
            const bad = yield* Effect.flip(
              quark.call(Library.importFile, { path: join(outside, "damaged.screens") }),
            );
            expect(bad).toMatchObject({
              _tag: "SCREENS_IMPORT_REFUSED",
              reason: "A picture in it is damaged.",
            });
            expect((yield* quark.read(Library.files)).files.length).toBe(countBefore);

            // Delete moves to Deleted; Restore brings it back with everything.
            yield* quark.call(Library.remove, { file: opened.id });
            const afterDelete = yield* quark.read(Library.files);
            expect(afterDelete.files.map((f) => f.id)).not.toContain(opened.id);
            expect(afterDelete.trash).toMatchObject([{ id: opened.id, title: "Studio desk 2" }]);
            const listed = answer(yield* quark.agent.call(Design.list, {}));
            expect(JSON.stringify(listed)).not.toContain(opened.id);
            yield* quark.call(Library.restoreFile, { file: opened.id });
            expect((yield* quark.call(Library.wholeFile, { file: opened.id })).doc).toBe(
              original.doc,
            );

            // Delete for good takes a safety copy first, which brings it back as a new file.
            yield* quark.call(Library.remove, { file: opened.id });
            yield* quark.call(Library.purge, { file: opened.id });
            expect((yield* quark.read(Library.files)).trash).toEqual([]);
            const copies = (yield* quark.call(Library.safetyCopies)).copies;
            const before = copies.find((item) => item.reason === "delete");
            expect(before).toMatchObject({ about: "Studio desk 2" });
            expect(before?.files.map((f) => f.id)).toContain(opened.id);
            const back = yield* quark.call(Library.restoreCopy, {
              copy: before?.name ?? "",
              file: opened.id,
            });
            expect((yield* quark.call(Library.wholeFile, { file: back.id })).doc).toBe(
              original.doc,
            );

            // The agent: a whole file out to a path, and a copy of it in as a new file.
            const out = join(outside, "for Tomas.screens");
            const exported = answer(
              yield* quark.agent.call(Design.export, { file, kind: "file", to: out }),
            );
            expect(exported).toMatchObject({ saved: out });
            expect(JSON.stringify(quark.asked.at(-1))).toMatch(/Save a copy of Studio desk\?/);
            const created = answer(
              yield* quark.agent.call(Design.create, { title: "Desk for Tomas", from: out }),
            );
            expect(created).toMatchObject({ title: "Desk for Tomas" });
            expect(JSON.stringify(quark.asked.at(-1))).toMatch(
              /Open a copy of for Tomas\.screens\?/,
            );
            // A path the agent names is asked about before it is read: a damaged one too.
            const asked = quark.asked.length;
            const refused2 = yield* Effect.flip(
              quark.agent.call(Design.create, {
                title: "Damaged",
                from: join(outside, "damaged.screens"),
              }),
            );
            expect(quark.asked.length).toBe(asked + 1);
            expect(JSON.stringify(quark.asked.at(-1))).toMatch(/Open a copy of damaged\.screens\?/);
            expect(JSON.stringify(refused2)).toMatch(/A picture in it is damaged/);
            expect((yield* quark.call(Library.wholeFile, { file: created.file })).doc).toBe(
              original.doc,
            );
          }),
        ),
      ),
    120_000,
  );

  test(
    "deleting every file and starting again never brings the sample back",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const first = yield* quark.read(Library.files);
            expect(first.files.map((f) => f.title)).toEqual(["Sprout"]);
            yield* quark.call(Library.remove, { file: "sample" });
            yield* quark.restart;
            const after = yield* quark.read(Library.files);
            expect(after.files).toEqual([]);
            expect(after.trash.map((f) => f.title)).toEqual(["Sprout"]);
          }),
        ),
      ),
    120_000,
  );
});
