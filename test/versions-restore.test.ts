// Versions end to end: an agent lists them in outline and restores one with the restore op
// (a proposal once the person touched the file), the window restores one, and Undo of a Keep
// learns what made the revision and reopens the notes it resolved. A review re-pins to a Version.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { partsOf } from "../src/model/parts.js";
import { splitRestore } from "../src/model/restore.js";
import type { DesignFile } from "../src/model/types.js";
import { newerKept, versionWords } from "../src/model/versions.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);
const title = (text: string) => ({
  op: "set",
  screen: "screen-1",
  layers: ["title"],
  fields: { text },
});
const words = (doc: string) =>
  (JSON.parse(doc) as DesignFile).pages[0]?.screens[0]?.root.children?.[0] as { text?: string };

describe("the restore op", () => {
  test("finds a first restore and the ops after it", () => {
    expect(splitRestore([title("a")])).toEqual({ kind: "none" });
    expect(splitRestore([{ op: "restore", version: 3 }, title("a")])).toEqual({
      kind: "restore",
      version: 3,
      rest: [title("a")],
    });
  });
  test("refuses a restore that isn't first, twice, or without a Version", () => {
    expect(splitRestore([title("a"), { op: "restore", version: 3 }])).toMatchObject({
      kind: "refuse",
      step: 2,
    });
    expect(
      splitRestore([
        { op: "restore", version: 3 },
        { op: "restore", version: 2 },
      ]),
    ).toMatchObject({ kind: "refuse", step: 2, problem: "restore: one Version per batch." });
    expect(splitRestore([{ op: "restore", version: "3" }])).toMatchObject({ kind: "refuse" });
    expect(splitRestore([{ op: "restore", version: 3, screen: "home" }])).toMatchObject({
      problem: "restore: only version is read, not screen.",
    });
  });
});

describe("how a Version reads", () => {
  const at = Date.UTC(2026, 11, 5, 20, 0);
  test("a kept Version names whose change it was, with its note", () => {
    expect(
      versionWords({ rev: 7, at, kind: "keep", by: { name: "Fixer agent" }, note: "Retry fix" }),
    ).toEqual({
      title: "Kept, Fixer agent's change",
      kind: "Kept",
      who: "Fixer agent",
      note: "Retry fix",
    });
  });
  test("saved, restored and started Versions read by their note", () => {
    expect(
      versionWords({ rev: 3, at, kind: "person", by: { name: "You" }, note: "Before review" }),
    ).toMatchObject({ title: "Before review", kind: "Saved", who: "You" });
    expect(
      versionWords({
        rev: 9,
        at,
        kind: "restore",
        by: { name: "You" },
        note: "Restored Version 3",
      }),
    ).toMatchObject({ title: "Restored Version 3", kind: "Restored" });
    expect(versionWords({ rev: 1, at, kind: "create", by: null, note: "" })).toMatchObject({
      title: "Started",
      who: "Screens",
    });
  });
  test("the newest kept Version after a review's", () => {
    const list = [
      { rev: 9, kind: "person" as const },
      { rev: 8, kind: "keep" as const },
      { rev: 6, kind: "keep" as const },
      { rev: 4, kind: "keep" as const },
    ];
    expect(newerKept(list, 5)?.rev).toBe(8);
    expect(newerKept(list, 8)).toBeUndefined();
  });
});

