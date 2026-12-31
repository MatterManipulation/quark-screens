// What an edit says it changed: read from the design before and after it, so it holds whatever
// the ops were, and names each part once.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { answerBudget, sizeOf } from "../src/answer-budget.js";
import { changes } from "../src/changes.js";
import { atMost, differences } from "../src/differences.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { snapshotLibrary } from "../src/model/libraries.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const folder = join(import.meta.dirname, "..");
const text = (id: string, words: string) => ({ id, type: "text", text: words });
const frame = (id: string, children: unknown[] = []) => ({ id, type: "frame", children });
const layer = (screen: string, node: object, state?: string) => ({
  op: "layer",
  screen,
  node,
  ...(state && { state }),
});
const made = (from: DesignFile, ops: unknown[]): DesignFile => {
  const result = applyOps(from, ops as Op[], { by: "agent" });
  if (!result.ok) throw new Error(result.problems[0]?.message);
  return result.file;
};
const says = (before: DesignFile, ops: unknown[]) => {
  const after = made(before, ops);
  return Object.fromEntries(differences(before, after, changes(before, after)));
};
const design = made(blankFile("neutral"), [
  { op: "breakpoints", set: { desk: 1280 } },
  { op: "component", id: "chip", root: frame("cr", [text("label", "Go")]) },
  { op: "component", id: "card", root: frame("kr", [{ id: "c", type: "instance", of: "chip" }]) },
  { op: "screen", id: "a", name: "A", root: frame("root", [text("t", "Hi"), frame("go")]) },
  { op: "screen", id: "b", name: "B", root: frame("root", [text("t", "There")]) },
  { op: "screen", id: "k", root: frame("root", [{ id: "i", type: "instance", of: "card" }]) },
  { op: "state", screen: "a", id: "busy", name: "Busy" },
  { op: "state", screen: "k", id: "busy", name: "Busy" },
  { op: "data", id: "plants", samples: { one: [{ name: "Fern" }], two: [{ name: "Ivy" }] } },
  { op: "link", from: { screen: "a", layer: "go" }, to: { screen: "b" } },
  { op: "remove_screen", id: "screen-1" },
]);

