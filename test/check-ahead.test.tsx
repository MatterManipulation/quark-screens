// @vitest-environment jsdom
// A design just opened is checked while the page is idle, so its first edit is as quick as the next.
import { testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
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
/** Idle time for one piece each time, `times` times at most; answers how many were used. */
const idle = (times = 1000) => {
  for (let used = 0; used < times; used++) {
    const [next] = waiting;
    if (!next) return used;
    waiting.delete(next[0]);
    next[1]({ didTimeout: false, timeRemaining: () => 0 });
  }
  return times;
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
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
  return {
    doc: () => seen.design?.doc as DesignFile,
    show: (file: string) => act(async () => seen.show?.(file)),
    edit: async (text: string) => {
      const op = { op: "set", screen: "edited", layers: ["t"], fields: { text } } as const;
      let refused: string | undefined;
      await act(async () => {
        refused = seen.design?.apply([op], "Text");
      });
      return refused;
    },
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
