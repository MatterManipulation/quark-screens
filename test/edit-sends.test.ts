// What an act on a file sends its windows, and that it does what it did when the whole design
// went each way: a save, a refused save, a rename, a waiting change and the answers to it.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { expect, test } from "vitest";
import { allScreens, applyOps, type Op } from "../src/model/edit.js";
import { type Parts, partsOf, patchOf, readParts } from "../src/model/parts.js";
import { stillOf } from "../src/model/still.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library, type OpenFile, type StillFile } from "../src/service.js";
import { countFrames } from "./sent-frames.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const design = (screens: number): DesignFile => ({
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: Array.from({ length: screens }, (_, n) => ({
        id: `s${n + 1}`,
        name: `Screen ${n + 1}`,
        w: 390,
        h: 844,
        x: n * 440,
        y: 0,
        root: {
          id: "root",
          type: "frame" as const,
          children: [
            { id: "title", type: "text" as const, text: `Title ${n + 1}` },
            { id: "cta", type: "text" as const, text: "Continue" },
          ],
        },
      })),
    },
  ],
  tokens: { modes: ["light"], set: {} },
});

const set = (screen: string, layer: string, text: string) => ({
  op: "set" as const,
  screen,
  layers: [layer],
  fields: { text },
});
const edit = (doc: DesignFile, ...ops: Op[]): DesignFile => {
  const result = applyOps(doc, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
};
const words = (doc: DesignFile, screen: string) =>
  allScreens(doc)
    .find((item) => item.id === screen)
    ?.root.children?.map((layer) => layer.text);

/** A file of `screens` screens, open in a window beside the library. */
const opened = (screens: number) =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const { file } = answer(yield* quark.agent.call(Design.create, { title: "Plants" })) as {
      file: string;
    };
    const doc = design(screens);
    const { rev } = yield* quark.call(Library.save, { file, base: 1, patch: partsOf(doc) });
    yield* Effect.forkScoped(quark.until(Library.files, () => false));
    const window = yield* quark.follow(Library.file, { file });
    /** The file as the window has it, once it is as `holds` says. */
    const seen = (holds: (open: OpenFile) => boolean) =>
      Effect.map(
        window.until((open) => open !== null && holds(open)),
        (open) => open as OpenFile,
      );
    yield* seen((open) => open.rev === rev);
    const stored = Effect.map(
      quark.call(Library.open, { file }),
      (open) => JSON.parse(open.doc) as DesignFile,
    );
    return { quark, file, doc, rev, seen, stored };
  });

const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect);
const LONG = 90_000;

const card = (name: string) => ({
  name,
  root: {
    id: "c",
    type: "frame" as const,
    children: [{ id: "t", type: "text" as const, text: name }],
  },
});

/** What an agent's change to one of a file's `count` components sends a window. */
const componentSentAt = (count: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { quark, file, doc, rev, seen } = yield* opened(2);
      const all = Array.from({ length: count }, (_, n) => [`card-${n}`, card(`Card ${n}`)]);
      const next = { ...doc, components: Object.fromEntries(all) } as DesignFile;
      yield* quark.call(Library.save, { file, base: rev, patch: patchOf(doc, next) });
      yield* seen((open) => open.rev === rev + 1);
      const sent = countFrames();
      const op = { op: "component", id: "card-1", root: card("Mira").root };
      yield* quark.agent.call(Design.edit, { file, ops: [op] });
      const open = yield* seen((open) => open.rev === rev + 2);
      expect(readParts(open.doc).components?.["card-1"]?.root).toEqual(card("Mira").root);
      return sent.bytes();
    }),
  );

test(
  "a changed component sends itself, however many the file has",
  () =>
    run(
      Effect.gen(function* () {
        const few = yield* componentSentAt(3);
        const many = yield* componentSentAt(300);
        expect(few).toBeGreaterThan(0);
        expect(many).toBeLessThan(few + 100);
      }),
    ),
  LONG,
);

/** What one edit, one agent's edit and a rename send, there and back, in a file that size. */
const sentAt = (screens: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { quark, file, doc, rev, seen } = yield* opened(screens);
      const patch = patchOf(doc, edit(doc, set("s2", "title", "Mira's plants")));
      const person = countFrames();
      yield* quark.call(Library.save, { file, base: rev, patch });
      yield* seen((open) => open.rev === rev + 1);
      const personBytes = JSON.stringify(patch).length + person.bytes();
      expect(person.of("file")).toHaveLength(1);

      const agent = countFrames();
      yield* quark.agent.call(Design.edit, { file, ops: [set("s3", "title", "Ferns")] });
      yield* seen((open) => open.rev === rev + 2);
      const agentBytes = agent.bytes();
      expect(agent.of("file")).toHaveLength(1);

      const rename = countFrames();
      yield* quark.call(Library.rename, { file, title: "Ferns" });
      yield* seen((open) => open.title === "Ferns");
      return { person: personBytes, agent: agentBytes, rename: rename.bytes() };
    }),
  );

