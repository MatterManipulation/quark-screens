// `look against` pages its facts: the first answer carries the picture, each case's verdict,
// counts and worst layers; a cursor page carries every fact alone.
import { Call, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect, test } from "vitest";
import { answerBudget, sizeOf } from "../src/answer-budget.js";
import { factsPage, firstPage } from "../src/look-pages.js";
import type { DesignFile } from "../src/model/types.js";
import { makePictures, type PictureJob } from "../src/pictures.js";
import type { Core } from "../src/tools/core.js";
import { designLook } from "../src/tools/look.js";
import { captureScale } from "../ui/art/capture.js";

const doc = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "desk",
          name: "Studio desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [] },
        },
      ],
    },
  ],
} as unknown as DesignFile;

/** Enough facts that they take more than one page. */
const facts = Array.from({ length: 400 }, (_, index) => ({
  status: index < 12 ? "moved" : "same",
  words: `row-${index + 1} · ${index < 12 ? "moved: reference 3 px lower" : "same"} · ΔE 2.4 · similarity 0.99 · in Mira's plant list row · x 0–390, y ${index * 2}–${index * 2 + 20}`,
}));

const report = {
  cases: [
    {
      screen: "desk",
      mode: "light",
      size: "390×844",
      diff: {
        verdict: "differs",
        tolerance: 1,
        mismatch: 3.2,
        counts: { moved: 12, same: 388 },
        facts,
        leftovers: ["x 10–380, y 600–601 · in card · only in the reference"],
      },
    },
  ],
};

function core(): Core {
  return {
    db: { assetsDir: "/tmp/none" },
    pictures: { draw: () => Effect.succeed({ png: "AAAA", report }) },
    resolve: () => Effect.succeed({}),
    optionView: () => Effect.succeed({ doc }),
  } as unknown as Core;
}

async function look(input: Record<string, unknown>) {
  const attached: unknown[] = [];
  const call = {
    attach: (...parts: readonly unknown[]) => Effect.sync(() => void attached.push(...parts)),
    id: "call",
    caller: { kind: "agent" },
    agent: undefined,
    ownAgent: undefined,
  };
  const run = designLook(core()).look({
    file: "desk",
    screen: "desk",
    against: true,
    ...input,
  } as never);
  const answer = await Effect.runPromise(
    Effect.provideService(run as Effect.Effect<unknown, unknown, Call>, Call, call as never),
  );
  return { answer: answer as Record<string, unknown>, attached };
}

