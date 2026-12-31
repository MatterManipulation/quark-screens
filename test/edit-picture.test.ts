// A picture of what an edit changed, with its answer, and several screens in one look. The edit
// is in before its picture is drawn, so whatever happens to the picture the answer stays true.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { answerBudget, sizeOf } from "../src/answer-budget.js";
import { changedPlan, type LookPlan, lookPlan, lookWords } from "../src/look.js";
import { boxesPage } from "../src/look-pages.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile } from "../src/model/types.js";
import type { PictureJob } from "../src/pictures.js";
import { Capture, Design } from "../src/service.js";
import { noPicture } from "../src/tools/look.js";

const folder = join(import.meta.dirname, "..");
const frame = (id: string, children: unknown[] = []) => ({ id, type: "frame", children });
const text = (id: string, words: string) => ({ id, type: "text", text: words });
const made = (ops: unknown[], from: DesignFile = blankFile("neutral")): DesignFile => {
  const result = applyOps(from, ops as Op[], { by: "agent" });
  if (!result.ok) throw new Error(result.problems[0]?.message);
  return result.file;
};
const two = made([
  { op: "screen", id: "a", name: "A", root: frame("root", [text("t", "Hi")]) },
  { op: "screen", id: "b", name: "B", root: frame("root", [text("t", "There")]) },
  { op: "state", screen: "a", id: "busy", name: "Busy" },
  { op: "state", screen: "a", id: "off", name: "Off" },
  { op: "remove_screen", id: "screen-1" },
]);
const cases = (plan: LookPlan | undefined) =>
  plan?.gone === undefined
    ? plan?.cases.map((item) => `${item.screen}${item.state ? `:${item.state}` : ""} ${item.mode}`)
    : undefined;

describe("several screens in one look", () => {
  test("a list keeps its order; all is every screen", () => {
    expect(cases(lookPlan(two, { screen: ["b", "a", "b"], mode: "dark" }))).toEqual([
      "b dark",
      "a dark",
    ]);
    expect(cases(lookPlan(two, { screen: "all", state: "all" }))).toEqual([
      "a light",
      "a:busy light",
      "a:off light",
      "b light",
    ]);
  });

  test("one that is gone is named, and a screen called all is that screen", () => {
    expect(lookPlan(two, { screen: ["a", "zz"] })).toEqual({ gone: "screen", name: "zz" });
    const called = made([{ op: "screen", id: "all", root: frame("root") }], two);
    expect(cases(lookPlan(called, { screen: "all" }))).toEqual(["all light"]);
  });

  test("all of none is a screen that isn't there", () => {
    const none = made([{ op: "remove_screen", id: "screen-1" }]);
    expect(lookPlan(none, { screen: "all" })).toEqual({ gone: "screen", name: "all" });
  });

  test("a missing reference names its screen", () => {
    const plan = lookPlan(two, { screen: "all", against: true });
    expect(plan.gone === undefined && plan.unmatched).toEqual([
      "a default/light",
      "b default/light",
    ]);
    const one = lookPlan(two, { screen: "a", against: true });
    expect(one.gone === undefined && one.unmatched).toEqual(["default/light"]);
  });

  test("problems are cut by what is sent, not by the longer report", () => {
    const report = (words: string) => ({
      cases: Array.from({ length: 24 }, (_, n) => ({
        screen: `s${n >> 1}`,
        mode: n % 2 ? "dark" : "light",
        size: "390×844",
        problems: Array.from({ length: 12 }, (_, at) => `layer-${at}: ${words}`),
      })),
    });
    const fits = lookWords(report("x".repeat(170))).problems;
    expect(fits).toHaveLength(144);
    const over = lookWords(report("x".repeat(600)));
    expect(sizeOf(over)).toBeLessThan(answerBudget);
    expect(over.problems.at(-1)).toMatch(/^\d+ more: look at fewer screens$/);
  });

  test("a picture too small for details says so", () => {
    const cases = [{ screen: "a", mode: "light", size: "390×844" }];
    expect(lookWords({ cases, scale: 0.4 }).drawn).toMatch(/^at 0.4 of its size/);
    expect(lookWords({ cases, scale: 0.8 })).not.toHaveProperty("drawn");
  });

  test("lines of boxes name their screen", () => {
    const at = { mode: "light", size: "390×844", boxes: ["t 0,0 10×10"] };
    const several = {
      cases: [
        { screen: "a", ...at },
        { screen: "b", ...at },
      ],
    };
    expect(boxesPage(several).list[1]).toBe("b default/light 390×844 · t 0,0 10×10");
  });
});

