// What the window does to a whole file, an agent does too: rename, duplicate, delete on the
// person's yes, restore from Deleted; and an agent takes back its own waiting change.
import { join } from "node:path";
import { type PersonAnswer, runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";
import { openStore } from "../src/store.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) =>
  (typeof value === "string" ? JSON.parse(value) : value) as Record<string, unknown> & {
    readonly file: string;
  };
const text = (value: unknown) => JSON.stringify(value);

describe("an agent's acts on a whole file", () => {
  test(
    "rename and duplicate as the window does, refusing a name the window refuses",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const { file } = answer(yield* quark.agent.call(Design.create, { title: "Studio" }));

            expect(
              yield* quark.agent.describe(Design.file, { file, act: "rename", title: "Studio v2" }),
            ).toBe('Rename "Studio" to "Studio v2"');
            const renamed = answer(
              yield* quark.agent.call(Design.file, {
                file: "studio",
                act: "rename",
                title: "Studio v2",
              }),
            );
            expect(renamed).toMatchObject({ file, title: "Studio v2" });
            const files = (yield* quark.read(Library.files)).files;
            expect(files.find((item) => item.id === file)?.title).toBe("Studio v2");

            // Empty, blank, over-long or missing: refused, and the name stays.
            const refusals = [
              { file, act: "rename" as const, title: "" },
              { file, act: "rename" as const, title: "   " },
              { file, act: "rename" as const, title: "x".repeat(121) },
              { file, act: "rename" as const },
              { file, act: "duplicate" as const, title: " " },
            ];
            for (const input of refusals) {
              const refused = yield* Effect.flip(quark.agent.call(Design.file, input));
              expect(text(refused)).toMatch(/SCREENS_ACT_REFUSED|INVALID_INPUT/);
            }
            const kept = (yield* quark.read(Library.files)).files;
            expect(kept.find((item) => item.id === file)?.title).toBe("Studio v2");
            expect(kept).toHaveLength(files.length);

            const plain = answer(yield* quark.agent.call(Design.file, { file, act: "duplicate" }));
            const copy = plain.copy as { file: string; title: string };
            expect(copy.title).toBe("Studio v2 copy");
            expect(copy.file).not.toBe(file);
            const named = answer(
              yield* quark.agent.call(Design.file, {
                file,
                act: "duplicate",
                title: "Studio dark",
              }),
            );
            const second = named.copy as { file: string; title: string };
            expect(second.title).toBe("Studio dark");
            const opened = yield* quark.call(Library.wholeFile, { file: second.file });
            const original = yield* quark.call(Library.wholeFile, { file });
            expect(opened.doc).toBe(original.doc);
            expect(
              yield* quark.agent.describe(Design.file, { file, act: "duplicate", title: "B" }),
            ).toBe('Duplicate "Studio v2" as "B"');

            // A title names one file: a copy takes the next free name, the window's too, and a
            // taken name is refused.
            const again = answer(yield* quark.agent.call(Design.file, { file, act: "duplicate" }));
            expect((again.copy as { title: string }).title).toBe("Studio v2 copy 2");
            const byWindow = yield* quark.call(Library.copy, { file });
            expect(yield* quark.call(Library.wholeFile, { file: byWindow.id })).toMatchObject({
              title: "Studio v2 copy 3",
            });
            for (const input of [
              { file, act: "rename" as const, title: "studio dark" },
              { file, act: "duplicate" as const, title: "Studio v2 copy" },
            ]) {
              const taken = yield* Effect.flip(quark.agent.call(Design.file, input));
              expect((taken as Error).message).toContain("Another file is named");
            }
            const same = answer(
              yield* quark.agent.call(Design.file, { file, act: "rename", title: "studio V2" }),
            );
            expect(same.title).toBe("studio V2");
          }),
        ),
      ),
    60_000,
  );

  test("delete asks the person each time; declined keeps the file, and restore brings it back", () => {
    let reply: PersonAnswer = "cancelled";
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder, answer: () => reply });
          const { file } = answer(yield* quark.agent.call(Design.create, { title: "Kit" }));

          // Alone: the card names the file and its screens, and says where it goes.
          yield* Effect.flip(quark.agent.call(Design.delete, { file }));
          const plain = quark.asked.at(-1)?.input;
          expect(plain).toMatchObject({
            title: "Delete Kit?",
            summary:
              "Kit holds 1 screen. It moves to Deleted, where you can restore it for 30 days.",
            confirmLabel: "Delete",
          });
          expect(plain?.rows ?? []).toEqual([]);
          expect(text(plain)).not.toContain(file);
          const still = (yield* quark.read(Library.files)).files;
          expect(still.some((item) => item.id === file)).toBe(true);

          // A waiting change, and two files linking it as a library.
          yield* quark.agent.call(Design.edit, {
            file,
            option: "Probe weight",
            ops: [{ op: "tokens", set: { "font.weight": { type: "number", value: 500 } } }],
          });
          for (const title of ["Shop", "Studio"]) {
            const made = answer(yield* quark.agent.call(Design.create, { title }));
            yield* quark.agent.call(Design.edit, {
              file: made.file,
              ops: [{ op: "link_library", id: "kit", from: file }],
            });
          }
          yield* Effect.flip(quark.agent.call(Design.delete, { file: "Kit" }));
          const full = quark.asked.at(-1)?.input;
          expect(full?.rows).toEqual([
            {
              label: "Waiting change",
              value: expect.stringMatching(
                /'s option "Probe weight" waits in it, and comes back with the file\.$/,
              ),
            },
            {
              label: "Linked as a library",
              value:
                "Shop and Studio keep what they use from it, but get no updates from it while it is in Deleted.",
            },
          ]);

          reply = "confirmed";
          const done = answer(yield* quark.agent.call(Design.delete, { file }));
          expect(done).toMatchObject({ did: "Moved Kit to Deleted.", file });
          const listed = answer(yield* quark.agent.call(Design.list, {}));
          expect(text(listed.files)).not.toContain('"Kit"');
          // Named while in Deleted, it is said to be there, with the way back.
          const there = yield* Effect.flip(quark.agent.call(Design.outline, { file }));
          expect(there).toMatchObject({ code: "SCREENS_FILE_GONE", deleted: "Kit" });
          expect((there as Error).message).toBe("Kit is in Deleted.");
          const deleted = answer(yield* quark.agent.call(Design.list, { deleted: true }));
          expect(deleted).toEqual({
            deleted: [{ file, title: "Kit", screens: 1, daysLeft: 30 }],
          });

          const missing = yield* Effect.flip(
            quark.agent.call(Design.file, { file: "nowhere", act: "restore" }),
          );
          expect(text(missing)).toContain("SCREENS_ACT_REFUSED");
          expect(yield* quark.agent.describe(Design.file, { file, act: "restore" })).toBe(
            'Restore "Kit" from Deleted',
          );
          const back = answer(yield* quark.agent.call(Design.file, { file, act: "restore" }));
          expect(back).toMatchObject({ file, title: "Kit" });
          expect(answer(yield* quark.agent.call(Design.list, { deleted: true }))).toEqual({
            deleted: [],
          });
          // Its waiting change came back with it.
          const restored = yield* quark.call(Library.wholeFile, { file });
          expect(restored.proposals).toHaveLength(1);
        }),
      ),
    );
  }, 60_000);
});