describe("what differs", () => {
  test("screens: Default, only a state, one new, one gone", () => {
    expect(says(design, [layer("a", text("n", "New"))])).toEqual({ changed: ["a"] });
    expect(says(design, [layer("a", text("n", "New"), "busy")])).toEqual({ changed: ["a:busy"] });
    const two = [
      { op: "screen", id: "c", root: frame("root") },
      { op: "remove_screen", id: "b" },
    ];
    expect(says(made(design, [{ op: "unlink", from: { screen: "a", layer: "go" } }]), two)).toEqual(
      { changed: ["c (new)", "b (removed)"] },
    );
  });

  test("a state taken away, and one added and taken away in the same batch", () => {
    const gone = { op: "remove_state", screen: "a", id: "busy" };
    expect(says(design, [gone])).toEqual({ changed: ["a:busy (removed)"] });
    const added = { op: "state", screen: "b", id: "off", name: "Off" };
    const back = { op: "remove_state", screen: "b", id: "off" };
    expect(says(design, [added, layer("b", text("n", "New"), "off"), back])).toEqual({});
  });

  test("a component, with the screens it draws at any depth, whatever else changed on them", () => {
    const chip = { op: "component", id: "chip", root: frame("cr", [text("label", "Stop")]) };
    expect(says(design, [chip])).toEqual({ changed: ["k"], components: ["chip"] });
    expect(says(design, [chip, layer("k", text("n", "New"), "busy")]).changed).toEqual(["k"]);
  });

  test("links by where they start, and every other part by name", () => {
    const from = { screen: "a", layer: "go" };
    expect(says(design, [{ op: "link", from, to: "back" }])).toEqual({ links: ["a/go"] });
    const event = { op: "link", from: { screen: "b" }, on: "event", event: "Read", to: null };
    expect(says(design, [{ op: "unlink", from }, event])).toEqual({
      links: ["a/go (removed)", "b · event · Read (new)"],
    });
    expect(says(design, [{ op: "breakpoints", set: { desk: null } }])).toEqual({
      breakpoints: ["desk (removed)"],
    });
    const samples = { one: [{ name: "Fern" }] };
    expect(says(design, [{ op: "data", id: "plants", samples }])).toEqual({ data: ["plants"] });
    const steps = [{ expect: { screen: "a" } }];
    const journey = { op: "journey", id: "walk", name: "Walk", from: { screen: "a" }, steps };
    expect(says(design, [journey])).toEqual({ journeys: ["walk (new)"] });
    expect(says(design, [{ op: "start", screen: "b" }]).also).toEqual(["start"]);
    const promise = {
      id: "shown",
      says: "Shown",
      scope: { screen: "a" },
      expect: { layer: "t", visible: true },
    };
    expect(says(design, [{ op: "check", ...promise }])).toEqual({ checks: ["shown (new)"] });
    expect(says(design, [{ op: "brief", tone: "Quiet" }]).also).toEqual(["brief"]);
    const modes = { op: "tokens", modes: ["light", "dark", "dim"], set: {} };
    expect(says(design, [modes]).also).toEqual(["modes"]);
  });

  test("links on one layer are told apart by what sets them off", () => {
    const from = { screen: "a", layer: "go" };
    const to = { screen: "b" };
    const both = made(design, [
      { op: "unlink", from },
      { op: "link", from, label: "Paid", to },
      { op: "link", from, on: "event", event: "Paid", to },
      { op: "link", from: { screen: "b" }, on: "after", after: 500, to: { screen: "a" } },
    ]);
    expect(says(both, [{ op: "unlink", from, on: "press", label: "Paid" }])).toEqual({
      links: ["a/go · Paid (removed)"],
    });
    const later = { op: "link", from: { screen: "b" }, on: "after", after: 900, to: from };
    expect(says(both, [{ ...later, to: { screen: "a" } }])).toEqual({ links: ["b · after"] });
  });

  test("a motion, and every screen that plays it, inside a component too", () => {
    const spin = (n: number) => ({
      op: "motion",
      id: "spin",
      name: "Spin",
      code: `export default function mount(canvas, initial, kit) { return { frame() { ${n}; }, dispose() {} }; }`,
    });
    const canvas = { id: "cv", type: "canvas", motion: "spin", w: 40, h: 40 };
    const playing = made(design, [
      spin(1),
      { op: "component", id: "loader", root: frame("lr", [canvas]) },
      layer("a", canvas),
      layer("b", { id: "l", type: "instance", of: "loader" }),
    ]);
    expect(says(playing, [spin(2)])).toEqual({ changed: ["a", "b"], motions: ["spin"] });
    // A linked library's too: pulling a Version that changes nothing but its motion.
    const pulled = (from: DesignFile, n: number, more: unknown[] = []) => {
      const kit = made(blankFile("neutral"), [spin(n)]);
      const library = snapshotLibrary(kit, { file: "kit", title: "Kit", rev: n }, "kit");
      const ops = [{ op: "link_library", id: "kit", from: "Kit" }, ...more] as Op[];
      const result = applyOps(from, ops, { by: "agent", libraries: new Map([[0, library]]) });
      if (!result.ok) throw new Error(result.problems[0]?.message);
      return result.file;
    };
    const linked = pulled(design, 1, [layer("b", { ...canvas, motion: "kit.spin" })]);
    const next = pulled(linked, 2);
    expect(Object.fromEntries(differences(linked, next, changes(linked, next)))).toEqual({
      changed: ["b"],
      motions: ["kit.spin"],
      libraries: ["kit"],
    });
  });

  test("pages in another order", () => {
    const paged = made(design, [{ op: "page", id: "p2", name: "Two" }]);
    expect(says(paged, [{ op: "page", id: "p2", at: 0 }])).toEqual({ also: ["page order"] });
  });

  test("a screen moved to another page names both pages, a new screen names none", () => {
    const paged = made(design, [{ op: "page", id: "p2", name: "Two" }]);
    const [first] = paged.pages;
    expect(says(paged, [{ op: "screen", id: "b", page: "p2" }]).pages).toEqual([first?.id, "p2"]);
    expect(says(paged, [{ op: "screen", id: "c", root: frame("root") }])).not.toHaveProperty(
      "pages",
    );
  });

  test("a long list says how many more there are", () => {
    const names = Array.from({ length: 1000 }, (_, n) => `screen-${n}`);
    const some = atMost(names);
    expect(sizeOf(some)).toBeLessThan(4300);
    expect(some.at(-1)).toMatch(new RegExp(`^and ${1000 - some.length + 1} more$`));
    expect(atMost(names.slice(0, 5))).toHaveLength(5);
  });
});

type Answer = Record<string, string[]> & { file: string; rev: number };
const parsed = <T>(value: unknown) => (typeof value === "string" ? JSON.parse(value) : value) as T;