describe("what an edit's picture shows", () => {
  test("the states it changed, or all of them when it changed Default", () => {
    expect(cases(changedPlan(two, [{ screen: "a", state: "busy" }]))).toEqual([
      "a:busy light",
      "a:busy dark",
    ]);
    expect(cases(changedPlan(two, [{ screen: "a", state: "busy" }, { screen: "a" }]))).toHaveLength(
      6,
    );
  });

  test("nothing for what the edit took away", () => {
    expect(changedPlan(two, [{ screen: "zz" }])).toBeUndefined();
    expect(cases(changedPlan(two, [{ screen: "zz" }, { screen: "b" }]))).toEqual([
      "b light",
      "b dark",
    ]);
  });
});

type Looked = { layer?: string; more?: string };
type Answer = {
  rev: number;
  changed?: string[];
  proposal?: string;
  look?: string | { cases: string[]; problems: unknown; more?: string };
};
const parsed = <T>(value: unknown) => (typeof value === "string" ? JSON.parse(value) : value) as T;
const png = `iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==`;

/** Edits a new file with a quark whose window answers pictures as `window` says, if it does. */
const edits = (
  window: ((job: PictureJob) => object) | undefined,
  use: (
    edit: (input: object) => Effect.Effect<Answer, unknown>,
    seen: PictureJob[],
    look: (input: object) => Effect.Effect<Looked, unknown>,
    save: Effect.Effect<unknown, unknown>,
  ) => Effect.Effect<void, unknown>,
) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const quark = yield* runQuark({ folder });
        const seen: PictureJob[] = [];
        if (window)
          yield* Effect.forkScoped(
            Effect.gen(function* () {
              for (;;) {
                const { job } = yield* quark.read(Capture.pending);
                if (job) {
                  const read = JSON.parse(job) as PictureJob & { id: string };
                  seen.push(read);
                  yield* quark.call(Capture.done, { id: read.id, ...window(read) } as never);
                }
                yield* Effect.sleep("20 millis");
              }
            }),
          );
        const { file } = parsed<{ file: string }>(
          yield* quark.agent.call(Design.create, { title: "Shop" }),
        );
        yield* use(
          (input) =>
            quark.agent
              .call(Design.edit, { file, ...input } as never)
              .pipe(Effect.map(parsed<Answer>)),
          seen,
          (input) =>
            quark.agent
              .call(Design.look, { file, ...input } as never)
              .pipe(Effect.map(parsed<Looked>)),
          quark.agent.call(Design.saveVersion, { file, note: "Saved" }),
        );
        // Whatever became of the pictures, the edits are in the file.
        const outline = parsed<{ rev: number }>(yield* quark.agent.call(Design.outline, { file }));
        expect(outline.rev).toBeGreaterThan(1);
      }),
    ),
  );
const drawn = (job: PictureJob) => ({
  png,
  report: { cases: job.cases.map((item) => ({ ...item, size: "390×844", fonts: ["Inter"] })) },
});
const add = (id: string, state?: string) => ({
  op: "layer",
  screen: "screen-1",
  ...(state && { state }),
  node: text(id, "Hi"),
});