test(
  "one edit sends what it changed, however many screens the file has",
  () =>
    run(
      Effect.gen(function* () {
        const small = yield* sentAt(5);
        const large = yield* sentAt(400);
        expect(small.person).toBeGreaterThan(0);
        // The same bytes but for longer numbers and IDs.
        expect(large.person).toBeLessThan(small.person + 100);
        expect(large.agent).toBeLessThan(small.agent + 100);
        expect(large.rename).toBeLessThan(small.rename + 100);
        expect(large.rename).toBeLessThan(500);
      }),
    ),
  LONG,
);

test(
  "a save on an older revision, or one that leaves the file broken, changes and sends nothing",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, file, doc, rev, stored } = yield* opened(3);
          const mine = edit(doc, set("s1", "title", "Mira's plants"));
          yield* quark.call(Library.save, { file, base: rev, patch: patchOf(doc, mine) });
          const sent = countFrames();

          const late = patchOf(doc, edit(doc, set("s2", "title", "Late")));
          const stale = yield* Effect.flip(
            quark.call(Library.save, { file, base: rev, patch: late }),
          );
          expect(stale).toMatchObject({ code: "SCREENS_FILE_CHANGED", rev: rev + 1 });

          const broken = { ...mine, start: { screen: "nowhere" } } as DesignFile;
          const refused = yield* Effect.flip(
            quark.call(Library.save, { file, base: rev + 1, patch: patchOf(mine, broken) }),
          );
          expect(refused).toMatchObject({ code: "SCREENS_EDIT_REJECTED" });

          expect(yield* stored).toEqual(mine);
          expect((yield* quark.call(Library.open, { file })).rev).toBe(rev + 1);
          expect(sent.bytes()).toBe(0);
        }),
      ),
    ),
  LONG,
);

test(
  "a patch that doesn't read as a design's parts is refused, and the file stays as it was",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, file, doc, rev, stored } = yield* opened(2);
          const components = { keys: '["format","pages","tokens","components"]' };
          const patches: Parts[] = [
            { "screen:s1": "{" },
            { "screen:s1": "null" },
            { keys: "null" },
            { pages: '[{"id":"p1","name":"Flows"}]' },
            { pages: '[{"id":"p1","name":"Flows","screens":["nowhere"]}]' },
            // What a card at rest holds: only one screen's part of the design.
            stillOf(doc, "s1").drawn,
            { ...components, components: '["nowhere"]' },
            // As a window of an earlier build sent them: all components in one text.
            { ...components, components: JSON.stringify({ card: card("Card") }) },
            {
              keys: '["format","pages","tokens","libraries"]',
              libraries: JSON.stringify({
                kit: { file: "f", title: "Kit", rev: 1, components: { card: card("Card") } },
              }),
            },
          ];
          for (const patch of patches) {
            const refused = yield* Effect.flip(
              quark.call(Library.save, { file, base: rev, patch }),
            );
            expect(refused, JSON.stringify(patch)).toMatchObject({ code: "SCREENS_EDIT_REJECTED" });
          }
          expect(yield* stored).toEqual(doc);
          expect((yield* quark.call(Library.open, { file })).rev).toBe(rev);
        }),
      ),
    ),
  LONG,
);

test(
  "screens added, removed, reordered and moved reach the store and every window",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, file, doc, rev, seen, stored } = yield* opened(4);
          const [first] = doc.pages;
          const [a, b, c, d] = first?.screens ?? [];
          if (!first || !a || !b || !c || !d) throw new Error("no screens");
          const steps: DesignFile[] = [
            { ...doc, start: { screen: "s1" }, pages: [{ ...first, screens: [d, b, a, c] }] },
            {
              ...doc,
              pages: [
                { ...first, screens: [b, { ...a, id: "new", name: "New" }] },
                { id: "p2", name: "More", screens: [d, c] },
              ],
            },
          ];
          let now = doc;
          for (const [index, next] of steps.entries()) {
            const patch = patchOf(now, next);
            yield* quark.call(Library.save, { file, base: rev + index, patch });
            now = next;
            const open = yield* seen((open) => open.rev === rev + index + 1);
            expect(JSON.stringify(readParts(open.doc))).toBe(JSON.stringify(next));
            // What went is not left behind in the window.
            expect(Object.keys(open.doc).sort()).toEqual(Object.keys(partsOf(next)).sort());
            expect(JSON.stringify(yield* stored)).toBe(JSON.stringify(next));
          }
        }),
      ),
    ),
  LONG,
);

/** An agent's waiting change to two screens, over a file the person changed since. */
const waiting = Effect.gen(function* () {
  const file = yield* opened(6);
  yield* file.quark.agent.call(Design.edit, {
    file: file.file,
    boundary: [],
    ops: [set("s1", "cta", "Try again"), set("s2", "cta", "Go on")],
  });
  const mine = edit(file.doc, set("s1", "title", "Mira's plants"), set("s5", "title", "Mine"));
  const patch = patchOf(file.doc, mine);
  yield* file.quark.call(Library.save, { file: file.file, base: file.rev, patch });
  const open = yield* file.seen((now) => now.rev === file.rev + 1);
  const [proposal] = open.proposals;
  const option = proposal?.options[0];
  if (!proposal || !option) throw new Error("no waiting change");
  const named = {
    file: file.file,
    proposal: proposal.id,
    base: open.rev,
    proposalRev: proposal.rev,
  };
  return { ...file, mine, open, option, named };
});

