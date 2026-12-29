// What a Keep takes: a partial Keep brings the proposal's journeys only
// when they are ticked, and a Keep that takes none of a proposal leaves its fix's note open.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { mergeDocs } from "../src/model/merge.js";
import { planKeep, proposalParts } from "../src/model/partial.js";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";
import { toldMessages } from "../src/tools/keep.js";

const folder = join(import.meta.dirname, "..");
const answer = (value: unknown) => (typeof value === "string" ? JSON.parse(value) : value);

const screen = (id: string, text: string) => ({
  id,
  name: id === "home" ? "Home" : "Pair",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame" as const,
    children: [{ id: "title", type: "text" as const, text }],
  },
});
const base = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [{ id: "p1", name: "Flows", screens: [screen("home", "Hi"), screen("pair", "Pair")] }],
} as unknown as DesignFile;
const proposed = {
  ...base,
  pages: [
    { id: "p1", name: "Flows", screens: [screen("home", "Hi Mira"), screen("pair", "Pair")] },
  ],
  journeys: [{ id: "home-pair", name: "Home to Pair", from: { screen: "home" }, steps: [] }],
} as unknown as DesignFile;

describe("a partial Keep and the proposal's journeys", () => {
  test("a journey is its own part", () => {
    expect(proposalParts(base, proposed).map((part) => part.id)).toEqual([
      "screen:home",
      "journey:home-pair",
    ]);
  });
  test("ticking only the headline's screen leaves the journey waiting", () => {
    const plan = planKeep(base, proposed, ["screen:home"]);
    const merged = mergeDocs(base, proposed, base, (part) => plan.keep.has(part));
    expect(merged.doc.journeys ?? []).toEqual([]);
    expect([...plan.rest]).toEqual(["journey:home-pair"]);
    expect(plan.restBase?.journeys ?? []).toEqual([]);
  });
  test("ticking the journey, or keeping whole, takes it", () => {
    const plan = planKeep(base, proposed, ["journey:home-pair"]);
    const ticked = mergeDocs(base, proposed, base, (part) => plan.keep.has(part));
    expect(ticked.doc.journeys?.map((j) => j.id)).toEqual(["home-pair"]);
    expect(mergeDocs(base, proposed, base).doc.journeys?.map((j) => j.id)).toEqual(["home-pair"]);
  });
});