test(
  "an edit's answer: after a merge, a restore, and for a library's update",
  () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder });
          type Call = (method: unknown, input: object) => Effect.Effect<unknown, unknown>;
          const agent = quark.agent.call as unknown as Call;
          const call = <T = Answer>(method: unknown, input: object) =>
            agent(method, input).pipe(Effect.map(parsed<T>));
          const edit = (file: string, ops: unknown[], more: object = {}) =>
            call(Design.edit, { file, ops, ...more });
          const save = (file: string) => call(Design.saveVersion, { file, note: "Saved" });
          const { file } = yield* call(Design.create, { title: "Shop" });
          const first = yield* edit(file, [
            { op: "screen", id: "a", root: frame("root") },
            { op: "screen", id: "b", root: frame("root") },
          ]);
          expect(first).toMatchObject({
            changed: ["a (new)", "b (new)"],
            card: expect.any(String),
          });
          // Someone else changes a; an edit of b on the older base changed b alone.
          yield* quark.call(Design.edit, { file, ops: [layer("a", text("p", "Theirs"))] } as never);
          const merged = yield* edit(file, [layer("b", text("m", "Mine"))], { base: first.rev });
          expect(merged.changed).toEqual(["b"]);
          // A restore with an edit after it names what differs from the design as it was.
          yield* save(file);
          yield* edit(file, [layer("a", text("late", "Late"))]);
          const back = yield* edit(file, [
            { op: "restore", version: merged.rev },
            layer("b", text("x", "And b")),
          ]);
          expect(back.changed).toEqual(["a", "b"]);

          const kit = (yield* call(Design.create, { title: "Kit" })).file;
          const part = (id: string, radius: number) => ({
            op: "component",
            id,
            root: { ...frame("r", [text("l", "Go")]), radius },
          });
          const long = (n: number) => `${"part-".repeat(9)}${n}`;
          yield* edit(kit, [part("button", 8), part("old", 8)]);
          yield* save(kit);
          const link = { op: "link_library", id: "kit", from: "Kit" };
          const go = layer("a", { id: "go", type: "instance", of: "kit.button" });
          // Linking names the library, not all it brings.
          const linked = yield* edit(file, [link, go]);
          expect(linked).toMatchObject({ libraries: ["kit (new)"], changed: ["a"] });
          expect(linked).not.toHaveProperty("components");
          const ink = { type: "color", modes: { light: "#112233", dark: "#ddeeff" } };
          yield* edit(kit, [
            part("button", 16),
            { op: "remove_component", id: "old" },
            { op: "tokens", set: { "color.fresh": ink } },
          ]);
          yield* save(kit);
          yield* quark.call(Library.rename, { file: kit, title: "Kit two" });
          type Outline = { libraries: { kit: { update?: Record<string, string[]> } } };
          const outline = (more: object = {}) => call<Outline>(Design.outline, { file, ...more });
          expect((yield* outline()).libraries.kit.update).toEqual({
            components: ["button", "old (removed)"],
            tokens: ["color.fresh (new)"],
          });
          expect((yield* outline({ cursor: 1 })).libraries.kit).not.toHaveProperty("update");
          yield* edit(
            kit,
            Array.from({ length: 200 }, (_, n) => part(long(n), 4)),
          );
          yield* save(kit);
          const many = yield* outline();
          expect(sizeOf(many.libraries.kit.update)).toBeLessThan(4096);
          expect(sizeOf(many)).toBeLessThan(answerBudget);
          // Outline shows the Version pinned, so it isn't where the rest is.
          expect(many.libraries.kit.update?.components?.at(-1)).toMatch(/^and \d+ more$/);
          const pulled = yield* edit(file, [{ ...link, from: "Kit two" }]);
          expect(pulled).toMatchObject({ libraries: ["kit"], changed: ["a"] });
          expect(pulled.components).toEqual(
            expect.arrayContaining(["kit.button", "kit.old (removed)", `kit.${long(0)} (new)`]),
          );
          // A Version that changes only a screen of the library changes nothing here.
          yield* edit(kit, [layer("screen-1", text("s", "Only here"))]);
          yield* save(kit);
          expect((yield* outline()).libraries.kit).toHaveProperty("latestRev");
          expect(yield* outline()).not.toHaveProperty("libraries.kit.update");
          // Unlinked, it is named itself; what it takes along isn't.
          const apart = yield* edit(file, [
            { op: "remove", screen: "a", layers: ["go"] },
            { op: "unlink_library", id: "kit", keep: "none" },
          ]);
          expect(apart).toMatchObject({ libraries: ["kit (removed)"], changed: ["a"] });
          expect(apart).not.toHaveProperty("components");
          // The way to the rest of a long list, in an edit's own answer.
          const parts = Array.from({ length: 200 }, (_, n) => part(long(n), 4));
          const wide = yield* edit(file, parts);
          expect(wide.components?.at(-1)).toMatch(/^and \d+ more; outline and read show/);
        }),
      ),
    ),
  60_000,
);
