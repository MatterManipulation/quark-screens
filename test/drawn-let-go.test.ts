import { expect, onTestFinished, test, vi } from "vitest";
import { drawnTree, expandTree } from "../src/model/components.js";
import { checkLibraries } from "../src/model/library-check.js";
import type { Components, DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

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

/** Ten designs, each drawn: call it to draw them again and hear which kept their drawing. */
function tenDrawn() {
  const designs = Array.from({ length: 10 }, (_, i) => ({
    components: { button: button(`d${i}`) } as Components,
    screen: frame("screen", [use("one", "button")]),
  }));
  const draw = () => designs.map(({ screen, components }) => expandTree(screen, components));
  const first = draw();
  return () => draw().filter((tree, i) => tree === first[i]).length;
}

/** A design of twenty screens, each drawing the kit's button, with or without what `own` gives. */
const design = (own: Partial<DesignFile>) =>
  ({
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [
      {
        id: "p",
        name: "P",
        screens: Array.from({ length: 20 }, (_, i) => ({
          ...{ id: `s${i}`, name: `S${i}`, x: i * 500, y: 0, w: 390, h: 844 },
          root: frame("r", own.components || own.libraries ? [use("one", "kit.button")] : []),
        })),
      },
    ],
    ...own,
  }) as DesignFile;
const libraries = {
  kit: { file: "f", title: "Kit", rev: 1, components: { button: button("a") } },
};

test("ten designs drawn in turn each keep their drawing", () => {
  expect(tenDrawn()()).toBe(10);
});

/** The kit's button, counting how often its layers are taken to draw it. */
function counting() {
  const { root } = button("a");
  const seen = { taken: 0 };
  const counted = {
    name: "A",
    get root() {
      seen.taken += 1;
      return root;
    },
  };
  return { seen, libraries: { kit: { ...libraries.kit, components: { button: counted } } } };
}

/** The store and the checks anew, as shipped: in the other tests skipped checks draw as well.
 * The test says which sets are gone, not a collection. */
async function withGone(gone: (set: object) => boolean) {
  vi.stubGlobal(
    "WeakRef",
    class {
      constructor(private readonly target: object) {}
      deref() {
        return gone(this.target) ? undefined : this.target;
      }
    },
  );
  vi.stubEnv("SCREENS_LOCK_DESIGNS", "0");
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  vi.resetModules();
  return {
    ...(await import("../src/model/components.js")),
    ...(await import("../src/model/library-view.js")),
    ...(await import("../src/model/validate.js")),
  };
}

test("checks take no place from the designs that are drawn", () => {
  const kept = tenDrawn();

  for (let i = 0; i < 12; i++)
    expect(checkFile(design({ libraries, components: { [`c${i}`]: other } })).ok).toBe(true);

  expect(kept()).toBe(10);
});

test.each([
  ["with components of its own", { components: { other } }],
  ["with only a library's", {}],
])("a design %s is drawn from what its check drew", async (_, own) => {
  // Arrange: a set the check made for itself is gone after it, and only the design's own is left.
  const held = new Set<object>();
  let checking = true;
  const fresh = await withGone((set) => !checking && !held.has(set));
  const { seen, libraries } = counting();
  const file = design({ libraries, ...own });
  expect(fresh.checkFile(file)).toMatchObject({ ok: true });
  held.add(fresh.effectiveComponents(file) ?? {});
  checking = false;

  // Act
  seen.taken = 0;
  for (const screen of file.pages[0]?.screens ?? []) fresh.drawnTree(file, screen);

  expect(seen.taken).toBe(0);
});

test("a design that is only checked keeps nothing once another is", () => {
  const { seen, libraries: counted } = counting();
  const file = design({ libraries: counted });
  expect(checkFile(file)).toMatchObject({ ok: true });
  expect(checkFile(design({ libraries, components: { other } }))).toMatchObject({ ok: true });

  seen.taken = 0;
  for (const screen of file.pages[0]?.screens ?? []) drawnTree(file, screen);

  expect(seen.taken).toBeGreaterThan(0);
});

test("a part checked with drawings that were there is checked again when they change", () => {
  // Arrange: the card holds a button, and one screen changes a layer inside that button.
  const card = { name: "Card", root: frame("c", [use("in", "button")]) };
  const over = { ...use("one", "card"), over: { "in/label": { opacity: 0.5 } } } as Node;
  const file = design({ components: { card, button: button("label") } });
  const [page] = file.pages;
  const screens = page?.screens.map((screen) => ({ ...screen, root: frame("r", [over]) })) ?? [];
  const pages = [{ ...page, screens }] as DesignFile["pages"];
  const now = { ...file, pages };
  // The window draws first: the check finds every drawing in the store.
  for (const screen of screens) drawnTree(now, screen);
  expect(checkFile(now)).toMatchObject({ ok: true });

  // Act: the button, which no screen names, loses that layer.
  const changed = { ...now, components: { card, button: button("words") } };

  expect(checkFile(changed)).toMatchObject({
    ok: false,
    problems: [
      { message: "over: in/label isn't a layer inside Card." },
      {},
      {},
      {},
      {},
      {},
      {},
      {},
    ],
  });
});

test("a set nobody has any more gives up its place", async () => {
  const gone = new Set<object>();
  const fresh = await withGone((set) => gone.has(set));
  const screen = frame("screen", [use("one", "button")]);
  const [kept, ...rest] = undoSteps as [Components, ...Components[]];
  const drawn = fresh.expandTree(screen, kept);

  // Act: eleven sets fill the other places and are gone, then eleven more are asked for.
  for (const set of rest.slice(0, 11)) fresh.expandTree(screen, set);
  for (const set of rest.slice(0, 11)) gone.add(set);
  for (const set of rest.slice(11, 22)) fresh.expandTree(screen, set);

  // Assert
  expect(fresh.expandTree(screen, kept)).toBe(drawn);
});

test("a check draws with a design's own libraries, not with a copy of them", () => {
  expect(checkLibraries({ problems: [] }, libraries, {})).toBe(libraries);
});
