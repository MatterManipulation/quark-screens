// What a Keep takes: a partial Keep brings the proposal's journeys only
// when they are ticked, and a Keep that takes none of a proposal leaves its fix's note open.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { mergeDocs } from "../src/model/merge.js";
import { planKeep, proposalParts } from "../src/model/partial.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Feedback, Library, Notes } from "../src/service.js";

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
            const touched = yield* quark.call(Library.open, { file });
            const saved = yield* quark.call(Library.save, {
              file,
              base: touched.rev,
              doc: JSON.parse(touched.doc),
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
            const now = yield* quark.call(Library.open, { file });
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
            const edited = yield* quark.call(Library.save, {
              file,
              base: now.rev,
              doc: mine as never,
            });
            const waiting = yield* quark.call(Library.open, { file });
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
            const after = yield* quark.call(Library.open, { file });
            expect(after.proposals).toEqual([]);
            const read = answer(yield* quark.agent.call(Feedback.feedback, { file, note: note.n }));
            expect(read).not.toHaveProperty("resolved");
          }),
        ),
      ),
    60_000,
  );
});