test(
  "a waiting change sends the parts it changes, over the file as it is now, and Keep makes that",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, open, option, named, mine, stored, seen } = yield* waiting;
          const screens = Object.keys(option.patch).filter((part) => part.startsWith("screen:"));
          expect(screens.sort()).toEqual(["screen:s1", "screen:s2"]);
          expect(option.patch.pages).toBeUndefined();
          const offered = readParts({ ...open.doc, ...option.patch });
          expect(words(offered, "s1")).toEqual(["Mira's plants", "Try again"]);
          expect(words(offered, "s5")).toEqual(["Mine", "Continue"]);

          const sent = countFrames();
          const { rev } = yield* quark.call(Library.keep, named);
          const kept = yield* seen((now) => now.rev === rev);
          expect(kept.proposals).toEqual([]);
          expect(readParts(kept.doc)).toEqual(offered);
          expect(yield* stored).toEqual(offered);
          expect(sent.of("file")).toHaveLength(1);
          expect(sent.of("files")).toHaveLength(1);

          // Undo of the Keep: the person's save of the design from just before.
          const undo = patchOf(readParts(kept.doc), readParts(open.doc));
          yield* quark.call(Library.save, { file: named.file, base: rev, patch: undo });
          expect(yield* stored).toEqual(mine);
        }),
      ),
    ),
  LONG,
);

test(
  "an edit beside a waiting change doesn't send the change again",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, open, mine, file, seen } = yield* waiting;
          const sent = countFrames();
          const patch = patchOf(mine, edit(mine, set("s6", "title", "Later")));
          yield* quark.call(Library.save, { file, base: open.rev, patch });
          yield* seen((now) => now.rev === open.rev + 1);
          const [frame] = sent.of("file");
          expect(JSON.stringify(frame)).toContain("Later");
          expect(JSON.stringify(frame)).not.toContain("Try again");
        }),
      ),
    ),
  LONG,
);

test(
  "Keep, Almost and Not this on one change's cards tell the windows once",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, named, stored, seen } = yield* waiting;
          const first = countFrames();
          const answered = yield* quark.call(Library.answer, {
            ...named,
            answers: [
              { card: "screen:s1", verdict: "keep" },
              { card: "screen:s2", verdict: "almost", words: "Say where." },
            ],
          });
          const now = yield* seen((open) => open.rev === answered.rev);
          expect(first.of("file")).toHaveLength(1);
          expect(words(yield* stored, "s1")).toEqual(["Mira's plants", "Try again"]);
          expect(words(yield* stored, "s2")).toEqual(["Title 2", "Continue"]);
          expect(Object.keys(now.proposals[0]?.options[0]?.patch ?? {})).toEqual(["screen:s2"]);

          const second = countFrames();
          yield* quark.call(Library.answer, {
            ...named,
            base: answered.rev,
            proposalRev: answered.waiting ?? 0,
            answers: [{ card: "screen:s2", verdict: "drop" }],
          });
          const done = yield* seen((open) => open.proposals.length === 0);
          expect(done.rev).toBe(answered.rev);
          expect(second.of("file")).toHaveLength(1);
          expect(words(yield* stored, "s2")).toEqual(["Title 2", "Continue"]);
        }),
      ),
    ),
  LONG,
);

test(
  "a card at rest is sent its own screen's changes and no other's, then that the file is gone",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, file, doc, rev, seen } = yield* opened(4);
          const card = yield* quark.follow(Library.still, { file, screen: "s2" });
          const title = (still: StillFile) => words(readParts(still.drawn), "s2")?.[0];
          const first = yield* card.until((still) => still !== null);
          expect(Object.keys(first?.drawn ?? {})).toContain("screen:s2");
          expect(Object.keys(first?.drawn ?? {})).not.toContain("screen:s1");

          const other = countFrames();
          const mine = edit(doc, set("s1", "title", "Mira's plants"));
          yield* quark.call(Library.save, { file, base: rev, patch: patchOf(doc, mine) });
          yield* seen((open) => open.rev === rev + 1);
          expect(other.of("still")).toHaveLength(0);

          const own = countFrames();
          yield* quark.agent.call(Design.edit, { file, ops: [set("s2", "title", "Ferns")] });
          yield* card.until((still) => still !== null && title(still) === "Ferns");
          expect(own.of("still")).toHaveLength(1);
          expect(JSON.stringify(own.of("still"))).not.toContain("tokens");

          // Its screen gone, it shows the first; the file gone, nothing.
          yield* quark.agent.call(Design.edit, { file, ops: [{ op: "remove_screen", id: "s2" }] });
          yield* card.until((still) => still !== null && "screen:s1" in still.drawn);
          yield* quark.call(Library.remove, { file });
          yield* card.until((still) => still === null);
          yield* quark.call(Library.restoreFile, { file });
          yield* card.until((still) => still !== null);
        }),
      ),
    ),
  LONG,
);
