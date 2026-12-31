// @vitest-environment jsdom
// A design just opened is checked while the page is idle, so its first edit is as quick as the next.
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Op } from "../src/model/edit.js";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Library } from "../src/service.js";
import type { Design } from "../ui/editor/useDesign.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const words = (text: string, fields = {}) => ({ id: "t", type: "text", text, ...fields });
const uses = (of: string) => ({ id: `use-${of.replace(".", "-")}`, type: "instance", of });
const frame = (...children: readonly object[]) => ({ id: "root", type: "frame", children });
const screen = (id: string, ...children: readonly object[]) => ({
  id,
  name: id,
  x: 0,
  y: 0,
  w: 390,
  h: 844,
  root: frame(...children),
});
/** Each component stands before the one it draws, and there are more than one piece holds. */
const design = (other: object = words("Other")) =>
  ({
    format: 2,
    tokens: { modes: ["light"], set: {} },
    components: {
      row: { name: "Row", root: frame(uses("chip"), uses("kit.bar")) },
      ...Object.fromEntries(
        Array.from({ length: 9 }, (_, n) => [`c${n}`, { name: `C${n}`, root: frame(words("C")) }]),
      ),
      chip: { name: "Chip", root: frame(words("Chip")) },
    },
    libraries: {
      kit: {
        file: "k",
        title: "Kit",
        rev: 1,
        components: {
          bar: { name: "Bar", root: frame(uses("kit.dot")) },
          dot: { name: "Dot", root: frame(words("Dot")) },
        },
      },
    },
    pages: [
      { id: "p", name: "P", screens: [screen("edited", words("Hi"), uses("row"))] },
      { id: "q", name: "Q", screens: [screen("other", other, uses("kit.bar"))] },
    ],
    links: [{ from: { screen: "edited", layer: "t" }, to: { screen: "other" } }],
  }) as unknown as DesignFile;

// As shipped: the suite's own switch really runs every check that is skipped.
let useDesign: typeof import("../ui/editor/useDesign.js").useDesign;
let shipped: typeof import("../ui/editor/check-ahead.js") &
  typeof import("../src/model/validate.js");
