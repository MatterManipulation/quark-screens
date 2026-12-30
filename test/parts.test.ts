// A design in parts: what a change sends, and that the parts put together again are the same
// design, to the byte.
import { expect, test } from "vitest";
import { drawnTree } from "../src/model/components.js";
import { effectiveComponents } from "../src/model/library-view.js";
import { partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import type { DesignFile, Node, Page, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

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
function sent(next: DesignFile, from = base): string[] {
  const patch = patchOf(from, next);
  expect(JSON.stringify(withPatch(from, patch))).toBe(JSON.stringify(next));
  expect(JSON.stringify(readParts({ ...partsOf(from), ...patch }))).toBe(JSON.stringify(next));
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

const part = (name: string) =>
  ({ name, root: { id: "c", type: "frame", children: [] } }) as NonNullable<
    DesignFile["components"]
  >[string];
const [card, chip] = [part("Card"), part("Chip")];
const drawn = { ...base, components: { card, chip } };

test("a changed component sends that component alone; a new, moved or gone one, the order", () => {
  const to = (components: DesignFile["components"]) => sent({ ...drawn, components }, drawn);
  expect(to({ card: part("New"), chip })).toEqual(["component:card"]);
  expect(to({ card, chip, more: chip })).toEqual(["component:more", "components"]);
  expect(to({ chip, card })).toEqual(["components"]);
  expect(to({ card })).toEqual(["components"]);
  expect(to({})).toEqual(["components"]);
  expect(sent(base, drawn)).toEqual(["keys"]);
  expect(sent(drawn)).toEqual(["component:card", "component:chip", "components", "keys"]);
});

const kit = { file: "f", title: "Kit", rev: 1, tokens: {}, components: { card, chip }, assets: [] };
const using = { ...drawn, libraries: { kit, bare: { file: "g", title: "Bare", rev: 2 } } };

test("a library no change touched stays the very same, and so what the design draws with", () => {
  const parts = partsOf(using);
  const read = readParts(parts);
  const moved = { ...using, pages: [page("p1", screen("a", "Hi"))] };
  const after = { ...parts, ...patchOf(using, moved) };
  expect(withPatch(using, patchOf(using, moved)).libraries).toBe(using.libraries);
  expect(effectiveComponents(readParts(after, parts))).toBe(effectiveComponents(read));
  const updated = {
    ...using,
    libraries: { ...using.libraries, kit: { ...kit, components: { card, chip: part("New") } } },
  };
  const next = readParts({ ...parts, ...patchOf(using, updated) }, parts).libraries;
  expect(next?.kit).not.toBe(read.libraries?.kit);
  expect(next?.kit?.components?.card).toBe(read.libraries?.kit?.components?.card);
  expect(next?.bare).toBe(read.libraries?.bare);
});

test("components no change touched stay the very same set, which what is drawn is kept by", () => {
  const patch = patchOf(drawn, { ...drawn, pages: [page("p1", screen("a", "Hi"))] });
  expect(withPatch(drawn, patch).components).toBe(drawn.components);
  const parts = partsOf(drawn);
  const read = readParts(parts);
  expect(readParts({ ...parts, ...patch }, parts).components).toBe(read.components);
  const other = patchOf(drawn, { ...drawn, components: { card, chip: part("New") } });
  const next = readParts({ ...parts, ...other }, parts);
  expect(next.components).not.toBe(read.components);
  expect(next.components?.card).toBe(read.components?.card);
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

test("what arrives in parts draws again only what uses what changed", () => {
  const drawing = (id: string, of: string): Screen => ({
    ...screen(id),
    root: { id: "root", type: "frame", children: [{ id: "in", type: "instance", of }] },
  });
  const from = {
    ...using,
    pages: [page("p1", drawing("own", "card"), drawing("linked", "kit.card"), screen("plain"))],
  };
  let parts = partsOf(from);
  const drawn = (doc: DesignFile) =>
    doc.pages[0]?.screens.map((item) => drawnTree(doc, item)) as readonly Node[];
  let was = drawn(readParts(parts));
  /** The screens drawn again once `next` arrives. */
  const again = (next: DesignFile) => {
    const now = { ...parts, ...patchOf(readParts(parts), next) };
    const trees = drawn(readParts(now, parts));
    const changed = trees.flatMap((tree, n) =>
      tree === was[n] ? [] : [next.pages[0]?.screens[n]?.id],
    );
    [parts, was] = [now, trees];
    return changed;
  };
  const [own, linked, plain] = from.pages[0]?.screens ?? [];
  if (!own || !linked || !plain) throw new Error("no screens");
  const edited = { ...from, pages: [page("p1", own, linked, screen("plain", "Hi"))] };
  expect(again(edited)).toEqual(["plain"]);
  const changed = { ...edited, components: { card: part("New"), chip } };
  expect(again(changed)).toEqual(["own"]);
  const updated = { ...kit, rev: 2, components: { card: part("New"), chip } };
  expect(again({ ...changed, libraries: { ...using.libraries, kit: updated } })).toEqual([
    "linked",
  ]);
});

test("a patch whose part isn't what it should be is refused, not saved as something else", () => {
  /** Whether a save would take `patch`: it is put together, then checked (src/tools/files.ts). */
  const taken = (patch: Record<string, string>) => {
    try {
      return checkFile(withPatch(drawn, patch)).ok;
    } catch {
      return false;
    }
  };
  const keys = (...more: string[]) => JSON.stringify([...Object.keys(drawn), ...more]);
  expect(taken({ "component:card": JSON.stringify(part("New")) })).toBe(true);
  expect(taken({ keys: keys("libraries"), libraries: "{}" })).toBe(true);
  for (const text of ["123", "0", "true", "false", "null", '"kit"', '""', "[]", "[1]"]) {
    expect([text, taken({ keys: keys("libraries"), libraries: text })]).toEqual([text, false]);
    expect([text, taken({ keys: keys("libraries"), libraries: `{"kit":${text}}` })]).toEqual([
      text,
      false,
    ]);
    if (text !== "[]") expect([text, taken({ components: text })]).toEqual([text, false]);
    expect([text, taken({ "component:card": text })]).toEqual([text, false]);
  }
});

test("a patch reaches only what the design has, never what every object has", () => {
  const named = (key: string) =>
    withPatch(base, { keys: JSON.stringify([...Object.keys(base), key]) });
  for (const key of ["constructor", "toString", "__proto__"])
    expect(Object.entries(named(key)).find(([name]) => name === key)?.[1]).toBeUndefined();
  const patched = withPatch(base, {
    keys: JSON.stringify([...Object.keys(base), "__proto__"]),
    ["__proto__"]: "{}",
  });
  expect(Object.entries(patched).at(-1)?.[1]).not.toBe(Object.prototype);
});