describe("paging look's facts", () => {
  test("the first page has the picture, the verdict, counts and the worst 10", async () => {
    const { answer, attached } = await look({});
    expect(attached).toHaveLength(1);
    const diff = (answer.cases as { diff: Record<string, unknown> }[])[0]?.diff;
    expect(diff?.verdict).toBe("differs");
    expect(diff?.layers).toBe("400 layers: 12 moved, 388 same");
    expect(diff?.worst).toHaveLength(10);
    expect(String((diff?.worst as string[] | undefined)?.[0])).toContain("row-1 · moved");
    expect(diff?.leftovers).toEqual(["x 10–380, y 600–601 · in card · only in the reference"]);
    // 12 moved and 1 leftover say something; the first page names 10 and the leftover, and
    // its cursor picks up after them.
    expect(answer.facts).toBe(
      "2 more facts (every layer, worst first); look again with the same arguments and cursor 11.",
    );
    expect(answer.cursor).toBe(11);
  });

  test("a cursor past the end says how many there are; without against it says what to add", async () => {
    const past = await look({ cursor: 5000 });
    expect(past.answer.facts).toEqual({
      list: [],
      more: "No facts from 5000: there are 401, from cursor 0.",
    });
    const bare = await look({ cursor: 0, against: false });
    expect(bare.attached).toEqual([]);
    expect(bare.answer).toEqual({
      facts: "cursor pages facts against a reference: add against: true.",
    });
  });

  test("the first page's cursor resumes after what it showed, inside the budget", async () => {
    const first = await look({});
    const { answer, attached } = await look({ cursor: first.answer.cursor });
    expect(attached).toEqual([]);
    expect(Object.keys(answer)).toEqual(["facts"]);
    const page = answer.facts as { list: string[]; cursor: number };
    // Rows 11 and 12 are the moved ones not named yet; then every layer alike.
    expect(page.list[0]).toContain("row-11 · moved");
    expect(page.list[1]).toContain("row-12 · moved");
    expect(page.list[2]).toContain("row-13 · same");
    expect(page.list.join(" ")).not.toContain("row-1 ·");
    expect(sizeOf(answer)).toBeLessThanOrEqual(answerBudget);
    // The other 390 fit in this page: 401 facts and leftovers, 11 shown first.
    expect(page.list).toHaveLength(390);
    expect(page.cursor).toBeUndefined();
  });

  test("24 cases with long names and many problems keep the whole answer in budget", () => {
    const id = (j: number) =>
      `workspace-member-access-registration-dialog-${j}/personal-email-invitation-warning`;
    const many = {
      cases: Array.from({ length: 24 }, (_, i) => ({
        screen: "studio-desk",
        state: `members-${Math.floor(i / 2)}`,
        mode: i % 2 ? "light" : "dark",
        problems: Array.from({ length: 12 }, (_, j) => `${id(j)}: contrast 2.4:1 (needs 4.5:1)`),
        diff: {
          ...report.cases[0]?.diff,
          facts: Array.from({ length: 200 }, (_, j) => ({
            status: "redrawn",
            words: `${id(j)} · redrawn: drawn differently · similarity 0.97 · x 30–240, y 15–75`,
          })),
        },
      })),
    } as never as Parameters<typeof firstPage>[0];
    const first = firstPage(many);
    expect(sizeOf(first.page)).toBeLessThanOrEqual(answerBudget - 2 * 1024);
    const next = factsPage(many, first.cursor);
    expect(sizeOf(next)).toBeLessThanOrEqual(answerBudget);
    expect(next?.list[0]).toBeDefined();
    // What the first page showed isn't listed again.
    const shown = (first.page.cases ?? []).flatMap(
      (item) => (item as { diff?: { worst?: string[] } }).diff?.worst ?? [],
    );
    for (const words of shown) expect(next?.list.some((line) => line.endsWith(words))).toBe(false);
  });

  test("cursor serves the next page from the cached report for the same rev and args", async () => {
    let draws = 0;
    let rev = 1;
    let proposalRev: number | undefined;
    const tools = designLook({
      db: { assetsDir: "/tmp/none" },
      pictures: {
        draw: () => {
          draws += 1;
          return Effect.succeed({ png: new Uint8Array([137, 80, 78, 71]), report });
        },
      },
      resolve: () => Effect.succeed({ row: { id: "desk", rev } }),
      optionView: () =>
        Effect.succeed({
          doc,
          ...(proposalRev !== undefined && { proposal: { id: "prop-1", rev: proposalRev } }),
        }),
    } as unknown as Core);
    const call = {
      attach: () => Effect.void,
      id: "call",
      caller: { kind: "agent" },
      agent: undefined,
      ownAgent: undefined,
    };
    const run = (input: Record<string, unknown>) =>
      Effect.provideService(
        tools.look({
          file: "desk",
          screen: "desk",
          against: true,
          ...input,
        } as never) as Effect.Effect<Record<string, unknown>, unknown, Call>,
        Call,
        call as never,
      );

    await Effect.runPromise(
      Effect.gen(function* () {
        const first = yield* run({});
        expect(draws).toBe(1);
        const second = yield* run({ cursor: first.cursor });
        expect(draws).toBe(1);
        expect((second.facts as { list: string[] }).list[0]).toContain("row-11 · moved");

        // A new file rev invalidates the cached facts.
        rev = 2;
        yield* run({ cursor: first.cursor });
        expect(draws).toBe(2);

        // A new proposal rev invalidates them too.
        proposalRev = 1;
        yield* run({ cursor: first.cursor });
        expect(draws).toBe(3);
        yield* run({ cursor: first.cursor });
        expect(draws).toBe(3);
        proposalRev = 2;
        yield* run({ cursor: first.cursor });
        expect(draws).toBe(4);

        // Different comparison arguments miss the cache.
        yield* run({ cursor: first.cursor, tolerance: 2 });
        expect(draws).toBe(5);

        // After the short TTL, a cursor page draws again.
        yield* TestClock.adjust("3 minutes");
        yield* run({ cursor: first.cursor, tolerance: 2 });
        expect(draws).toBe(6);
      }).pipe(Effect.provide(TestClock.layer())),
    );
  });
});

