// @vitest-environment jsdom
// The editor's draft against changes from elsewhere: a field's late commit, a clash
// with another window, and Undo after a clean rebase.
import { testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { screenById } from "../src/model/edit.js";
import type { DesignFile } from "../src/model/types.js";
import { Library, type OpenFile } from "../src/service.js";
import { type Design, useDesign } from "../ui/editor/useDesign.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const screen = (id: string, name: string, x: number, text: string) => ({
  id,
  name,
  w: 390,
  h: 844,
  x,
  y: 0,
  root: {
    id: "root",
    type: "frame" as const,
    children: [{ id: "t", type: "text" as const, text }],
  },
});

const design = (pair: string, other: string): DesignFile => ({
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [screen("pair", "Pair", 0, pair), screen("other", "Desk", 500, other)],
    },
  ],
  tokens: { modes: ["light"], set: {} },
});

const fileAt = (rev: number, doc: DesignFile): OpenFile => ({
  id: "f1",
  title: "Studio desk",
  rev,
  doc: JSON.stringify(doc),
  touched: true,
  proposals: [],
});

const textOf = (doc: unknown, id: string) =>
  screenById(doc as DesignFile, id)?.root.children?.[0]?.text;

const typed = (text: string) =>
  [{ op: "set" as const, screen: "pair", layers: ["t"], fields: { text } }] as const;

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function mount(run: ReturnType<typeof testWindowPort>) {
  const seen: { current?: Design } = {};
  const opened: { file: string; show?: (file: string) => void } = { file: "f1" };
  function Probe() {
    const [file, setFile] = useState(opened.file);
    opened.show = setFile;
    seen.current = useDesign(file);
    return null;
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <Probe />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const now = () => {
    if (!seen.current) throw new Error("no design");
    return seen.current;
  };
  const show = (file: string) => act(async () => opened.show?.(file));
  return { now, show };
}

const arrive = (run: ReturnType<typeof testWindowPort>, file: OpenFile) =>
  act(async () => run.set(Library.file, file, { file: "f1" }));
/** Longer than the save delay. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 400)));

function start() {
  const run = testWindowPort();
  let rev = 5;
  run.set(Library.file, fileAt(4, design("Matter", "Desk")), { file: "f1" });
  run.on(Library.save, () => ({ rev: ++rev }));
  return run;
}

test("a field opened before a change elsewhere commits over the newer file", async () => {
  const run = start();
  const editor = await mount(run);
  const applyAtFocus = editor.now().apply;

  await arrive(run, fileAt(5, design("Matter", "Kept from Tomas")));
  await act(async () => void applyAtFocus(typed("Mira"), "Text"));
  await settle();

  const saved = run.callsOf(Library.save).at(-1);
  expect(saved?.base).toBe(5);
  expect(textOf(saved?.doc, "pair")).toBe("Mira");
  expect(textOf(saved?.doc, "other")).toBe("Kept from Tomas");
});

test("a clash with another window stops saving and asks which to keep", async () => {
  const run = start();
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await arrive(run, fileAt(5, design("Tomas", "Desk")));
  await settle();

  expect(run.callsOf(Library.save)).toEqual([]);
  expect(editor.now().save).toEqual({ kind: "clash", names: ["Pair · Text"] });
  expect(textOf(editor.now().doc, "pair")).toBe("Mira");

  await act(async () => editor.now().resolve("mine"));
  await settle();
  const saved = run.callsOf(Library.save).at(-1);
  expect(saved?.base).toBe(5);
  expect(textOf(saved?.doc, "pair")).toBe("Mira");
  expect(editor.now().save.kind).toBe("saved");
});

test("taking theirs keeps the person's other changes", async () => {
  const run = start();
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await act(
    async () =>
      void editor
        .now()
        .apply(
          [{ op: "set", screen: "other", layers: ["t"], fields: { text: "Mira's desk" } }],
          "Text",
        ),
  );
  await arrive(run, fileAt(5, design("Tomas", "Desk")));
  await settle();
  expect(editor.now().save.kind).toBe("clash");

  await act(async () => editor.now().resolve("theirs"));
  await settle();
  expect(textOf(editor.now().doc, "pair")).toBe("Tomas");
  const saved = run.callsOf(Library.save).at(-1);
  expect(saved?.base).toBe(5);
  expect(textOf(saved?.doc, "pair")).toBe("Tomas");
  expect(textOf(saved?.doc, "other")).toBe("Mira's desk");
});

test("taking theirs alone saves nothing", async () => {
  const run = start();
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await arrive(run, fileAt(5, design("Tomas", "Desk")));
  await settle();

  await act(async () => editor.now().resolve("theirs"));
  await settle();
  expect(textOf(editor.now().doc, "pair")).toBe("Tomas");
  expect(run.callsOf(Library.save)).toEqual([]);
  expect(editor.now().save.kind).toBe("saved");
});

test("Undo after a clean rebase keeps the other window's change", async () => {
  const run = start();
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await arrive(run, fileAt(5, design("Matter", "Tomas's desk")));
  await settle();
  const rebased = run.callsOf(Library.save).at(-1);
  expect(textOf(rebased?.doc, "pair")).toBe("Mira");
  expect(textOf(rebased?.doc, "other")).toBe("Tomas's desk");

  await act(async () => editor.now().undo());
  expect(textOf(editor.now().doc, "pair")).toBe("Matter");
  expect(textOf(editor.now().doc, "other")).toBe("Tomas's desk");
  await settle();
  expect(textOf(run.callsOf(Library.save).at(-1)?.doc, "other")).toBe("Tomas's desk");
});

test("opening another file during a clash leaves no question behind", async () => {
  const run = start();
  run.set(Library.file, { ...fileAt(2, design("Desk", "Desk")), id: "f2" }, { file: "f2" });
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await arrive(run, fileAt(5, design("Tomas", "Desk")));
  await settle();
  expect(editor.now().save.kind).toBe("clash");

  await editor.show("f2");
  expect(editor.now().save.kind).toBe("saved");
});