describe("a delete is the person's yes to what the card showed", () => {
  test("a file changed while the card waits stays; two in Deleted with one title are told apart", () => {
    let meanwhile: Effect.Effect<unknown> = Effect.void;
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({
            folder,
            answer: () => Effect.as(meanwhile, "confirmed" as const),
          });
          const { file } = answer(yield* quark.agent.call(Design.create, { title: "Checkout" }));
          meanwhile = Effect.orDie(quark.call(Library.rename, { file, title: "Old checkout" }));
          const moved = yield* Effect.flip(quark.agent.call(Design.delete, { file }));
          expect(moved).toMatchObject({ code: "SCREENS_DELETE_MOVED" });
          expect((moved as Error).message).toBe(
            "Checkout changed while you were asked. Nothing was deleted; ask again.",
          );
          expect(answer(yield* quark.agent.call(Design.list, { deleted: true }))).toEqual({
            deleted: [],
          });

          meanwhile = Effect.void;
          for (let n = 0; n < 2; n++) {
            const made = answer(yield* quark.agent.call(Design.create, { title: "Old" }));
            yield* quark.agent.call(Design.delete, { file: made.file });
          }
          const shared = yield* Effect.flip(
            quark.agent.call(Design.file, { file: "Old", act: "restore" }),
          );
          expect((shared as Error).message).toContain("2 files in Deleted are named Old");
        }),
      ),
    );
  }, 60_000);

  test("a waiting change edited under the same name while the card waits is a change too", () => {
    let meanwhile: Effect.Effect<unknown> = Effect.void;
    const bold = (file: string, size: number) =>
      ({
        file,
        option: "Bold",
        ops: [{ op: "tokens", set: { [`size.${size}`]: { type: "number", value: size } } }],
      }) as const;
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({
            folder,
            answer: () => Effect.as(meanwhile, "confirmed" as const),
          });
          const { file } = answer(yield* quark.agent.call(Design.create, { title: "Lib" }));
          yield* quark.agent.call(Design.edit, bold(file, 1));
          meanwhile = Effect.orDie(quark.agent.call(Design.edit, bold(file, 2)));
          const moved = yield* Effect.flip(quark.agent.call(Design.delete, { file }));
          expect(moved).toMatchObject({ code: "SCREENS_DELETE_MOVED" });

          // Asked again with nothing moving, the same file goes.
          meanwhile = Effect.void;
          const gone = answer(yield* quark.agent.call(Design.delete, { file }));
          expect(gone.did).toBe("Moved Lib to Deleted.");
        }),
      ),
    );
  }, 60_000);
});

