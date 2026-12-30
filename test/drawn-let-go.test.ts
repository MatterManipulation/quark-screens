import { expect, test } from "vitest";
import { expandTree } from "../src/model/components.js";
import { checkLibraries } from "../src/model/library-check.js";
import type { Components, Node } from "../src/model/types.js";

const frame = (id: string, children: readonly Node[] = []) =>
  ({ id, type: "frame", children }) as unknown as Node;
const use = (id: string, of: string) => ({ id, type: "instance", of }) as unknown as Node;
const button = (name: string): Components[string] => ({ name, root: frame("r", [frame(name)]) });
const other = button("other");

/** What Undo holds of old designs: a set of components for each change of the button. */
const undoSteps = Array.from(
  { length: 100 },
  (_, i): Components => ({
    button: button(`b${i}`),
    other,
  }),
);

test("only the last few sets of components keep what they drew", () => {
  // Arrange: one screen, drawn with each set in turn as its component is changed.
  const screen = frame("screen", [use("one", "button")]);
  const drawn = undoSteps.map((components) => expandTree(screen, components));

  // Act: undo, step by step, back to the first.
  const undone = [...undoSteps]
    .reverse()
    .map((components) => expandTree(screen, components))
    .reverse();

  // Assert: the first steps back were still there, the oldest had let go, and all read the same.
  expect(undone.slice(-5).every((tree, i) => tree === drawn.at(i - 5))).toBe(true);
  expect(undone[0]).not.toBe(drawn[0]);
  expect(undone).toEqual(drawn);
});

test("a changed component draws again only what uses it", () => {
  const [before, after] = undoSteps as [Components, Components];
  const instance = use("two", "other");
  const both = frame("both", [use("one", "button"), instance]);
  const apart = frame("apart", [instance]);

  const was = { both: expandTree(both, before), apart: expandTree(apart, before) };
  const now = { both: expandTree(both, after), apart: expandTree(apart, after) };

  expect(now.apart).toBe(was.apart);
  expect(now.both.children?.[1]).toBe(was.both.children?.[1]);
  expect(now.both.children?.[0]).toMatchObject({ id: "one", children: [{ id: "one/b1" }] });
});

test("an instance whose component was missing draws once it is there", () => {
  const screen = frame("screen", [use("one", "button")]);
  const outer = frame("outer", [use("two", "holder")]);
  const holder = { name: "Holder", root: frame("h", [use("in", "button")]) };
  const without: Components = { other, holder };

  expect(expandTree(screen, without).children).toEqual([{ id: "one", type: "frame" }]);
  expandTree(outer, without);
  const added: Components = { ...without, button: button("new") };

  expect(expandTree(screen, added).children).toMatchObject([{ children: [{ id: "one/new" }] }]);
  expect(expandTree(outer, added).children).toMatchObject([
    { children: [{ id: "two/in", children: [{ id: "two/in/new" }] }] },
  ]);
});

test("ten designs drawn in turn each keep their drawing", () => {
  const designs = Array.from({ length: 10 }, (_, i) => ({
    components: { button: button(`d${i}`) } as Components,
    screen: frame("screen", [use("one", "button")]),
  }));
  const draw = () => designs.map(({ screen, components }) => expandTree(screen, components));

  const first = draw();

  expect(draw().every((tree, i) => tree === first[i])).toBe(true);
});

test("a check draws with a design's own libraries, not with a copy of them", () => {
  const libraries = { kit: { file: "f", title: "Kit", rev: 1, components: { other } } };

  expect(checkLibraries({ problems: [] }, libraries, {})).toBe(libraries);
});
