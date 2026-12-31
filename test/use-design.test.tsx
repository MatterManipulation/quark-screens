// @vitest-environment jsdom
// The editor's draft against changes from elsewhere: a field's late commit, a clash
// with another window, and Undo after a clean rebase.
import { testFailure, testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { screenById } from "../src/model/edit.js";
import { partsOf, withPatch } from "../src/model/parts.js";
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
  doc: partsOf(doc),
  touched: true,
  proposals: [],
});

const textOf = (doc: DesignFile | undefined, id: string) =>
  doc && screenById(doc, id)?.root.children?.[0]?.text;

/** The last save: its base, and the design it makes of `over`, the file at that base. */
const lastSave = (run: ReturnType<typeof testWindowPort>, over: DesignFile) => {
  const saved = run.callsOf(Library.save).at(-1);
  return { base: saved?.base, doc: saved && withPatch(over, saved.patch) };
};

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

  const saved = lastSave(run, design("Matter", "Kept from Tomas"));
  expect(saved.base).toBe(5);
  expect(textOf(saved.doc, "pair")).toBe("Mira");
  expect(textOf(saved.doc, "other")).toBe("Kept from Tomas");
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
  const saved = lastSave(run, design("Tomas", "Desk"));
  expect(saved.base).toBe(5);
  expect(textOf(saved.doc, "pair")).toBe("Mira");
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
  const saved = lastSave(run, design("Tomas", "Desk"));
  expect(saved.base).toBe(5);
  expect(textOf(saved.doc, "pair")).toBe("Tomas");
  expect(textOf(saved.doc, "other")).toBe("Mira's desk");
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
  const rebased = lastSave(run, design("Matter", "Tomas's desk"));
  expect(textOf(rebased.doc, "pair")).toBe("Mira");
  expect(textOf(rebased.doc, "other")).toBe("Tomas's desk");

  await act(async () => editor.now().undo());
  expect(textOf(editor.now().doc, "pair")).toBe("Matter");
  expect(textOf(editor.now().doc, "other")).toBe("Tomas's desk");
  await settle();
  const undone = lastSave(run, design("Mira", "Tomas's desk"));
  expect(textOf(undone.doc, "pair")).toBe("Matter");
  expect(textOf(undone.doc, "other")).toBe("Tomas's desk");
});

test("an edit saves the screen it changed alone, however many the file has", async () => {
  const run = testWindowPort();
  const [page] = design("Matter", "Desk").pages;
  const more = Array.from({ length: 398 }, (_, n) => screen(`s${n}`, `S${n}`, n * 440, "More"));
  const large: DesignFile = {
    ...design("Matter", "Desk"),
    pages: [{ id: "p1", name: "Flows", screens: [...(page?.screens ?? []), ...more] }],
  };
  run.set(Library.file, fileAt(4, large), { file: "f1" });
  run.on(Library.save, () => ({ rev: 5 }));
  const editor = await mount(run);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await settle();
  const saved = run.callsOf(Library.save).at(-1);
  expect(Object.keys(saved?.patch ?? {})).toEqual(["screen:pair"]);
  expect(textOf(lastSave(run, large).doc, "pair")).toBe("Mira");
});

test("a change from elsewhere leaves the screens it didn't touch as they were read", async () => {
  const run = start();
  const editor = await mount(run);
  const read = editor.now().doc;
  await arrive(run, fileAt(5, design("Tomas", "Desk")));
  const now = editor.now().doc;
  if (!read || !now) throw new Error("no design");
  expect(textOf(now, "pair")).toBe("Tomas");
  expect(screenById(now, "other")).toBe(screenById(read, "other"));
});