describe("an agent takes back its own waiting change", () => {
  test(
    "whole, or one option; then its next edit applies directly, and the person is told",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const { file } = answer(yield* quark.agent.call(Design.create, { title: "Lib" }));
            for (const option of ["Probe weight", "Bold"])
              yield* quark.agent.call(Design.edit, {
                file,
                option,
                ops: [
                  {
                    op: "tokens",
                    set: { [`size.${option.length}`]: { type: "number", value: 1 } },
                  },
                ],
              });
            // The outline names what waits, and how to take it back.
            const outline = answer(yield* quark.agent.call(Design.outline, { file }));
            expect(outline.proposal).toContain("Probe weight, Bold");
            expect(outline.proposal).toContain("take_back");

            expect(
              yield* quark.agent.describe(Design.edit, {
                file,
                ops: [{ op: "take_back", option: "Probe weight" }],
              }),
            ).toBe("Take back option Probe weight on Lib");
            const one = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [{ op: "take_back", option: "probe weight" }],
              }),
            );
            expect(one.took).toBe("Took back Probe weight; still waiting: Bold.");
            const left = yield* quark.call(Library.wholeFile, { file });
            expect(left.proposals[0]?.options.map((item) => item.name)).toEqual(["Bold"]);
            // The window says it from this, once, while Screens is open.
            expect(left.tookBack).toMatchObject({ option: "Probe weight" });
            expect(quark.notified.at(-1)?.title).toMatch(/took back option Probe weight on Lib\.$/);

            const gone = yield* Effect.flip(
              quark.agent.call(Design.edit, { file, ops: [{ op: "take_back", option: "Nope" }] }),
            );
            expect(text(gone)).toContain("SCREENS_OPTION_GONE");
            const mixed = yield* Effect.flip(
              quark.agent.call(Design.edit, {
                file,
                ops: [{ op: "take_back" }, { op: "start", screen: "screen-1" }],
              }),
            );
            expect(text(mixed)).toContain("send it alone");

            const all = answer(
              yield* quark.agent.call(Design.edit, { file, ops: [{ op: "take_back" }] }),
            );
            expect(all.took).toBe("Took back your change on Lib; your next edits apply directly.");
            expect(quark.notified.at(-1)?.title).toMatch(/took back its change to Lib\.$/);
            const none = yield* quark.call(Library.wholeFile, { file });
            expect(none.proposals).toEqual([]);
            expect(none.tookBack).not.toHaveProperty("option");
            expect(none.tookBack?.at).toBeGreaterThanOrEqual(left.tookBack?.at ?? Infinity);
            const again = yield* Effect.flip(
              quark.agent.call(Design.edit, { file, ops: [{ op: "take_back" }] }),
            );
            expect(text(again)).toContain("you have no waiting change");

            const direct = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops: [
                  { op: "layer", screen: "screen-1", node: { id: "hi", type: "text", text: "Hi" } },
                ],
              }),
            );
            expect(direct).not.toHaveProperty("proposal");
            expect(direct.rev).toBe(none.rev + 1);
          }),
        ),
      ),
    60_000,
  );

  test(
    "what the person kept stays kept",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const { file } = answer(yield* quark.agent.call(Design.create, { title: "Desk" }));
            yield* quark.agent.call(Design.edit, {
              file,
              note: "A greeting and help",
              story: [
                { screen: "screen-1", title: "A greeting", look: "The words at the top." },
                { screen: "help", title: "Help", look: "An empty page." },
              ],
              ops: [
                {
                  op: "layer",
                  screen: "screen-1",
                  node: { id: "title", type: "text", text: "Hi Mira" },
                },
                {
                  op: "screen",
                  id: "help",
                  name: "Help",
                  root: { id: "root", type: "frame", children: [] },
                },
              ],
            });
            const waiting = yield* quark.call(Library.wholeFile, { file });
            const proposal = waiting.proposals[0];
            if (!proposal) throw new Error("no proposal");
            yield* quark.call(Library.answer, {
              file,
              proposal: proposal.id,
              base: waiting.rev,
              proposalRev: proposal.rev,
              answers: [
                { card: "screen:screen-1", verdict: "keep" },
                { card: "screen:help", verdict: "almost", words: "Add a way back." },
              ],
            });
            yield* quark.agent.call(Design.edit, { file, ops: [{ op: "take_back" }] });
            const after = yield* quark.call(Library.wholeFile, { file });
            const doc = JSON.parse(after.doc) as DesignFile;
            expect(after.proposals).toEqual([]);
            expect(after.doc).toContain("Hi Mira");
            expect(doc.pages.flatMap((page) => page.screens).map((s) => s.id)).not.toContain(
              "help",
            );
          }),
        ),
      ),
    60_000,
  );

  test(
    "another author's change is refused, naming whose it is",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const { file } = answer(yield* quark.agent.call(Design.create, { title: "Shared" }));
            yield* quark.agent.call(Design.edit, {
              file,
              option: "Probe weight",
              ops: [{ op: "tokens", set: { "size.x": { type: "number", value: 1 } } }],
            });
            // The same change, as a helper agent offered it.
            const store = openStore(quark.dataDir);
            const [row] = store.proposals(file);
            if (!row) throw new Error("no proposal");
            store.putProposal({ ...row, by: { kind: "matter", id: "helper", name: "Helper" } });
            store.close();
            yield* quark.restart;

            const refused = yield* Effect.flip(
              quark.agent.call(Design.edit, { file, ops: [{ op: "take_back" }] }),
            );
            expect(refused).toMatchObject({ _tag: "SCREENS_CHANGE_NOT_YOURS", by: "Helper" });
            expect((refused as Error).message).toContain("is Helper's");
            const still = yield* quark.call(Library.wholeFile, { file });
            expect(still.proposals).toHaveLength(1);
          }),
        ),
      ),
    60_000,
  );
});
