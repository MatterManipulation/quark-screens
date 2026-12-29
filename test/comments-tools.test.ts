// Notes end to end: the person pins on a layer and a region, an agent reads them through
// feedback, replies with its proposal as the fix, and Keep resolves the note.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const desk = (doc: DesignFile): DesignFile => ({
  ...doc,
  start: { screen: "home" },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "title", type: "text", text: "Studio desk" }],
          },
          states: [{ id: "busy", name: "Busy", delta: {} }],
        },
      ],
    },
  ],
});

// Builds and runs the quark first: under a full parallel run that alone nears 5 s.
describe("notes through the window and the feedback tool", { timeout: 30_000 }, () => {
  test("pin, read, reply with a fix, Keep resolves, resolve and reopen, delete, share", () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder });
          const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
            file: string;
          };
          const file = made.file;
          const opened = yield* quark.call(Library.wholeFile, { file });
          const saved = yield* quark.call(Library.savePatch, {
            file,
            base: opened.rev,
            patch: partsOf(desk(JSON.parse(opened.doc) as DesignFile)),
          });

          const layer = yield* quark.call(Notes.pin, {
            file,
            words: "The headline reads too quiet.",
            screen: "home",
            mode: "light",
            version: saved.rev,
            from: "board",
            layer: "title",
            box: { x: 24, y: 40, w: 200, h: 30 },
          });
          const region = yield* quark.call(Notes.pin, {
            file,
            words: "Leave room for the dock here.",
            screen: "home",
            state: "busy",
            mode: "dark",
            version: saved.rev,
            from: "play",
            step: [{ screen: "home" }, { screen: "home", state: "busy" }],
            box: { x: 0, y: 700, w: 390, h: 144 },
          });
          expect([layer.n, region.n]).toEqual([1, 2]);

          const list = answer(yield* quark.agent.call(Feedback.feedback, { file }));
          expect(list).toMatchObject({ open: 2, resolved: 0 });
          expect(list.notes.map((n: { on: string }) => n.on)).toEqual([
            "layer title",
            "region 0,700 390×144",
          ]);
          expect(list.notes[1].where).toBe("Home › Busy · dark · played Home → Home › Busy");

          // A fix named before the agent has a proposal is a plain reply, and says why.
          const early = answer(
            yield* quark.agent.call(Feedback.feedback, {
              file,
              reply: { note: 1, text: "Looking", fix: true },
            }),
          );
          expect(early.done).toMatch(/no waiting proposal/);
          expect(early).not.toHaveProperty("fix");

          // The agent stages a proposal, then links it as the fix for note 1.
          yield* quark.agent.call(Design.edit, {
            file,
            boundary: [],
            ops: [{ op: "set", screen: "home", layers: ["title"], fields: { weight: 700 } }],
          });
          const replied = answer(
            yield* quark.agent.call(Feedback.feedback, {
              file,
              reply: { note: 1, text: "Bolder headline in my proposal.", fix: true },
            }),
          );
          expect(replied.done).toBe("Replied to note 1; keeping your proposal resolves it.");
          expect(replied).toMatchObject({ note: 1, fix: "your waiting proposal" });

          const waiting = yield* quark.call(Library.wholeFile, { file });
          const proposal = waiting.proposals[0];
          if (!proposal) throw new Error("no proposal");
          yield* quark.call(Library.keep, {
            file,
            proposal: proposal.id,
            base: waiting.rev,
            proposalRev: proposal.rev,
          });
          const after = answer(yield* quark.agent.call(Feedback.feedback, { file, show: "all" }));
          expect(after).toMatchObject({ open: 1, resolved: 1 });
          expect(after.notes[1]).toMatchObject({ note: 1, resolved: "kept the fix" });

          const resolved = answer(yield* quark.agent.call(Feedback.feedback, { file, resolve: 2 }));
          expect(resolved).toMatchObject({
            done: "Resolved note 2.",
            resolved: expect.any(String),
          });
          const reopened = answer(yield* quark.agent.call(Feedback.feedback, { file, reopen: 2 }));
          expect(reopened.done).toBe("Reopened note 2.");
          expect(reopened).not.toHaveProperty("resolved");

          const missing = yield* Effect.flip(
            quark.agent.call(Feedback.feedback, { file, resolve: 9 }),
          );
          expect(missing).toMatchObject({ code: "SCREENS_NOTE_GONE" });

          yield* quark.call(Notes.reply, { file, note: 2, words: "Thanks, Mira." });
          yield* quark.call(Notes.resolve, { file, note: 2, resolved: true });
          yield* quark.call(Notes.remove, { file, note: 2 });
          const left = answer(yield* quark.agent.call(Feedback.feedback, { file, show: "all" }));
          expect(left.notes.map((n: { note: number }) => n.note)).toEqual([1]);

          const shared = yield* quark.call(Notes.share, { file });
          const versions = yield* quark.call(Library.versions, { file, offset: 0 });
          expect(versions.versions[0]?.rev).toBe(shared.rev);
          yield* quark.call(Notes.unshare, { file });
        }),
      ),
    ));
});