// Builds and runs the quark first: under a full parallel run that alone nears 5 s.
describe("Versions through the tools and the window", { timeout: 30_000 }, () => {
  test("list, restore by op and by window, undo info for Keep and restore, review re-pin", () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder });
          const made = answer(yield* quark.agent.call(Design.create, { title: "Studio desk" })) as {
            file: string;
          };
          const file = made.file;
          // Untouched: the agent's edits land, each a Version.
          yield* quark.agent.call(Design.edit, {
            file,
            ops: [
              {
                op: "layer",
                screen: "screen-1",
                node: { id: "title", type: "text", text: "Studio desk" },
              },
            ],
          });
          const second = answer(
            yield* quark.agent.call(Design.edit, { file, ops: [title("Hi Mira")] }),
          );
          const listed = answer(yield* quark.agent.call(Design.outline, { file, versions: true }));
          expect(listed.versions.map((v: { version: number }) => v.version)).toEqual([
            second.rev,
            second.rev - 1,
            1,
          ]);
          expect(listed.versions[2]).toMatchObject({ kind: "started" });
          expect(listed.restore).toMatch(/"op":"restore"/);

          // Restoring the first edit: a new revision, nothing in the history goes.
          const back = answer(
            yield* quark.agent.call(Design.edit, {
              file,
              ops: [{ op: "restore", version: second.rev - 1 }],
            }),
          );
          expect(back).toMatchObject({ rev: second.rev + 1, restored: second.rev - 1 });
          expect(back.changed).toEqual(["screen-1"]);
          const after = yield* quark.call(Library.wholeFile, { file });
          expect(words(after.doc).text).toBe("Studio desk");
          const again = answer(yield* quark.agent.call(Design.outline, { file, versions: true }));
          expect(again.versions[0]).toMatchObject({
            version: second.rev + 1,
            kind: "restored",
            note: `Restored Version ${second.rev - 1}`,
          });
          expect(again.versions).toHaveLength(4);

          const gone = yield* Effect.flip(
            quark.agent.call(Design.edit, { file, ops: [{ op: "restore", version: 99 }] }),
          );
          expect(gone).toMatchObject({ code: "SCREENS_EDIT_REJECTED" });
          expect(gone.message).toMatch(/no Version 99/);

          // The window restores a Version: Undo can name it.
          const restored = yield* quark.call(Library.restore, {
            file,
            rev: second.rev,
            base: after.rev,
          });
          const named = yield* quark.call(Library.wholeFile, { file });
          expect(named.rev).toBe(restored.rev);
          expect(named.last).toEqual({
            rev: restored.rev,
            kind: "restore",
            by: "You",
            version: second.rev,
          });
          expect(words(named.doc).text).toBe("Hi Mira");

          // Staged restore with a boundary waits as a proposal.
          const proposed = answer(
            yield* quark.agent.call(Design.edit, {
              file,
              boundary: [],
              ops: [{ op: "restore", version: second.rev - 1 }, title("Hi Tomas")],
            }),
          );
          expect(proposed.proposal).toMatch(/Waiting/);
          const waiting = yield* quark.call(Library.wholeFile, { file });
          const proposal = waiting.proposals[0];
          if (!proposal) throw new Error("no proposal");
          expect(words(waiting.doc).text).toBe("Hi Mira");

          // The person pins a note, the agent names its proposal as the fix, Keep resolves it.
          const note = yield* quark.call(Notes.pin, {
            file,
            words: "Greet Tomas instead.",
            screen: "screen-1",
            mode: "light",
            version: waiting.rev,
            from: "board",
            layer: "title",
            box: { x: 0, y: 0, w: 100, h: 20 },
          });
          yield* quark.agent.call(Design.saveVersion, { file, note: "Greets Tomas" });
          yield* quark.agent.call(Feedback.feedback, {
            file,
            reply: { note: note.n, text: "Done in my proposal.", fix: true },
          });
          const kept = yield* quark.call(Library.keep, {
            file,
            proposal: proposal.id,
            base: waiting.rev,
            proposalRev: proposal.rev,
          });
          const keptOpen = yield* quark.call(Library.wholeFile, { file });
          expect(keptOpen.last).toMatchObject({
            rev: kept.rev,
            kind: "keep",
            proposal: proposal.id,
            by: proposal.by.name,
          });
          expect(words(keptOpen.doc).text).toBe("Hi Tomas");
          const resolvedNow = yield* quark.call(Library.versions, { file, offset: 0 });
          expect(resolvedNow.versions[0]).toMatchObject({ rev: kept.rev, kind: "keep" });

          // Undo of the Keep reopens the note; Redo resolves it again.
          const noteNow = Effect.map(
            quark.agent.call(Feedback.feedback, { file, note: note.n }),
            answer,
          );
          expect(yield* noteNow).toHaveProperty("resolved");
          yield* quark.call(Notes.kept, { file, proposal: proposal.id, kept: false });
          expect(yield* noteNow).not.toHaveProperty("resolved");
          yield* quark.call(Notes.kept, { file, proposal: proposal.id, kept: true });
          expect(yield* noteNow).toHaveProperty("resolved");

          // A later change from elsewhere is no Keep.
          const touched = yield* quark.call(Library.savePatch, {
            file,
            base: keptOpen.rev,
            patch: partsOf(JSON.parse(keptOpen.doc)),
          });
          const plain = yield* quark.call(Library.wholeFile, { file });
          expect(plain.rev === touched.rev ? plain.last : undefined).toBeUndefined();

          // A review shared earlier re-pins to the newer kept Version.
          const shared = yield* quark.call(Notes.share, { file, rev: second.rev });
          expect(shared.rev).toBe(second.rev);
          const repinned = yield* quark.call(Notes.share, { file, rev: kept.rev });
          expect(repinned.rev).toBe(kept.rev);
          const missing = yield* Effect.flip(quark.call(Notes.share, { file, rev: 999 }));
          expect(missing).toMatchObject({ code: "SCREENS_VERSION_GONE" });
        }),
      ),
    ));
});