test("a change from elsewhere is told from none without writing the whole design out", async () => {
  const run = start();
  const editor = await mount(run);
  const stringify = vi.spyOn(JSON, "stringify");
  await arrive(run, fileAt(5, design("Matter", "Kept from Tomas")));
  const designs = stringify.mock.calls.filter(([value]) => value && Object.hasOwn(value, "pages"));
  stringify.mockRestore();
  expect(designs).toEqual([]);
  expect(textOf(editor.now().doc, "other")).toBe("Kept from Tomas");
  expect(editor.now().canUndo).toBeDefined();
  await arrive(run, fileAt(6, design("Matter", "Kept from Tomas")));
  await act(async () => editor.now().undo());
  // The revision that changed nothing made no step of its own.
  expect(textOf(editor.now().doc, "other")).toBe("Desk");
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

test("Open the latest saves again after an update cut a draft's save off", async () => {
  const opened = async () => {
    const run = start();
    run.set(Library.file, { ...fileAt(4, design("Matter", "Desk")), id: "f3" }, { file: "f3" });
    const editor = await mount(run);
    await editor.show("f3");
    return { run, editor };
  };
  // The version before the update: its save is refused, so the draft waits on the page.
  const before = await opened();
  before.run.fail(Library.save, { code: "INVALID_INPUT", message: "Not sent." });
  await act(async () => void before.editor.now().apply(typed("Mira"), "Text"));
  await settle();
  await cleanup?.();

  const { run, editor } = await opened();
  expect(textOf(editor.now().doc, "pair")).toBe("Mira");
  expect(editor.now().save).toEqual({ kind: "failed", message: "Not sent." });

  await act(async () => editor.now().reload());
  await act(async () => void editor.now().apply(typed("Tomas"), "Text"));
  await settle();
  expect(textOf(lastSave(run, design("Matter", "Desk")).doc, "pair")).toBe("Tomas");
  expect(editor.now().save.kind).toBe("saved");
});

type Answer = {
  readonly outcome: string;
  readonly ok?: boolean;
  readonly value?: { readonly rev: number };
  readonly problem?: { readonly code: string; readonly message: string };
};
type Clash = { readonly doc: DesignFile; readonly rev: number; readonly names: readonly string[] };
type OldHooks = {
  readonly onSaved: (doc: DesignFile, rev: number, stillDirty: boolean) => void;
  readonly onChanged: () => void;
  readonly onState: (state: { readonly kind: string; readonly message?: string }) => void;
  readonly onSettledEmpty: (key: string) => void;
};
const refused: Answer = {
  outcome: "notRun",
  problem: { code: "INVALID_INPUT", message: "input must have required property 'patch'" },
};
const kept = () =>
  (globalThis as unknown as Record<symbol, Map<string, unknown>>)[
    Symbol.for("matter.screens.retainedQueues")
  ];

/** The queue Screens 0.4.4 leaves on the page: it sends the whole design as `doc`. */
class OldQueue {
  baseDoc: DesignFile;
  baseRev = 4;
  latest: DesignFile;
  dirty = false;
  sending = false;
  clash: Clash | undefined;
  lastError: string | undefined;
  detached = true;
  hooks: OldHooks;
  readonly sends: { readonly base: number; readonly doc: DesignFile }[] = [];
  answer: (answer: Answer) => Promise<void> = async () => {};
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly file: string,
    base: DesignFile,
    latest: DesignFile,
    private readonly answers?: Answer,
  ) {
    this.baseDoc = base;
    this.latest = latest;
    this.hooks = {
      onSaved() {},
      onChanged() {},
      onState() {},
      onSettledEmpty: (key) => void kept()?.delete(key),
    };
    kept()?.set(this.key, this);
  }
  get key() {
    return `\0${this.file}`;
  }
  reattach(hooks: OldHooks) {
    this.hooks = hooks;
    this.detached = false;
    if (this.clash) return { kind: "clash", names: this.clash.names };
    if (this.lastError) return { kind: "failed", message: this.lastError };
    return { kind: this.sending || this.dirty ? "saving" : "saved" };
  }
  schedule(doc: DesignFile) {
    if (this.detached) return;
    this.latest = doc;
    this.dirty = true;
    this.lastError = undefined;
    clearTimeout(this.timer);
    if (!this.clash) this.timer = setTimeout(() => void this.flush(), 250);
  }
  pauseForClash(doc: DesignFile, rev: number, names: readonly string[]) {
    this.clash = { doc, rev, names };
    clearTimeout(this.timer);
  }
  adopt(doc: DesignFile, rev: number, clearDirty: boolean) {
    this.baseDoc = doc;
    this.baseRev = rev;
    this.clash = undefined;
    this.lastError = undefined;
    if (!clearDirty) return;
    this.latest = doc;
    this.dirty = false;
  }
  async flush() {
    if (this.clash || this.sending || !this.dirty) return;
    this.dirty = false;
    this.sending = true;
    const doc = this.latest;
    this.sends.push({ base: this.baseRev, doc });
    const answer = await (this.answers ??
      new Promise<Answer>((done) => {
        this.answer = async (late) => act(async () => done(late));
      }));
    this.sending = false;
    if (answer.ok && answer.value) {
      this.baseDoc = doc;
      this.baseRev = answer.value.rev;
      if (!this.detached) this.hooks.onSaved(doc, answer.value.rev, this.dirty);
      if (this.dirty && !this.clash) void this.flush();
      else if (this.detached) this.hooks.onSettledEmpty(this.key);
      return;
    }
    if (answer.problem?.code === "SCREENS_FILE_CHANGED") {
      this.dirty = true;
      if (!this.detached) this.hooks.onChanged();
      return;
    }
    this.lastError = answer.problem?.message;
    if (!this.detached) this.hooks.onState({ kind: "failed", message: this.lastError });
  }
  detach(flushPending: boolean) {
    this.detached = true;
    clearTimeout(this.timer);
    if (flushPending) {
      void this.flush();
      return this.dirty || this.sending || Boolean(this.clash ?? this.lastError);
    }
    this.dirty = false;
    this.clash = undefined;
    this.lastError = undefined;
    return false;
  }
}

const unanswered = testFailure({
  code: "COMPUTER_DIDNT_ANSWER",
  message: "Desk didn't answer.",
  detail: { mayHaveRun: true },
});

/** A server holding one file: it stores a save made on its revision and tells the window.
 * `cuts`: the connection drops on its first saves, `before` or `after` each is stored, or as
 * someone else's design is stored instead. */
type Cut = "before" | "after" | DesignFile;
function serving(id: string, first: DesignFile, ...cuts: Cut[]) {
  const run = testWindowPort();
  const now = { rev: 4, doc: first };
  const tell = () => run.set(Library.file, { ...fileAt(now.rev, now.doc), id }, { file: id });
  const store = (doc: DesignFile) => {
    now.rev += 1;
    now.doc = doc;
    tell();
    return { rev: now.rev };
  };
  run.set(Library.file, fileAt(4, design("Matter", "Desk")), { file: "f1" });
  tell();
  run.on(Library.save, ({ base, patch }) => {
    const cut = cuts.shift();
    if (typeof cut === "object") store(cut);
    if (cut === "before" || typeof cut === "object") throw unanswered;
    if (base !== now.rev) throw testFailure({ code: "SCREENS_FILE_CHANGED", message: "Changed." });
    const answer = store(withPatch(now.doc, patch));
    if (cut === "after") throw unanswered;
    return answer;
  });
  const stored = () => [textOf(now.doc, "pair"), textOf(now.doc, "other"), now.rev];
  return { run, store: (doc: DesignFile) => act(async () => void store(doc)), stored };
}

const typedDesk = (text: string) =>
  [{ op: "set" as const, screen: "other", layers: ["t"], fields: { text } }] as const;

test("an edit an older version couldn't save is saved with the next one, and so are those after", async () => {
  const { run, stored } = serving("cut", design("Matter", "Desk"));
  const old = new OldQueue("cut", design("Matter", "Desk"), design("Mira", "Desk"), refused);
  old.lastError = "Screens stopped before answering.";
  const editor = await mount(run);
  await editor.show("cut");
  expect(textOf(editor.now().doc, "pair")).toBe("Mira");
  expect(editor.now().save).toEqual({
    kind: "failed",
    message: "Screens stopped before answering.",
  });

  await act(async () => void editor.now().apply(typedDesk("Mira's desk"), "Text"));
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira", "Mira's desk", 5]);

  await act(async () => void editor.now().apply(typed("Mira K"), "Text"));
  await settle();
  expect(stored()).toEqual(["Mira K", "Mira's desk", 6]);
  expect(old.sends).toEqual([]);
});

test("Keep mine in a clash an older version left saves mine, and the edits after it", async () => {
  const { run, store, stored } = serving("clash", design("Matter", "Desk"));
  await store(design("Tomas", "Desk"));
  const old = new OldQueue("clash", design("Matter", "Desk"), design("Mira", "Desk"), refused);
  old.dirty = true;
  old.clash = { doc: design("Tomas", "Desk"), rev: 5, names: ["Pair · Text"] };
  const editor = await mount(run);
  await editor.show("clash");
  expect(editor.now().save).toEqual({ kind: "clash", names: ["Pair · Text"] });

  await act(async () => editor.now().resolve("mine"));
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira", "Desk", 6]);

  await act(async () => void editor.now().apply(typedDesk("Mira's desk"), "Text"));
  await settle();
  expect(stored()).toEqual(["Mira", "Mira's desk", 7]);
  expect(old.sends).toEqual([]);
});

/** An older version's queue whose save of "Mira" has no answer yet, opened by this version. */
async function openedMidSave(id: string) {
  const server = serving(id, design("Matter", "Desk"));
  const old = new OldQueue(id, design("Matter", "Desk"), design("Mira", "Desk"));
  old.dirty = true;
  void old.flush();
  const editor = await mount(server.run);
  await editor.show(id);
  return { ...server, old, editor };
}

test("a save an older version still had under way that never landed is saved again", async () => {
  const { old, editor, stored } = await openedMidSave("lost");
  await settle();
  expect(stored()).toEqual(["Mira", "Desk", 5]);
  expect(editor.now().save).toEqual({ kind: "saved" });

  // Its late answer says nothing about this version's save.
  await old.answer(refused);
  expect(editor.now().save).toEqual({ kind: "saved" });
  await act(async () => void editor.now().apply(typed("Mira K"), "Text"));
  await settle();
  expect(stored()).toEqual(["Mira K", "Desk", 6]);
  expect(old.sends).toHaveLength(1);
});

test("a save an older version still had under way that landed is not saved twice", async () => {
  const { old, editor, run, store, stored } = await openedMidSave("landed");
  await store(design("Mira", "Desk"));
  await old.answer({ outcome: "answered", ok: true, value: { rev: 5 } });
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(editor.now().canUndo).toBeUndefined();
  expect(run.callsOf(Library.save)).toEqual([]);
  expect(stored()).toEqual(["Mira", "Desk", 5]);
});

test("typing on after a save that landed late is no clash with it", async () => {
  const { old, editor, store, stored } = await openedMidSave("typed-on");
  await act(async () => void editor.now().apply(typed("Mira K"), "Text"));
  await store(design("Mira", "Desk"));
  await old.answer({ outcome: "answered", ok: true, value: { rev: 5 } });
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira K", "Desk", 6]);

  await act(async () => editor.now().undo());
  await settle();
  expect(stored()).toEqual(["Mira", "Desk", 7]);
  expect(editor.now().canUndo).toBeUndefined();
});

test("leaving a file mid-save and coming back keeps what was typed since", async () => {
  const { run, stored } = serving("away", design("Matter", "Desk"));
  const editor = await mount(run);
  await editor.show("away");
  const release = run.hold(Library.save);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  await settle();
  await act(async () => void editor.now().apply(typed("Mira K"), "Text"));
  await editor.show("f1");
  await editor.show("away");
  await act(async () => release());
  await settle();
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira K", "Desk", 6]);
});

async function typedOver(id: string, ...cuts: Cut[]) {
  const server = serving(id, design("Matter", "Desk"), ...cuts);
  const editor = await mount(server.run);
  await editor.show(id);
  await act(async () => void editor.now().apply(typed("Mira"), "Text"));
  return { ...server, editor, sends: () => server.run.callsOf(Library.save).length };
}

test("a save lost with the connection goes again by itself", async () => {
  const { editor, stored, sends } = await typedOver("lost", "before");
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira", "Desk", 5]);
  expect(sends()).toBe(2);
});

test("a save that was stored though its answer was lost isn't stored again", async () => {
  const { editor, stored } = await typedOver("landed", "after");
  await settle();
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira", "Desk", 5]);
  expect(editor.now().canUndo).toBe("Text");
});

test("a lost save joins what someone else saved meanwhile", async () => {
  const { editor, stored } = await typedOver("joined", design("Matter", "Tomas"));
  await settle();
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Mira", "Tomas", 6]);
});

test("a lost save never writes over someone else's change to the same words", async () => {
  const { editor, stored } = await typedOver("asked", design("Tomas", "Desk"));
  await settle();
  await settle();
  expect(editor.now().save.kind).toBe("clash");
  expect(stored()).toEqual(["Tomas", "Desk", 5]);
});

test("a save taken over while under way isn't sent again behind the new one", async () => {
  const { run, editor, stored, sends } = await typedOver("taken", "before");
  const release = run.hold(Library.save);
  await settle();
  await editor.show("f1");
  await editor.show("taken");
  await act(async () => void editor.now().apply(typed("Sara"), "Text"));
  await act(async () => release());
  await settle();
  await settle();
  expect(editor.now().save).toEqual({ kind: "saved" });
  expect(stored()).toEqual(["Sara", "Desk", 5]);
  expect(sends()).toBe(2);
});

test("an edit thrown away while its save is under way isn't sent again", async () => {
  const { run, editor, stored, sends } = await typedOver("thrown", "before");
  const release = run.hold(Library.save);
  await settle();
  await act(async () => editor.now().reload());
  await act(async () => release());
  await settle();
  expect(textOf(editor.now().doc, "pair")).toBe("Matter");
  expect(stored()).toEqual(["Matter", "Desk", 4]);
  expect(sends()).toBe(1);
});

test("a save unanswered twice says so and waits for the person", async () => {
  const { editor, stored, sends } = await typedOver("twice", "before", "before");
  await settle();
  await settle();
  expect(editor.now().save).toEqual({ kind: "failed", message: "Desk didn't answer." });
  expect(textOf(editor.now().doc, "pair")).toBe("Mira");
  expect(stored()).toEqual(["Matter", "Desk", 4]);
  expect(sends()).toBe(2);
});