describe("an edit's answer with look", () => {
  test(
    "has the picture's words, for the file, for a waiting change, and for none",
    () =>
      edits(drawn, (edit, seen) =>
        Effect.gen(function* () {
          expect(yield* edit({ ops: [add("x")] })).not.toHaveProperty("look");
          expect(seen).toHaveLength(0);
          const direct = yield* edit({ ops: [add("y")], look: true });
          expect(direct.look).toMatchObject({
            cases: ["screen-1 light", "screen-1 dark"],
            problems: "none measured",
          });
          const same = yield* edit({ ops: [add("y")], look: true });
          expect(same).toMatchObject({ changed: [], look: noPicture });
          // A change that waits is drawn as it would be, not as the file is.
          const waiting = yield* edit({ ops: [add("z")], option: "Bold", look: true });
          expect(waiting.proposal).toMatch(/waiting/);
          expect(JSON.stringify(seen.at(-1)?.file)).toContain('"id":"z"');
          const back = yield* edit({ ops: [{ op: "take_back" }], look: true });
          expect(back.look).toBe(noPicture);
        }),
      ),
    60_000,
  );

  test(
    "on a hundred screens draws the first and names the rest",
    () =>
      edits(drawn, (edit, seen) =>
        Effect.gen(function* () {
          const ops = Array.from({ length: 100 }, (_, n) => ({
            op: "screen",
            id: `s${n}`,
            root: frame("root", [text("t", "Hi")]),
          }));
          const answer = yield* edit({ ops, look: true });
          expect(answer.changed).toHaveLength(100);
          const look = answer.look as { cases: string[]; more: string };
          expect(look.cases).toHaveLength(24);
          expect(look.more).toMatch(/first 24 cases.*"s12","s13".* then 64 more in turn; outline/);
          // Only what is drawn is sent to be drawn.
          const sent = seen.at(-1)?.file as DesignFile;
          expect(sent.pages[0]?.screens).toHaveLength(12);
          // A colour may show on every screen; a new one shows on none yet.
          const colour = (name: string, light: string) => ({
            op: "tokens",
            set: { [name]: { type: "color", modes: { light, dark: "#000000" } } },
          });
          const fresh = yield* edit({ ops: [colour("color.fresh", "#fe0000")], look: true });
          expect(fresh.look).toBe(noPicture);
          const all = yield* edit({ ops: [colour("color.fresh", "#00fe00")], look: true });
          expect((all.look as { cases: string[] }).cases).toHaveLength(24);
        }),
      ),
    60_000,
  );

  test(
    "draws all that changed: a state alone, or every state when more did",
    () =>
      edits(drawn, (edit) =>
        Effect.gen(function* () {
          const shown = (answer: Answer) => (answer.look as { cases: string[] }).cases;
          const chip = (words: string) => ({
            op: "component",
            id: "chip",
            root: frame("cr", [text("l", words)]),
          });
          const ink = (light: string) => ({
            op: "tokens",
            set: { "color.ink": { type: "color", modes: { light, dark: "#ffffff" } } },
          });
          const placed = { id: "i", type: "instance", of: "chip" };
          yield* edit({
            ops: [
              chip("Go"),
              ink("#111111"),
              { op: "layer", screen: "screen-1", node: placed },
              { op: "state", screen: "screen-1", id: "busy", name: "Busy" },
              { op: "screen", id: "b", root: frame("root") },
            ],
          });
          const busy = ["screen-1:busy light", "screen-1:busy dark"];
          const whole = ["screen-1 light", "screen-1 dark", ...busy];
          const alone = yield* edit({ ops: [add("x", "busy")], look: true });
          expect(shown(alone)).toEqual(busy);
          const part = yield* edit({ ops: [add("y", "busy"), chip("Stop")], look: true });
          expect(shown(part)).toEqual(whole);
          const token = yield* edit({ ops: [add("z", "busy"), ink("#222222")], look: true });
          expect(shown(token)).toEqual([...whole, "b light", "b dark"]);
          const mode = yield* edit({
            ops: [{ op: "tokens", modes: ["light", "dark", "dim"], set: {} }],
            look: true,
          });
          expect(shown(mode)).toContain("b dim");
          expect(mode.look).not.toHaveProperty("widths");
          const wide = yield* edit({
            ops: [{ op: "breakpoints", set: { desk: 1280 } }, add("v")],
            look: true,
          });
          expect((wide.look as { widths?: string }).widths).toMatch(/width: all/);
          const gone = yield* edit({
            ops: [{ op: "remove_state", screen: "screen-1", id: "busy" }],
            look: true,
          });
          expect(gone.look).toBe(noPicture);
        }),
      ),
    60_000,
  );

  test(
    "after a restore, draws what differs from the design as it was",
    () =>
      edits(drawn, (edit, _seen, _look, save) =>
        Effect.gen(function* () {
          const { rev } = yield* edit({
            ops: [
              { op: "state", screen: "screen-1", id: "busy", name: "Busy" },
              { op: "screen", id: "b", root: frame("root") },
            ],
          });
          yield* save;
          yield* edit({ ops: [add("x")] });
          const back = yield* edit({
            ops: [{ op: "restore", version: rev }, add("w", "busy")],
            look: true,
          });
          expect((back.look as { cases: string[] }).cases).toEqual([
            "screen-1 light",
            "screen-1 dark",
            "screen-1:busy light",
            "screen-1:busy dark",
          ]);
        }),
      ),
    60_000,
  );

  test(
    "says how to see the rest: other screens in all states, a crowded one bit by bit",
    () =>
      edits(drawn, (edit, _seen, look) =>
        Effect.gen(function* () {
          const states = Array.from({ length: 13 }, (_, n) => `s${n}`);
          const crowd = states.map((id) => ({ op: "state", screen: "screen-1", id, name: id }));
          const alone = yield* edit({ ops: [...crowd, add("x")], look: true });
          const more = (answer: Answer) => (answer.look as { more: string }).more;
          expect(more(alone)).toMatch(/one state, mode or width at a time: screen-1\.$/);
          expect(more(alone)).not.toContain("Next, look");
          const calm = [
            { op: "screen", id: "b", root: frame("root") },
            { op: "state", screen: "b", id: "busy", name: "Busy" },
          ];
          const both = yield* edit({ ops: [...calm, add("y")], look: true });
          expect(more(both)).toContain('look with screen: ["b"] and state: "all", mode: "all".');
          expect(more(both)).toMatch(/at a time: screen-1\.$/);
          // Followed, it draws every case of b that was left out.
          const next = yield* look({ screen: ["b"], state: "all", mode: "all" });
          expect((next as { cases?: string[] }).cases).toEqual([
            "b light",
            "b dark",
            "b:busy light",
            "b:busy dark",
          ]);
        }),
      ),
    60_000,
  );

  test(
    "says a pinned picture wasn't compared",
    () =>
      edits(drawn, (edit) =>
        Effect.gen(function* () {
          const pinned = yield* edit({
            ops: [
              { op: "asset", id: "shot", name: "shot.png", data: png },
              { op: "screen", id: "screen-1", refs: { default: "shot" } },
              add("x"),
            ],
            look: true,
          });
          expect((pinned.look as { compared?: string }).compared).toMatch(/against: true/);
        }),
      ),
    60_000,
  );

  test(
    "is still the edit's answer when the picture fails",
    () =>
      edits(
        () => ({ failed: "a picture is missing." }),
        (edit) =>
          Effect.gen(function* () {
            const answer = yield* edit({ ops: [add("x")], look: true });
            expect(answer).toMatchObject({ rev: 2, changed: ["screen-1"] });
            expect(answer.look).toMatch(/^No picture: a picture is missing\. The edit is in/);
          }),
      ),
    60_000,
  );

  test(
    "comes within its time when nothing draws, behind another picture too",
    () =>
      edits(undefined, (edit) =>
        Effect.gen(function* () {
          const from = Date.now();
          const answers = yield* Effect.all(
            [edit({ ops: [add("x")], look: true }), edit({ ops: [add("y")], look: true })],
            { concurrency: 2 },
          );
          expect(Date.now() - from).toBeLessThan(28_000);
          expect(answers.map((answer) => answer.rev).sort()).toEqual([2, 3]);
          for (const { look } of answers)
            expect(look).toMatch(/^No picture: it took longer than 20 seconds\. The edit is in/);
        }),
      ),
    60_000,
  );
});

test(
  "a look at several screens names those without the layer, and those left out",
  () =>
    edits(
      (job) => ({
        png,
        report: {
          cases: job.cases.map((item) => ({
            ...item,
            size: "390×844",
            ...(item.screen !== "s0" && { uncropped: true as const }),
          })),
        },
      }),
      (edit, _seen, look) =>
        Effect.gen(function* () {
          const ops = Array.from({ length: 30 }, (_, n) => ({
            op: "screen",
            id: `s${n}`,
            root: frame("root", [text("t", "Hi")]),
          }));
          yield* edit({ ops: [...ops, { op: "layer", screen: "s0", node: text("only", "Hi") }] });
          const some = yield* look({ screen: ["s0", "s1"], layer: "only" });
          expect(some.layer).toMatch(/isn't in s1\. /);
          const all = yield* look({ screen: "all" });
          expect(all.more).toMatch(/first 24 cases.*"s23","s24"/);
        }),
    ),
  60_000,
);