describe("a Keep that takes nothing", () => {
  test(
    "keeping yours on the only clash leaves the fix's note open",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(yield* quark.agent.call(Design.create, { title: "Studio desk" }));
            const file = made.file as string;
            yield* quark.agent.call(Design.edit, {
              file,
              ops: [
                {
                  op: "layer",
                  screen: "screen-1",
                  node: { id: "title", type: "text", text: "Hi" },
                },
              ],
            });
            // The agent stages a proposal (via boundary), then the person edits the same layer.
            const touched = yield* quark.call(Library.wholeFile, { file });
            const saved = yield* quark.call(Library.savePatch, {
              file,
              base: touched.rev,
              patch: partsOf(JSON.parse(touched.doc)),
            });
            yield* quark.agent.call(Design.edit, {
              file,
              boundary: [],
              ops: [
                { op: "set", screen: "screen-1", layers: ["title"], fields: { text: "Hi Mira" } },
              ],
            });
            const note = yield* quark.call(Notes.pin, {
              file,
              words: "Greet Mira.",
              screen: "screen-1",
              mode: "light",
              version: saved.rev,
              from: "board",
              layer: "title",
              box: { x: 0, y: 0, w: 100, h: 20 },
            });
            yield* quark.agent.call(Feedback.feedback, {
              file,
              reply: { note: note.n, text: "My proposal greets Mira.", fix: true },
            });
            // Meanwhile the person writes the same words their own way.
            const now = yield* quark.call(Library.wholeFile, { file });
            const doc = JSON.parse(now.doc) as DesignFile;
            const mine = {
              ...doc,
              pages: doc.pages.map((page) => ({
                ...page,
                screens: page.screens.map((item) => ({
                  ...item,
                  root: {
                    ...item.root,
                    children: [{ id: "title", type: "text", text: "Hello, Mira" }],
                  },
                })),
              })),
            };
            const edited = yield* quark.call(Library.savePatch, {
              file,
              base: now.rev,
              patch: partsOf(mine as DesignFile),
            });
            const waiting = yield* quark.call(Library.wholeFile, { file });
            const proposal = waiting.proposals[0];
            if (!proposal) throw new Error("no proposal");
            const seen = {
              file,
              proposal: proposal.id,
              base: edited.rev,
              proposalRev: proposal.rev,
            };
            const clash = yield* Effect.flip(quark.call(Library.keep, seen));
            expect(clash).toMatchObject({ code: "SCREENS_PROPOSAL_CLASHES" });
            const parts = (clash as { parts?: string[] }).parts ?? [];
            expect(parts).toEqual(["layer:screen-1/title.text"]);

            // "Yours" on the only clash: nothing of the proposal is taken.
            const kept = yield* quark.call(Library.keep, { ...seen, replace: true, mine: parts });
            expect(kept.rev).toBe(edited.rev);
            const after = yield* quark.call(Library.wholeFile, { file });
            expect(after.proposals).toEqual([]);
            const read = answer(yield* quark.agent.call(Feedback.feedback, { file, note: note.n }));
            expect(read).not.toHaveProperty("resolved");
          }),
        ),
      ),
    60_000,
  );
});

