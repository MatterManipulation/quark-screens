// Libraries end to end: the window links a design system file, which becomes a saved Version
// on the spot; automatic Versions never count as updates, saved ones do; the window previews and
// pulls an update, copies a component in and unlinks; an agent links with an op and reads
// libraries in outline and tokens.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const buttonOp = (fill: string) => ({
  op: "component",
  id: "button",
  name: "Button",
  root: {
    id: "root",
    type: "frame",
    pad: [0, 16],
    h: 44,
    fill,
    children: [{ id: "label", type: "text", text: "Go", color: "{color.on-brand}" }],
  },
  props: { label: { kind: "text", layer: "label", default: "Go" } },
});

const brand = {
  op: "tokens",
  set: {
    "color.brand": { type: "color", value: "#3355ff" },
    "color.on-brand": { type: "color", value: "#ffffff" },
  },
};

describe("libraries through the window and the agent's tools", () => {
  test(
    "link pins a saved Version; only saved ones are updates; preview, pull, copy in, unlink",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const kit = answer(yield* quark.agent.call(Design.create, { title: "Studio kit" }))
              .file as string;
            yield* quark.agent.call(Design.edit, {
              file: kit,
              ops: [brand, buttonOp("{color.brand}")],
            });
            const app = answer(yield* quark.agent.call(Design.create, { title: "Mira's app" }))
              .file as string;
            const summaryOf = (id: string) =>
              Effect.map(quark.read(Library.files), (state) =>
                state.files.find((item) => item.id === id),
              );
            // An agent's edits cut Versions automatically: none is saved on purpose yet.
            const before = yield* summaryOf(kit);
            expect(before).toMatchObject({ components: 1 });
            expect(before?.latestSavedRev).toBeUndefined();

            // The window links it: its head becomes a saved Version, and the link pins it.
            const opened = yield* quark.call(Library.open, { file: app });
            const linked = yield* quark.call(Library.linkLibrary, {
              file: app,
              base: opened.rev,
              id: "studio",
              from: kit,
            });
            const kitRev = (yield* quark.call(Library.open, { file: kit })).rev;
            expect(linked.version).toBe(kitRev);
            yield* quark.until(Library.files, (state) =>
              state.files.some((item) => item.id === kit && item.latestSavedRev === kitRev),
            );
            const versions = yield* quark.call(Library.versions, { file: kit, offset: 0 });
            expect(versions.versions[0]).toMatchObject({ rev: kitRev, saved: true });

            // An automatic Version on the library is no update; a saved one is.
            yield* quark.agent.call(Design.edit, { file: kit, ops: [buttonOp("#ff3366")] });
            expect((yield* summaryOf(kit))?.latestSavedRev).toBe(kitRev);
            const saved = yield* quark.call(Library.saveVersion, { file: kit, note: "Pink" });
            yield* quark.until(Library.files, (state) =>
              state.files.some((item) => item.id === kit && item.latestSavedRev === saved.rev),
            );
            const found = answer(
              yield* quark.agent.call(Design.outline, {
                file: app,
                components: true,
                find: "button",
              }),
            );
            expect(Object.keys(found.components)).toEqual(["studio.button"]);
            const head = answer(yield* quark.agent.call(Design.outline, { file: app }));
            expect(head.libraries).toEqual({
              studio: {
                file: kit,
                title: "Studio kit",
                rev: kitRev,
                latestRev: saved.rev,
                update: { components: ["button"] },
                components: 1,
                tokens: expect.any(Number),
              },
            });

            // The agent uses the linked button; tokens say where the brand colour comes from.
            yield* quark.agent.call(Design.edit, {
              file: app,
              ops: [
                {
                  op: "layer",
                  screen: "screen-1",
                  node: {
                    id: "save",
                    type: "instance",
                    of: "studio.button",
                    props: { label: "Save" },
                  },
                },
              ],
            });
            const tokens = answer(
              yield* quark.agent.call(Design.tokens, { file: app, query: "brand" }),
            );
            expect(tokens.tokens["color.brand"]).toMatchObject({
              from: "studio",
              value: "#3355ff",
            });

            // Preview, then pull: the screen drawing the button changes; nothing breaks.
            const preview = yield* quark.call(Library.previewLibraryUpdate, {
              file: app,
              id: "studio",
            });
            expect(preview).toMatchObject({
              rev: saved.rev,
              note: "Pink",
              screens: ["screen-1"],
              broken: [],
              canKeepRemoved: false,
            });
            const updated = JSON.parse(preview.updatedDoc) as DesignFile;
            expect(updated.libraries?.studio?.components?.button?.root.fill).toBe("#ff3366");
            const now = yield* quark.call(Library.open, { file: app });
            const pulled = yield* quark.call(Library.pullLibraryUpdate, {
              file: app,
              base: now.rev,
              id: "studio",
            });
            expect(pulled.version).toBe(saved.rev);
            const stale = yield* Effect.flip(
              quark.call(Library.pullLibraryUpdate, { file: app, base: now.rev, id: "studio" }),
            );
            expect(stale).toMatchObject({ _tag: "SCREENS_FILE_CHANGED" });

            // Copy the button in, then unlink: the file keeps drawing it with its own tokens.
            const copied = yield* quark.call(Library.detachComponent, {
              file: app,
              base: pulled.rev,
              component: "studio.button",
            });
            expect(copied.component).toBe("button");
            const unlinked = yield* quark.call(Library.unlinkLibrary, {
              file: app,
              base: copied.rev,
              id: "studio",
            });
            const done = JSON.parse(
              (yield* quark.call(Library.open, { file: app })).doc,
            ) as DesignFile;
            expect(unlinked.rev).toBe(copied.rev + 1);
            expect(done.libraries).toBeUndefined();
            expect(done.components?.button?.root.fill).toBe("#ff3366");
            expect(done.tokens.set["color.on-brand"]).toEqual({ type: "color", value: "#ffffff" });

            // An agent links with an op; a file never links itself.
            const second = answer(yield* quark.agent.call(Design.create, { title: "Tomas's app" }))
              .file as string;
            const made = answer(
              yield* quark.agent.call(Design.edit, {
                file: second,
                ops: [{ op: "link_library", id: "studio", from: "Studio kit" }],
              }),
            );
            expect(made.notes[0]).toMatch(/Linked Studio kit \(Version \d+\) as studio/);
            const own = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: kit,
                ops: [{ op: "link_library", id: "studio", from: kit }],
              }),
            );
            expect(own.message).toMatch(/can't link itself/);

            // Work after the newest saved Version is never linked unasked, nor saved for it.
            yield* quark.agent.call(Design.edit, { file: kit, ops: [buttonOp("#00aa55")] });
            const wip = (yield* quark.call(Library.open, { file: kit })).rev;
            const third = answer(yield* quark.agent.call(Design.create, { title: "Ana's app" }))
              .file as string;
            const atSaved = answer(
              yield* quark.agent.call(Design.edit, {
                file: third,
                ops: [{ op: "link_library", id: "studio", from: kit }],
              }),
            );
            expect(atSaved.notes[0]).toMatch(`(Version ${saved.rev})`);
            expect((yield* summaryOf(kit))?.latestSavedRev).toBe(saved.rev);
            // An automatic Version, or a version that isn't a number, is refused in words.
            const automatic = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: third,
                ops: [{ op: "link_library", id: "studio", from: kit, version: wip }],
              }),
            );
            expect(automatic.message).toMatch(/is an automatic one/);
            const odd = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file: third,
                ops: [{ op: "link_library", id: "studio", from: kit, version: { rev: 3 } }],
              }),
            );
            expect(odd._tag).toBe("SCREENS_EDIT_REJECTED");

            // A batch that ends as it began never saves the library it linked on the way.
            const fresh = answer(yield* quark.agent.call(Design.create, { title: "Fresh kit" }))
              .file as string;
            yield* quark.agent.call(Design.edit, { file: fresh, ops: [brand] });
            const same = answer(
              yield* quark.agent.call(Design.edit, {
                file: third,
                ops: [
                  { op: "link_library", id: "fresh", from: fresh },
                  { op: "unlink_library", id: "fresh", keep: "none" },
                ],
              }),
            );
            expect(same.note).toMatch(/Nothing changed/);
            expect((yield* summaryOf(fresh))?.latestSavedRev).toBeUndefined();
          }),
        ),
      ),
    60_000,
  );
});
