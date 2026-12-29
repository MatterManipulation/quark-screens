// @vitest-environment jsdom
// Two computers on different versions of Screens: a file on the other one says to update both,
// and the window goes on. `before` is what 0.4.4 declared of the members that changed shape.
import { join } from "node:path";
import { defineService } from "@matter/sdk";
import { runQuark, testClient, testPeers, testWindowPort } from "@matter/testing";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { act, type ReactNode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Design, Library, Notes } from "../src/service.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { type Design as DesignHandle, useDesign } from "../ui/editor/useDesign.js";
import { HeldDesign } from "../ui/held/Held.js";
import { views } from "../ui/views.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const before = defineService("library", {
  file: { input: { file: Schema.String }, state: Schema.Any },
  open: { input: { file: Schema.String }, output: Schema.Any },
  save: {
    input: { file: Schema.String, base: Schema.Int, doc: Schema.Json },
    output: Schema.Any,
  },
});

const design = (words: string): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "h", type: "text", text: words }] },
        },
      ],
    },
  ],
});
const fileOf = (title: string) => ({ id: "f1", title, rev: 2, touched: true, proposals: [] });
const UPDATE = "Update Screens on both computers to open this file.";

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

function page() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { container, draw: (element: ReactNode) => act(async () => root.render(element)) };
}

/** A computer's port with the file `f1` listed, and its notes. */
function computer(title: string) {
  const port = testWindowPort();
  const listed = { ...fileOf(title), pages: 1, screens: 1, components: 0, tokens: 0, updated: 1 };
  port.set(Library.files, { files: [listed as never], assets: "/assets", trash: [] });
  port.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  return port;
}

test(
  "a window of 0.4.4 is refused what changed shape here, and its save changes nothing",
  () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
          const made: unknown = yield* quark.agent.call(Design.create, { title: "Plants" });
          const { file } = (typeof made === "string" ? JSON.parse(made) : made) as { file: string };
          const revNow = Effect.map(
            quark.read(Library.files),
            ({ files }) => files.find((item) => item.id === file)?.rev,
          );
          const rev = (yield* revNow) ?? 0;
          const read = yield* quark.follow(before.file, { file });
          expect(yield* Effect.flip(read.until(() => true))).toMatchObject({
            code: "INVALID_INPUT",
          });
          const refused = { code: "UNKNOWN_METHOD" };
          expect(yield* Effect.flip(quark.call(before.open, { file }))).toMatchObject(refused);
          const save = quark.call(before.save, { file, base: rev, doc: design("Old") as never });
          expect(yield* Effect.flip(save)).toMatchObject(refused);
          expect(yield* revNow).toBe(rev);
        }),
      ),
    ),
  90_000,
);

test("a file on a computer with 0.4.4 says to update both, and this computer's files still open", async () => {
  const mac = computer("Mac plants");
  const spark = computer("Spark plants");
  // What 0.4.4 answers: its own `file`, and no state it doesn't have.
  spark.set(
    before.file,
    { ...fileOf("Spark plants"), doc: JSON.stringify(design("Spark words")) },
    { file: "f1" },
  );
  for (const ref of Object.values(Library))
    if (ref.kind === "follow" && !Object.hasOwn(before, ref.member))
      spark.lose(ref, {
        code: "INVALID_INPUT",
        message: "This data is read without extra details.",
      });
  for (const ref of Object.values(Library))
    if (ref.kind === "follow" && ref.member.startsWith("file"))
      mac.set(ref, { ...fileOf("Mac plants"), doc: partsOf(design("Mac words")) } as never);

  const here = { name: "Mac", port: mac, here: true };
  const there = { name: "Spark", port: spark, here: false };
  const { container, draw } = page();
  const client = testClient();
  const editor = (
    <Suspense>
      <EditorPlace params={{ at: "f1" }} client={client} />
    </Suspense>
  );
  const at = { at: { view: "main", params: { at: "f1" } } };
  await draw(testPeers([there, here], { views }).window(editor, at).element);
  expect(container.textContent).toContain(UPDATE);
  await draw(testPeers([here, there], { views }).window(editor, at).element);
  expect(container.textContent).toContain("Mac words");

  const card = (
    <Suspense>
      <HeldDesign id="f1" place="preview" framed open={() => undefined} client={client} />
    </Suspense>
  );
  await draw(testPeers([there, here], { views }).window(card).element);
  expect(container.textContent).toBe(UPDATE);
});

test("Open the latest saves again after an update cut a draft's save off", async () => {
  const seen: { current?: DesignHandle } = {};
  function Probe() {
    seen.current = useDesign("f1", "Spark");
    return null;
  }
  const open = async (port: ReturnType<typeof testWindowPort>) => {
    const { draw } = page();
    const live = { ...fileOf("Plants"), doc: partsOf(design("Plants")) };
    port.set(Library.fileParts, live, { file: "f1" });
    await draw(
      testPeers([{ name: "Spark", port }], { views }).window(
        <Suspense>
          <Probe />
        </Suspense>,
      ).element,
    );
  };
  const type = async (text: string) => {
    await act(async () => {
      seen.current?.apply([{ op: "set", screen: "home", layers: ["h"], fields: { text } }], "Text");
    });
    await act(() => new Promise((done) => setTimeout(done, 320)));
  };
  // The version before: its save is refused, so the draft waits on the page.
  const old = testWindowPort();
  old.fail(Library.savePatch, { code: "UNKNOWN_METHOD", message: "Not offered." });
  await open(old);
  await type("Kept draft");
  expect(seen.current?.save).toEqual({
    kind: "failed",
    message: "Not saved. Update Screens on both computers to save this file.",
  });
  await cleanup?.();

  const updated = testWindowPort();
  updated.on(Library.savePatch, () => ({ rev: 3 }));
  await open(updated);
  expect(JSON.stringify(seen.current?.doc)).toContain("Kept draft");
  expect(seen.current?.save.kind).toBe("failed");
  await act(async () => seen.current?.reload());
  await type("After the update");
  expect(updated.callsOf(Library.savePatch)).toHaveLength(1);
  expect(seen.current?.save.kind).toBe("saved");
});