describe("look picture scale budget", () => {
  const docWithComponent = {
    ...doc,
    components: {
      btn: {
        name: "Button",
        root: { id: "root", type: "frame", w: 160, h: 48, children: [] },
      },
    },
    journeys: [
      {
        id: "j1",
        name: "Check",
        from: { screen: "desk" },
        steps: [{ press: "missing" }],
      },
    ],
  } as unknown as DesignFile;

  function captureJobs() {
    const jobs: PictureJob[] = [];
    const tools = designLook({
      db: { assetsDir: "/tmp/none" },
      pictures: {
        draw: (job: PictureJob) => {
          jobs.push(job);
          return Effect.succeed({ png: new Uint8Array([137, 80, 78, 71]), report: { cases: [] } });
        },
      },
      resolve: () => Effect.succeed({ row: { id: "desk", rev: 1 } }),
      optionView: () => Effect.succeed({ doc: docWithComponent }),
    } as unknown as Core);
    const call = {
      attach: () => Effect.void,
      id: "call",
      caller: { kind: "agent" },
      agent: undefined,
      ownAgent: undefined,
    };
    const lookWith = (input: Record<string, unknown>) =>
      Effect.runPromise(
        Effect.provideService(
          tools.look({ file: "desk", ...input } as never) as Effect.Effect<unknown, unknown, Call>,
          Call,
          call as never,
        ),
      );
    const replayWith = (input: Record<string, unknown>) =>
      Effect.runPromise(
        Effect.provideService(
          tools.replay({ file: "desk", ...input } as never) as Effect.Effect<
            unknown,
            unknown,
            Call
          >,
          Call,
          call as never,
        ),
      );
    return { jobs, lookWith, replayWith };
  }

  const px = (w: number, h: number, job: PictureJob) => {
    const s = captureScale(w, h, job);
    return [Math.ceil(w * s), Math.ceil(h * s)];
  };

  test("whole screen and grids cap at 1× within 1.6M px; layer crops keep 2×; detail restores 4M", async () => {
    const { jobs, lookWith, replayWith } = captureJobs();

    // 1. Whole screen (and grids): maxScale 1, maxPixels 1.6M.
    await lookWith({ screen: "desk" });
    const whole = jobs.at(-1) as PictureJob;
    expect(whole.maxScale).toBe(1);
    expect(whole.maxPixels).toBe(1_600_000);
    expect(px(1440, 900, whole)).toEqual([1440, 900]);
    expect(px(390, 844, whole)).toEqual([390, 844]);
    expect(px(2904, 928, whole)).toEqual([2238, 716]);
    expect(px(1440, 2000, whole)).toEqual([1074, 1491]);

    // Component grid without explicit `layer` uses the same 1× / 1.6M grid budget.
    await lookWith({ component: "btn", state: "all" });
    const comp = jobs.at(-1) as PictureJob;
    expect(comp.maxScale).toBe(1);
    expect(comp.maxPixels).toBe(1_600_000);

    // 2. Cropped to one `layer`: up to 2× inside 1.6M px.
    await lookWith({ screen: "desk", layer: "root" });
    const crop = jobs.at(-1) as PictureJob;
    expect(crop.maxScale).toBe(2);
    expect(crop.maxPixels).toBe(1_600_000);
    expect(px(400, 60, crop)).toEqual([800, 120]);
    expect(px(1200, 800, crop)).toEqual([1550, 1033]);

    // 3. `detail: true`: restores the 2× / 4M fit.
    await lookWith({ screen: "desk", detail: true });
    const detailed = jobs.at(-1) as PictureJob;
    expect(detailed.maxScale).toBeUndefined();
    expect(detailed.maxPixels).toBeUndefined();
    expect(px(1440, 900, detailed)).toEqual([2530, 1582]);

    // Exported stills (explicit `scale`) and `replay` pictures stay unchanged.
    expect(px(1440, 900, { ...detailed, scale: 2 })).toEqual([2880, 1800]);
    expect(px(1440, 900, { ...detailed, scale: 1 })).toEqual([1440, 900]);
    await replayWith({ journey: "j1", picture: true });
    const replayed = jobs.at(-1) as PictureJob;
    expect(replayed.maxScale).toBeUndefined();
    expect(replayed.maxPixels).toBeUndefined();
    expect(px(1440, 900, replayed)).toEqual([2530, 1582]);
  });
});