describe("a change offered with a story", () => {
  test(
    "the person answers it card by card in one act",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const designer = quark.agent;
            const made = answer(yield* designer.call(Design.create, { title: "Studio desk" }));
            const file = made.file as string;
            const offered = answer(
              yield* designer.call(Design.edit, {
                file,
                note: "A warmer start",
                story: [{ screen: "screen-1", title: "A greeting", look: "The words at the top." }],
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
                  {
                    op: "component",
                    id: "badge",
                    name: "Badge",
                    root: { id: "root", type: "frame" },
                  },
                ],
              }),
            );
            // Missing words are named, never refused.
            expect(offered.story).toContain("screen:help");
            expect(offered.story).toContain("component:badge");
            expect(offered.story).not.toContain("screen:screen-1");
            // A line about what the design doesn't have is refused.
            const wrong = yield* Effect.flip(
              designer.call(Design.edit, {
                file,
                ops: [],
                story: [
                  { screen: "screen-1", state: "nowhere", title: "Busy", look: "The spinner." },
                ],
              }),
            );
            expect(wrong).toMatchObject({ code: "SCREENS_EDIT_REJECTED" });
            // A story alone adds words to the waiting change.
            const told = answer(
              yield* designer.call(Design.edit, {
                file,
                ops: [],
                story: [
                  { screen: "help", title: "Somewhere to ask", look: "An empty page for now." },
                ],
              }),
            );
            expect(told.story).toContain("component:badge");
            expect(told.story).not.toContain("screen:help");

            const waiting = yield* quark.call(Library.wholeFile, { file });
            const proposal = waiting.proposals[0];
            const cards = proposal?.options[0]?.cards ?? [];
            expect(cards.map((card) => [card.id, card.title])).toEqual([
              ["screen:screen-1", "A greeting"],
              ["screen:help", "Somewhere to ask"],
              ["component:badge", "New: Badge"],
            ]);
            if (!proposal) throw new Error("no proposal");
            const done = yield* quark.call(Library.answer, {
              file,
              proposal: proposal.id,
              base: waiting.rev,
              proposalRev: proposal.rev,
              answers: [
                { card: "screen:screen-1", verdict: "keep", words: "Lovely." },
                { card: "screen:help", verdict: "almost", words: "Add a way back." },
                { card: "component:badge", verdict: "drop" },
              ],
            });
            // Kept went into the file; sent back still waits; dropped is gone from both.
            const after = yield* quark.call(Library.wholeFile, { file });
            const doc = JSON.parse(after.doc) as DesignFile;
            expect(JSON.stringify(doc.pages)).toContain("Hi Mira");
            expect(doc.pages.flatMap((page) => page.screens).map((s) => s.id)).not.toContain(
              "help",
            );
            expect(doc.components?.badge).toBeUndefined();
            expect(after.proposals[0]?.options[0]?.cards?.map((card) => card.id)).toEqual([
              "screen:help",
            ]);
            expect(JSON.stringify(after.proposals[0]?.options[0]?.patch)).not.toContain("badge");
            // The answer names the waiting change's own revision.
            expect(done.waiting).toBe(after.proposals[0]?.rev);
          }),
        ),
      ),
    60_000,
  );

  // Under the runner no agent Screens didn't open has a life to tell, so the words are read here.
  test("the agent is told once in sum, then each comment in a message of its own", () => {
    expect(
      toldMessages({
        note: "A warmer start",
        file: "Studio desk",
        said: [
          { title: "A greeting", verdict: "keep", words: "Lovely." },
          { title: "Somewhere to ask", verdict: "almost", words: "Add a way back." },
          { title: "New: Badge", verdict: "drop" },
        ],
      }),
    ).toEqual([
      'The person answered your waiting change "A warmer start" in Studio desk. Kept into the file: "A greeting". Dropped: "New: Badge". Sent back: "Somewhere to ask". These still wait in your change; edit them to revise. Their comments follow, one message each.',
      'On "A greeting" (Keep): Lovely.',
      'On "Somewhere to ask" (Almost): Add a way back.',
    ]);
  });

  test(
    "an agent that can't be told still leaves the answer saved, with why",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(yield* quark.agent.call(Design.create, { title: "Studio desk" }));
            const file = made.file as string;
            yield* quark.agent.call(Design.edit, {
              file,
              note: "A greeting",
              story: [{ screen: "screen-1", title: "A greeting", look: "The words at the top." }],
              ops: [
                {
                  op: "layer",
                  screen: "screen-1",
                  node: { id: "title", type: "text", text: "Hi Mira" },
                },
              ],
            });
            const waiting = yield* quark.call(Library.wholeFile, { file });
            const proposal = waiting.proposals[0];
            if (!proposal) throw new Error("no proposal");
            const done = yield* quark.call(Library.answer, {
              file,
              proposal: proposal.id,
              base: waiting.rev,
              proposalRev: proposal.rev,
              answers: [{ card: "screen:screen-1", verdict: "keep", words: "Lovely." }],
            });
            expect(done.told).toBe("failed");
            expect(done.why).toBeTruthy();
            // Nothing waits any more.
            expect(done).not.toHaveProperty("waiting");
            const after = yield* quark.call(Library.wholeFile, { file });
            expect(after.rev).toBe(done.rev);
            expect(after.doc).toContain("Hi Mira");
            expect(after.proposals).toEqual([]);
          }),
        ),
      ),
    60_000,
  );

  test(
    "resending a design the file already has, with a story, stages nothing",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder });
            const made = answer(yield* quark.agent.call(Design.create, { title: "Studio desk" }));
            const file = made.file as string;
            const ops = [
              { op: "tokens", set: { "color.retry": { type: "color", value: "#118844" } } },
            ];
            yield* quark.agent.call(Design.edit, { file, ops });
            const again = answer(
              yield* quark.agent.call(Design.edit, {
                file,
                ops,
                story: [{ screen: "screen-1", title: "A greeting", look: "The words." }],
              }),
            );
            expect(again.changed).toEqual([]);
            const after = yield* quark.call(Library.wholeFile, { file });
            expect(after.proposals).toEqual([]);
          }),
        ),
      ),
    60_000,
  );
});
