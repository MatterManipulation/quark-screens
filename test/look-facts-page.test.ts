// `look against` pages its facts: the first answer carries the picture, each case's verdict,
// counts and worst layers; a cursor page carries every fact alone.
import { Call, State } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect, test, vi } from "vitest";
import { answerBudget, sizeOf } from "../src/answer-budget.js";
import { componentBoxes } from "../src/look.js";
import { boxesPage, boxWords, factsPage, firstPage } from "../src/look-pages.js";
import type { DesignFile } from "../src/model/types.js";
import { makePictures, type PictureJob } from "../src/pictures.js";
import type { Core } from "../src/tools/core.js";
import { designLook } from "../src/tools/look.js";
import { captureScale } from "../ui/art/capture.js";
import { compare, sheetLayout } from "../ui/art/compare.js";

// Node has no Worker: the same work, in this thread.
vi.mock("../ui/art/measured-host.js", async () => ({
  measuredApart: (await import("../ui/art/measured.js")).measured,
}));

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
    resolve: () => Effect.succeed({ row: { id: "desk", rev: 1 } }),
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
    expect(Object.keys(answer)).toEqual(["rev", "facts"]);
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

describe("look's drawn boxes without a reference", () => {
  test("boxes lists each layer's drawn box, paged, and asks the window to read them", async () => {
    const jobs: PictureJob[] = [];
    const boxes = Array.from({ length: 3000 }, (_, n) =>
      boxWords({ id: `row-${n}`, x: 0, y: n * 20, w: 390, h: 20 }),
    );
    const drawnReport = { cases: [{ screen: "desk", mode: "light", size: "390×844", boxes }] };
    const tools = designLook({
      db: { assetsDir: "/tmp/none" },
      pictures: {
        draw: (job: PictureJob) => {
          jobs.push(job);
          return Effect.succeed({ png: new Uint8Array([137, 80, 78, 71]), report: drawnReport });
        },
      },
      resolve: () => Effect.succeed({ row: { id: "desk", rev: 1 } }),
      optionView: () => Effect.succeed({ doc }),
    } as unknown as Core);
    const call = { attach: () => Effect.void, id: "call", caller: { kind: "agent" } };
    const run = (input: Record<string, unknown>) =>
      Effect.runPromise(
        Effect.provideService(
          tools.look({
            file: "desk",
            screen: "desk",
            boxes: true,
            ...input,
          } as never) as Effect.Effect<Record<string, unknown>, unknown, Call>,
          Call,
          call as never,
        ),
      );
    const first = await run({});
    expect(first.rev).toBe(1);
    expect(jobs[0]?.drawn).toBe(true);
    const page = first.boxes as { list: string[]; more?: string; cursor?: number };
    expect(page.list[0]).toBe("row-0 0,0 390×20");
    expect((first.cases as Record<string, unknown>[])[0]?.boxes).toBeUndefined();
    expect(sizeOf(first)).toBeLessThanOrEqual(answerBudget);
    expect(page.more).toMatch(/cursor \d+/);
    const second = await run({ cursor: page.cursor });
    expect(second.rev).toBe(1);
    expect(jobs).toHaveLength(1);
    expect((second.boxes as { list: string[] }).list[0]).toBe(
      `row-${page.cursor} 0,${(page.cursor ?? 0) * 20} 390×20`,
    );
  });
});

test("box lists take none of the first page's room, so a measured problem stays", () => {
  const boxes = Array.from({ length: 400 }, (_, n) =>
    boxWords({ id: `row-${n}`, x: 0, y: n * 20, w: 390, h: 20 }),
  );
  const problem = "title: contrast 2.1:1 is under 4.5:1";
  const four = {
    cases: ["a", "b", "c", "d"].map((state) => ({
      screen: "desk",
      state,
      mode: "light",
      size: "390×844",
      problems: [problem],
      boxes,
    })),
  };
  const first = firstPage(four);
  expect(first.page.cases.every((item) => item.problems?.[0] === problem)).toBe(true);
});

test("a component's box lines name its layers as layer takes them", () => {
  const sheet = {
    cases: [
      {
        screen: "component-sheet",
        mode: "light",
        size: "200×88",
        boxes: ["sheet 0,0 200×88", "component 24,24 152×40", "component/title 36,34 80×20"],
      },
    ],
  };
  expect(componentBoxes(sheet, "badge").cases?.[0]?.boxes).toEqual([
    "badge 24,24 152×40",
    "title 36,34 80×20",
  ]);
});