beforeAll(async () => {
  vi.stubEnv("SCREENS_LOCK_DESIGNS", "0");
  vi.resetModules();
  ({ useDesign } = await import("../ui/editor/useDesign.js"));
  shipped = {
    ...(await import("../ui/editor/check-ahead.js")),
    ...(await import("../src/model/validate.js")),
  };
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The page's idle callbacks, run by hand. */
const waiting = new Map<number, IdleRequestCallback>();
let given = 0;
beforeEach(() => {
  waiting.clear();
  vi.stubGlobal("requestIdleCallback", (run: IdleRequestCallback) => {
    waiting.set(++given, run);
    return given;
  });
  vi.stubGlobal("cancelIdleCallback", (id: number) => waiting.delete(id));
});
/** Idle times with room for one piece each, `times` at most; answers how many were used. */
const idle = (times = 1000, room = 10) => {
  for (let used = 0; used < times; used++) {
    const [next] = waiting;
    if (!next) return used;
    waiting.delete(next[0]);
    let left = room;
    next[1]({
      didTimeout: false,
      timeRemaining: () => {
        const now = left;
        left = 0;
        return now;
      },
    });
  }
  return times;
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(doc: DesignFile) {
  const run = testWindowPort();
  const about = { title: "Desk", rev: 4, touched: true, proposals: [] };
  for (const id of ["f1", "f2"])
    run.set(Library.file, { ...about, id, doc: partsOf(doc) }, { file: id });
  run.on(Library.save, () => ({ rev: 5 }));
  const seen: { design?: Design; show?: (file: string) => void } = {};
  function Probe() {
    const [file, setFile] = useState("f1");
    seen.show = setFile;
    seen.design = useDesign(file);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const win = run.window(
    <Suspense>
      <Probe />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = () => act(async () => root.unmount());
  const apply = async (op: Op) => {
    let refused: string | undefined;
    await act(async () => {
      refused = seen.design?.apply([op], "Edit");
    });
    return refused;
  };
  return {
    doc: () => seen.design?.doc as DesignFile,
    /** What an agent saves, as a window hears of it. */
    arrive: (next: DesignFile) =>
      act(async () =>
        run.set(Library.file, { ...about, id: "f1", rev: 5, doc: partsOf(next) }, { file: "f1" }),
      ),
    show: (file: string) => act(async () => seen.show?.(file)),
    apply,
    edit: (text: string) => apply({ op: "set", screen: "edited", layers: ["t"], fields: { text } }),
  };
}

/** How often an act reads the words of each part of `doc` besides the edited screen. */
function listening(doc: DesignFile) {
  const parts: Record<string, unknown> = {
    other: doc.pages[1]?.screens[0],
    chip: doc.components?.chip,
    dot: doc.libraries?.kit?.components?.dot,
  };
  let read: Record<string, number> = {};
  for (const [name, part] of Object.entries(parts)) {
    const layer = (part as { root: { children: { text: string }[] } }).root.children[0];
    const { text } = layer as { text: string };
    Object.defineProperty(layer, "text", {
      enumerable: true,
      get: () => {
        read[name] = (read[name] ?? 0) + 1;
        return text;
      },
    });
  }
  return async (run: () => Promise<unknown>) => {
    read = { other: 0, chip: 0, dot: 0 };
    expect(await run()).toBeUndefined();
    return read as { other: number; chip: number; dot: number };
  };
}

test("once the page had time, the first edit reads no more than the second", async () => {
  const editor = await open(design());
  expect(idle()).toBeGreaterThan(3);
  const reads = listening(editor.doc());
  const first = await reads(() => editor.edit("Hello"));
  expect(first).toEqual(await reads(() => editor.edit("Hello again")));
});

test("an edit before that checks everything itself", async () => {
  const editor = await open(design());
  const reads = listening(editor.doc());
  const first = await reads(() => editor.edit("Hello"));
  const second = await reads(() => editor.edit("Hello again"));
  for (const part of ["other", "chip", "dot"] as const)
    expect(first[part]).toBeGreaterThan(second[part]);
});

test("what is wrong with a design is still found by its first edit", async () => {
  const editor = await open(design(words("Other", { size: "big" })));
  idle();
  expect(await editor.edit("Hello")).toMatch(/^size is a number/);
});

test("another file or a closed window leaves nothing to check", async () => {
  const editor = await open(design());
  idle(1);
  await editor.show("f2");
  expect(waiting.size).toBe(1);
  await cleanup?.();
  cleanup = undefined;
  expect(waiting.size).toBe(0);
});

test("an edit ends it: the next one reads no more than the third", async () => {
  const editor = await open(design());
  idle(1);
  const reads = listening(editor.doc());
  await reads(() => editor.apply({ op: "component", id: "c0", name: "Tag" }));
  expect(await reads(async () => void idle())).toEqual({ other: 0, chip: 0, dot: 0 });
  expect(waiting.size).toBe(0);
  const second = await reads(() => editor.edit("Hello"));
  expect(second).toEqual(await reads(() => editor.edit("Hello again")));
});

test("an agent's change ends it, and nothing starts over", async () => {
  const editor = await open(design());
  idle(1);
  const { chip, ...others } = design().components ?? {};
  const changed = { chip: { ...chip, name: "Tag" }, ...others } as DesignFile["components"];
  const reads = listening(editor.doc());
  await editor.arrive({ ...design(), components: changed });
  expect(editor.doc().components?.chip?.name).toBe("Tag");
  expect(await reads(async () => void idle())).toEqual({ other: 0, chip: 0, dot: 0 });
  expect(waiting.size).toBe(0);
});

test.each([
  ["to its end", () => idle()],
  ["until another was open", () => idle(1)],
])("a design checked %s is let go", async (_until, run) => {
  const start = () => {
    const doc = design();
    let isOpen = true;
    const stop = shipped.checkAhead(doc, () => isOpen);
    run();
    isOpen = false;
    idle();
    return { stop, doc: new WeakRef(doc) };
  };
  // The window keeps how to stop for as long as the file is open.
  const { stop, doc } = start();
  await new Promise((done) => setTimeout(done));
  setFlagsFromString("--expose-gc");
  (runInNewContext("gc") as () => void)();
  expect(doc.deref()).toBeUndefined();
  stop();
});

test("no piece begins with less than 2 ms left", async () => {
  const editor = await open(design());
  const reads = listening(editor.doc());
  expect(await reads(async () => void idle(20, 1))).toEqual({ other: 0, chip: 0, dot: 0 });
  expect(waiting.size).toBe(1);
});

/** Two pages of twelve screens and no components. */
const manyScreens = () => {
  const { components: _, libraries: _none, links: _links, ...plain } = design();
  const pages = [0, 12].map((from) => ({
    id: `p${from}`,
    name: "P",
    screens: Array.from({ length: 12 }, (_, n) => screen(`s${from + n}`, words("Hi"))),
  }));
  return { ...plain, pages } as unknown as DesignFile;
};

test("screens go together while they are quick, and one by one once they aren't", () => {
  const doc = manyScreens();
  const sizes = (quick: (piece: number) => boolean) => {
    const pieces = shipped.piecesOf(doc);
    const screens: string[][] = [];
    for (let next = pieces.next(false); !next.done; next = pieces.next(quick(screens.length)))
      screens.push(next.value.pages.flatMap((page) => page.screens.map(({ id }) => id)));
    expect(screens.flat()).toEqual(doc.pages.flatMap((page) => page.screens.map(({ id }) => id)));
    return screens.map(({ length }) => length);
  };
  expect(sizes(() => true)).toEqual([1, 2, 4, 5, 12]);
  expect(sizes(() => false)).toEqual(Array(24).fill(1));
  expect(sizes((piece) => piece !== 2)).toEqual([1, 2, 1, 2, 4, 2, 12]);
});

test.each([
  ["quick", 1, 5],
  ["slow", 20, 24],
])("a %s computer checks 24 screens in its own time", (_word, ms, pieces) => {
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => {
    clock += ms;
    return clock;
  });
  shipped.checkAhead(manyScreens(), () => true);
  // The last idle time finds nothing left.
  expect(idle()).toBe(pieces + 1);
});

test("every piece of a good design passes, so each check is one the edit needn't make", () => {
  const pieces = [...shipped.piecesOf(design())];
  expect(pieces.map((piece) => shipped.checkFile(piece).ok)).toEqual(pieces.map(() => true));
  const held = ({ components, libraries }: DesignFile) =>
    Object.keys({ ...components, ...libraries?.kit?.components }).length;
  expect(pieces.map(held)).toEqual([8, 13, 13, 13]);
  expect(pieces.flatMap((piece) => piece.pages[0]?.screens.map(({ id }) => id) ?? [])).toEqual([
    "edited",
    "other",
  ]);
});