describe("picture lane timeouts", () => {
  const pngBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString("base64");
  const sampleJob: PictureJob = { file: doc, cases: [], assets: "/tmp/none" };
  const memoryState = Layer.succeed(State, {
    memory: (ref: unknown, initial: unknown) =>
      Effect.gen(function* () {
        const value = yield* Ref.make(initial);
        return {
          ref,
          get: Ref.get(value),
          set: (next: unknown) => Ref.set(value, next),
        } as never;
      }),
    stored: () => Effect.die("unused"),
  } as never);

  const pendingId = (pending: { readonly get: Effect.Effect<{ readonly job?: string }> }) =>
    Effect.map(pending.get, (state) =>
      state.job ? (JSON.parse(state.job) as { id: string }).id : undefined,
    );

  test("the second draw does not fail for the first draw's time in the lane", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const pictures = yield* makePictures;
          const first = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;
          const firstId = yield* pendingId(pictures.pending);
          expect(firstId).toBeDefined();

          // Second draw arrives immediately and waits in line.
          const second = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;

          // First draw takes 15 s (under its 20 s drawing limit).
          yield* TestClock.adjust("15 seconds");
          yield* pictures.done({ id: firstId as string, png: pngBase64, report: {} });
          expect((yield* Fiber.join(first)).png.length).toBeGreaterThan(0);

          // Now the second draw owns the lane and gets its own full 20 s.
          yield* Effect.yieldNow;
          const secondId = yield* pendingId(pictures.pending);
          expect(secondId).toBeDefined();
          expect(secondId).not.toBe(firstId);

          // Second draw also takes 15 s (30 s wall time since it asked) and succeeds.
          yield* TestClock.adjust("15 seconds");
          yield* pictures.done({ id: secondId as string, png: pngBase64, report: {} });
          expect((yield* Fiber.join(second)).png.length).toBeGreaterThan(0);
        }),
      ).pipe(Effect.provide(Layer.merge(memoryState, TestClock.layer()))),
    );
  });

  test("a draw that waits past 35 seconds fails as busy without breaking the lane", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const pictures = yield* makePictures;
          // Two 18-second draws ahead of the third keep the lane busy past 35 seconds.
          const ahead = yield* Effect.forEach(Array.from({ length: 2 }), () =>
            Effect.forkScoped(pictures.draw(sampleJob)),
          );
          const third = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;

          for (const fiber of ahead) {
            const id = yield* pendingId(pictures.pending);
            expect(id).toBeDefined();
            yield* TestClock.adjust("18 seconds");
            yield* pictures.done({ id: id as string, png: pngBase64, report: {} });
            yield* Fiber.join(fiber);
            yield* Effect.yieldNow;
          }

          // Third waited 2 × 18 = 36 s (> 35 s) and failed with the busy message.
          const failed = yield* Effect.flip(Fiber.join(third));
          expect(failed._tag).toBe("SCREENS_PICTURE_FAILED");
          expect(failed.reason).toBe("it waited 35 seconds behind other pictures. Ask again.");
          expect(failed.message).toBe(
            "Screens couldn't draw that picture: it waited 35 seconds behind other pictures. Ask again.",
          );

          // The lane is still healthy for the next draw.
          const next = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;
          const nextId = yield* pendingId(pictures.pending);
          expect(nextId).toBeDefined();
          yield* pictures.done({ id: nextId as string, png: pngBase64, report: {} });
          expect((yield* Fiber.join(next)).png.length).toBeGreaterThan(0);
        }),
      ).pipe(Effect.provide(Layer.merge(memoryState, TestClock.layer()))),
    );
  });

  test("a slow draw itself still fails at 20 seconds and frees the lane for the next draw", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const pictures = yield* makePictures;
          const slow = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;
          const slowId = yield* pendingId(pictures.pending);
          expect(slowId).toBeDefined();

          const next = yield* Effect.forkScoped(pictures.draw(sampleJob));
          yield* Effect.yieldNow;

          yield* TestClock.adjust("20 seconds");
          const failed = yield* Effect.flip(Fiber.join(slow));
          expect(failed._tag).toBe("SCREENS_PICTURE_FAILED");
          expect(failed.reason).toBe("it took longer than 20 seconds.");

          yield* Effect.yieldNow;
          const nextId = yield* pendingId(pictures.pending);
          expect(nextId).toBeDefined();
          expect(nextId).not.toBe(slowId);
          yield* pictures.done({ id: nextId as string, png: pngBase64, report: {} });
          expect((yield* Fiber.join(next)).png.length).toBeGreaterThan(0);
        }),
      ).pipe(Effect.provide(Layer.merge(memoryState, TestClock.layer()))),
    );
  });
});
