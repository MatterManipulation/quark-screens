// A design in parts: what a change sends, and that the parts put together again are the same
// design, to the byte.
import { expect, test } from "vitest";
import { partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import type { DesignFile, Page, Screen } from "../src/model/types.js";

const screen = (id: string, text = id): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text }] },
});
const page = (id: string, ...screens: Screen[]): Page => ({ id, name: id, screens });
const design = (pages: readonly Page[], more: Partial<DesignFile> = {}): DesignFile => ({
  format: 2,
  pages,
  tokens: { modes: ["light"], set: {} },
  ...more,
});

const base = design([page("p1", screen("a"), screen("b")), page("p2", screen("c"))], {
  start: { screen: "a" },
  brief: { goals: ["Fast"], decisions: [] },
});

/** The parts a change sends, having checked the design they make is `next` to the byte. */
function sent(next: DesignFile): string[] {
  const patch = patchOf(base, next);
  expect(JSON.stringify(withPatch(base, patch))).toBe(JSON.stringify(next));
  expect(JSON.stringify(readParts({ ...partsOf(base), ...patch }))).toBe(JSON.stringify(next));
  return Object.keys(patch).sort();
}

test("a changed screen sends that screen alone", () => {
  const next = { ...base, pages: [page("p1", screen("a", "Hi"), screen("b")), base.pages[1]] };
  expect(sent(next as DesignFile)).toEqual(["screen:a"]);
});

test("the same design written anew sends nothing", () => {
  expect(sent(structuredClone(base))).toEqual([]);
});

test("a screen added sends it and where it goes", () => {
  const next = design(
    [page("p1", screen("a"), screen("new"), screen("b")), page("p2", screen("c"))],
    { start: base.start, brief: base.brief },
  );
  expect(sent(next)).toEqual(["pages", "screen:new"]);
});

test("screens removed, reordered or moved between pages send only the order", () => {
  const more = { start: base.start, brief: base.brief };
  expect(sent(design([page("p1", screen("a")), page("p2", screen("c"))], more))).toEqual(["pages"]);
  expect(
    sent(design([page("p1", screen("b"), screen("a")), page("p2", screen("c"))], more)),
  ).toEqual(["pages"]);
  expect(
    sent(design([page("p2", screen("c"), screen("a")), page("p1", screen("b"))], more)),
  ).toEqual(["pages"]);
});

test("a top-level key removed, added or put elsewhere is so on the other side", () => {
  const { brief: _brief, ...without } = base;
  expect(sent(without)).toEqual(["keys"]);
  expect(sent({ ...base, breakpoints: { desk: 1280 } })).toEqual(["breakpoints", "keys"]);
  expect(sent({ ...without, start: { screen: "b" }, brief: base.brief })).toEqual(["start"]);
  const { start: _start, ...rest } = base;
  expect(sent({ ...rest, start: base.start })).toEqual(["keys"]);
});

test("reading a design again keeps every screen that did not change", () => {
  const before = partsOf(base);
  const first = readParts(before);
  const after = {
    ...before,
    ...patchOf(base, { ...base, pages: [page("p1", screen("a", "Hi"))] }),
  };
  const second = readParts(after, before);
  expect(second.pages[0]?.screens[0]).not.toBe(first.pages[0]?.screens[0]);
  expect(second.tokens).toBe(first.tokens);
  const moved = { ...before, ...patchOf(base, { ...base, pages: [page("p1", screen("b"))] }) };
  expect(readParts(moved, before).pages[0]?.screens[0]).toBe(first.pages[0]?.screens[1]);
});

test("what a patch leaves the same stays the very same object, inside a part too", () => {
  const card = { name: "Card", root: { id: "c", type: "frame", children: [] } } as const;
  const from = design(base.pages, {
    tokens: { modes: ["light"], set: { ink: { type: "color", value: "#111111" } } },
    components: { card, other: card },
  });
  const gap: DesignFile["tokens"]["set"] = { gap: { type: "dimension", value: 4 } };
  const next = {
    ...from,
    tokens: { ...from.tokens, set: { ...gap, ...from.tokens.set } },
    components: { other: { ...card, name: "New" }, card },
  };
  const patched = withPatch(from, patchOf(from, next));
  // Orders and all: what changed place in its part is still sent and kept so.
  expect(JSON.stringify(patched)).toBe(JSON.stringify(next));
  expect(patched.components?.card).toBe(card);
  expect(patched.tokens.set.ink).toBe(from.tokens.set.ink);
  expect(patched.tokens.modes).toBe(from.tokens.modes);
  expect(patched.components?.other?.root).toBe(card.root);
  expect(patched.components?.other).not.toBe(card);
});

test("what only changed its order is sent and comes out as sent", () => {
  const [a, b] = [1, 2].map((value) => ({ type: "dimension", value }) as const);
  const ordered = (set: object) =>
    design(base.pages, { tokens: { modes: ["light"], set } as DesignFile["tokens"] });
  const [from, next] = [ordered({ a, b }), ordered({ b, a })];
  const patched = withPatch(from, patchOf(from, next));
  expect(Object.keys(patched.tokens.set)).toEqual(["b", "a"]);
  expect(patched.tokens.set.a).toBe(from.tokens.set.a);
});