test("box lines from several cases name the case, its size too", () => {
  const two = {
    cases: [
      { screen: "desk", mode: "light", size: "390×844", boxes: ["title 16,80 120×20"] },
      { screen: "desk", mode: "light", size: "768×844", boxes: ["title 16,80 360×20"] },
    ],
  };
  expect(boxesPage(two).list).toEqual([
    "default/light 390×844 · title 16,80 120×20",
    "default/light 768×844 · title 16,80 360×20",
  ]);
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

  const px = (w: number, h: number, job: PictureJob, cropped = false) => {
    const s = captureScale(w, h, job, cropped);
    return [Math.ceil(w * s), Math.ceil(h * s)];
  };

  test("whole screen and grids cap at 1× within 1.6M px; layer crops keep 2×; detail restores 4M", async () => {
    const { jobs, lookWith, replayWith } = captureJobs();

    // 1. Whole screen (and grids): maxScale 1, maxPixels 1.6M.
    await lookWith({ screen: "desk" });
    const whole = jobs.at(-1) as PictureJob;
    expect(whole.maxScale).toBe(1);
    expect(whole.cropScale).toBeUndefined();
    expect(whole.maxPixels).toBe(1_600_000);
    expect(px(1440, 900, whole)).toEqual([1440, 900]);
    expect(px(390, 844, whole)).toEqual([390, 844]);
    expect(px(2904, 928, whole)).toEqual([2238, 716]);
    expect(px(1440, 2000, whole)).toEqual([1074, 1491]);

    // Component grid without explicit `layer` uses the same 1× / 1.6M grid budget even when cropped to sheet.
    await lookWith({ component: "btn", state: "all" });
    const comp = jobs.at(-1) as PictureJob;
    expect(comp.maxScale).toBe(1);
    expect(comp.cropScale).toBeUndefined();
    expect(comp.maxPixels).toBe(1_600_000);
    expect(px(390, 844, comp, true)).toEqual([390, 844]);

    // 2. Cropped to one `layer`: up to 2× when the layer matched, whole-screen 1× when it missed.
    await lookWith({ screen: "desk", layer: "root" });
    const crop = jobs.at(-1) as PictureJob;
    expect(crop.maxScale).toBe(1);
    expect(crop.cropScale).toBe(2);
    expect(crop.maxPixels).toBe(1_600_000);
    expect(px(400, 60, crop, true)).toEqual([800, 120]);
    expect(px(1200, 800, crop, true)).toEqual([1550, 1033]);
    expect(px(390, 844, crop, false)).toEqual([390, 844]);

    // 3. `detail: true`: restores the 2× / 4M fit.
    await lookWith({ screen: "desk", detail: true });
    const detailed = jobs.at(-1) as PictureJob;
    expect(detailed.maxScale).toBeUndefined();
    expect(detailed.cropScale).toBeUndefined();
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

  test("missing layer crop tells the agent and strips the internal uncropped flag", async () => {
    let casesOut: Record<string, unknown>[] = [];
    const tools = designLook({
      db: { assetsDir: "/tmp/none" },
      pictures: {
        draw: () =>
          Effect.succeed({
            png: new Uint8Array([137, 80, 78, 71]),
            report: { cases: casesOut },
          }),
      },
      resolve: () => Effect.succeed({ row: { id: "desk", rev: 1 } }),
      optionView: () => Effect.succeed({ doc }),
    } as unknown as Core);
    const call = {
      attach: () => Effect.void,
      id: "call",
      caller: { kind: "agent" },
      agent: undefined,
      ownAgent: undefined,
    };
    const run = (input: Record<string, unknown>) =>
      Effect.runPromise(
        Effect.provideService(
          tools.look({ file: "desk", screen: "desk", ...input } as never) as Effect.Effect<
            Record<string, unknown>,
            unknown,
            Call
          >,
          Call,
          call as never,
        ),
      );

    // Single case missed: names the layer and says the whole screen is shown.
    casesOut = [{ screen: "desk", mode: "light", size: "390×844", uncropped: true }];
    const one = await run({ layer: "menu" });
    expect(one.layer).toBe("Layer menu isn't in this state. Showing the whole screen.");
    expect((one.cases as Record<string, unknown>[])[0]?.uncropped).toBeUndefined();

    // Multiple cases where only one state missed: names that state.
    casesOut = [
      { screen: "desk", mode: "light", size: "390×844", uncropped: true },
      { screen: "desk", state: "open", mode: "light", size: "390×844" },
    ];
    const some = await run({ layer: "menu" });
    expect(some.layer).toBe("Layer menu isn't in default. Showing the whole screen there.");

    // Matched crop: no layer note.
    casesOut = [{ screen: "desk", mode: "light", size: "390×844" }];
    const hit = await run({ layer: "root" });
    expect(hit.layer).toBeUndefined();
  });

  test("comparison sheet obeys the 1.6M budget by default and keeps identical facts with detail", async () => {
    const sheetPx = (w: number, h: number, budget?: number) => {
      const s = sheetLayout(w, h, budget);
      return [Math.round(s.totalW * s.k), Math.round(s.totalH * s.k)];
    };
    // 1440×900 stacked comparison: 905×1767 (~1.6M px) by default, 1440×2810 with detail.
    expect(sheetPx(1440, 900, 1_600_000)).toEqual([905, 1767]);
    expect(sheetPx(1440, 900)).toEqual([1440, 2810]);
    // 390×844 portrait 3-up comparison: 1487×1076 (~1.6M px) by default, 1600×1158 with detail.
    expect(sheetPx(390, 844, 1_600_000)).toEqual([1487, 1076]);
    expect(sheetPx(390, 844)).toEqual([1600, 1158]);

    // End-to-end compare(): identical report with and without maxPixels, smaller canvas without detail.
    const W = 120;
    const H = 80;
    const makePixels = (cardX: number) => {
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const inCard = x >= cardX && x < cardX + 40 && y >= 10 && y < 40;
          const rgb = inCard ? [60, 90, 180] : [245, 245, 248];
          data.set([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, 255], (y * W + x) * 4);
        }
      return data;
    };
    const oursPixels = makePixels(10);
    const refPixels = makePixels(14);
    type FakeSource = { width: number; height: number; _pixels?: Uint8ClampedArray };
    const prevDoc = globalThis.document;
    const prevImageData = globalThis.ImageData;
    const prevFetch = globalThis.fetch;
    const prevBitmap = globalThis.createImageBitmap;
    try {
      class FakeImageData {
        readonly data: Uint8ClampedArray;
        readonly width: number;
        readonly height: number;
        constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
          if (typeof a === "number") {
            this.width = a;
            this.height = b;
            this.data = new Uint8ClampedArray(a * b * 4);
          } else {
            this.data = a;
            this.width = b;
            this.height = c ?? a.length / (4 * b);
          }
        }
      }
      const makeCanvas = () => {
        const canvas: FakeSource & { getContext: () => unknown } = {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            globalAlpha: 1,
            font: "",
            textBaseline: "top",
            fillRect() {},
            strokeRect() {},
            fillText() {},
            beginPath() {},
            rect() {},
            clip() {},
            moveTo() {},
            lineTo() {},
            stroke() {},
            save() {},
            restore() {},
            scale() {},
            measureText: (t: string) => ({ width: t.length * 6 }),
            putImageData(img: { data: Uint8ClampedArray }) {
              canvas._pixels = new Uint8ClampedArray(img.data);
            },
            drawImage(source: FakeSource) {
              if (source._pixels) canvas._pixels = new Uint8ClampedArray(source._pixels);
            },
            getImageData: (_x: number, _y: number, w: number, h: number) =>
              new FakeImageData(canvas._pixels ?? new Uint8ClampedArray(w * h * 4), w, h),
          }),
        };
        return canvas;
      };
      Object.assign(globalThis, {
        document: { createElement: () => makeCanvas() },
        ImageData: FakeImageData,
        fetch: async () => ({ ok: true, blob: async () => new Blob([new Uint8Array(8)]) }),
        createImageBitmap: async () => ({
          width: W,
          height: H,
          _pixels: refPixels,
          close() {},
        }),
      });
      const ours = { width: W, height: H, _pixels: oursPixels } as unknown as HTMLCanvasElement;
      const refFile = {
        ...doc,
        assets: { ref1: { name: "ref.png", type: "image/png", w: W, h: H, bytes: 8 } },
      } as unknown as DesignFile;
      const baseJob = {
        ours,
        shown: ours,
        assetsDir: "/tmp/none",
        asset: "ref1",
        file: refFile,
        layers: [{ id: "card", x: 10, y: 10, w: 40, h: 30, kind: "shape" as const }],
        tolerance: 1,
        signal: new AbortController().signal,
      };
      const withDetail = await compare(baseJob);
      const budgeted = await compare({ ...baseJob, maxPixels: 20_000 });
      expect(withDetail).toBeDefined();
      expect(budgeted).toBeDefined();
      expect(budgeted?.report).toEqual(withDetail?.report);
      expect(budgeted?.report.verdict).toBe("differs");
      expect((budgeted?.canvas.width ?? 0) * (budgeted?.canvas.height ?? 0)).toBeLessThanOrEqual(
        21_000,
      );
      expect((budgeted?.canvas.width ?? 0) * (budgeted?.canvas.height ?? 0)).toBeLessThan(
        (withDetail?.canvas.width ?? 0) * (withDetail?.canvas.height ?? 0),
      );
    } finally {
      Object.assign(globalThis, {
        document: prevDoc,
        ImageData: prevImageData,
        fetch: prevFetch,
        createImageBitmap: prevBitmap,
      });
    }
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
