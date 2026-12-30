// What reading a saved Version sends and keeps: only what differs from the one the window holds,
// every Version that fits as the plain design still sent, and one Version of a design kept.
import { join } from "node:path";
import { QUARK_LIMITS } from "@matter/sdk";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { type Parts, partsOf, readParts } from "../src/model/parts.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";
import type { Core } from "../src/tools/core.js";
import { decodeDoc } from "../src/tools/shared.js";
import { libraryVersions } from "../src/tools/versions.js";

const screen = (id: string, ...children: Node[]) => ({
  ...{ id, name: id, w: 390, h: 844, x: 0, y: 0 },
  root: { id: "root", type: "frame" as const, children },
});
const words = (text: string, id = "t"): Node => ({ id, type: "text", text });
const chip = (text: string) => ({
  name: text,
  root: { id: "c", type: "frame" as const, children: [words(text)] },
});
const design = (home: string, more: Partial<DesignFile> = {}): DesignFile => ({
  format: 2,
  pages: [
    {
      ...{ id: "p", name: "Page" },
      screens: [screen("home", words(home)), screen("still", words("Still"))],
    },
  ],
  tokens: { modes: ["light"], set: {} },
  components: { chip: chip("Chip"), card: chip("Card") },
  ...more,
});

type Sent = { readonly parts: Parts; readonly over?: number };

/** Versions 1, 2… of each file, the last being the file as it is, read without a store. */
function reading(
  files: Readonly<Record<string, readonly DesignFile[]>>,
  open = Object.keys(files),
) {
  const text = (file: string, rev: number) => JSON.stringify(files[file]?.[rev - 1]) ?? null;
  const versionRead: Core["versionRead"] = new Map();
  const committed: DesignFile[] = [];
  const { version, restore } = libraryVersions({
    db: { version: text },
    lane: { withPermit: <A>(effect: A) => effect },
    library: new Map(
      Object.entries(files).map(([id, { length: rev }]) => [
        id,
        { row: { id, rev }, doc: decodeDoc(text(id, rev) ?? "") },
      ]),
    ),
    followed: new Map(open.map((file) => [file, new Set([{}])])),
    versionRead,
    lastAct: new Map(),
    commit: (_entry: unknown, doc: DesignFile) => Effect.sync(() => committed.push(doc)),
  } as unknown as Core);
  const read = (file: string, rev: number, over?: number) =>
    Effect.runPromise(version({ file, rev, ...(over !== undefined && { over }) })) as Promise<Sent>;
  /** What restoring `rev` over the file as it is makes of it. */
  const restored = async (file: string, rev: number, base: number) => {
    await Effect.runPromise(restore({ file, rev, base }) as Effect.Effect<unknown>);
    return committed.at(-1);
  };
  return { read, restored, versionRead };
}

describe("a Version is sent as what differs from the one the window holds", () => {
  const { chip: held, card } = design("").components ?? {};
  const revs = [
    design("One"),
    design("Two"),
    design("Two", { components: { chip: chip("New"), ...(card && { card }) } }),
    design("Two", { components: { ...(card && { card }), ...(held && { chip: held }) } }),
    design("Now", { components: undefined }),
  ];

  test("and put together again is that Version, to the byte", async () => {
    const { read } = reading({ f: revs });
    let shown: { rev: number; parts: Parts } = { rev: 5, parts: partsOf(revs[4] as DesignFile) };
    const sent: string[][] = [];
    for (const rev of [4, 3, 2, 1, 3]) {
      const answer = await read("f", rev, shown.rev);
      expect(answer.over).toBe(shown.rev);
      sent.push(Object.keys(answer.parts).sort());
      const parts = { ...shown.parts, ...answer.parts };
      expect(JSON.stringify(readParts(parts, shown.parts))).toBe(JSON.stringify(revs[rev - 1]));
      shown = { rev, parts };
    }
    expect(sent).toEqual([
      ["component:card", "component:chip", "components", "keys", "screen:home"],
      ["component:chip", "components"],
      ["component:chip"],
      ["screen:home"],
      ["component:chip", "screen:home"],
    ]);
  });

  test("whole when the window holds none, or one the backend let go", async () => {
    const { read } = reading({ f: revs });
    const whole = { parts: partsOf(revs[0] as DesignFile) };
    expect(await read("f", 1)).toEqual(whole);
    expect(await read("f", 1, 3)).toEqual(whole);
  });

  test("and only what differs is checked: the rest is the object that passed before", async () => {
    const { read, versionRead } = reading({ f: revs });
    await read("f", 2, 5);
    const before = versionRead.get("f")?.doc;
    await read("f", 1, 2);
    const after = versionRead.get("f")?.doc;
    expect(after?.pages[0]?.screens[0]).not.toBe(before?.pages[0]?.screens[0]);
    expect(after?.pages[0]?.screens[1]).toBe(before?.pages[0]?.screens[1]);
    expect(after?.components).toBe(before?.components);
  });
});

test("a Version restored is the one that was shown, not checked again", async () => {
  const { read, restored, versionRead } = reading({ f: [design("One"), design("Two")] });
  await read("f", 1, 2);
  const shown = versionRead.get("f")?.doc;
  const doc = await restored("f", 1, 2);
  expect(JSON.stringify(doc)).toBe(JSON.stringify(design("One")));
  expect(doc?.pages[0]?.screens[0]).toBe(shown?.pages[0]?.screens[0]);
});

describe("the backend keeps one Version of a design, while a window has it open", () => {
  const files = { f: [design("One"), design("Two")], g: [design("Uno"), design("Due")] };

  test("the one read last, so two designs stepped through in turn both send what differs", async () => {
    const { read, versionRead } = reading(files);
    await read("f", 1, 2);
    await read("g", 1, 2);
    expect((await read("f", 2, 1)).over).toBe(1);
    expect((await read("g", 2, 1)).over).toBe(1);
    expect([...versionRead].map(([file, { rev }]) => [file, rev])).toEqual([
      ["f", 2],
      ["g", 2],
    ]);
  });

  test("none of a design no window has open", async () => {
    const { read, versionRead } = reading(files, ["g"]);
    await read("f", 1);
    expect(versionRead.size).toBe(0);
  });
});

const folder = join(import.meta.dirname, "..");
const LONG = 90_000;
const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect);
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** A file in a running quark with `docs` as its Versions, oldest first, the last one its own. */
const stored = (...docs: readonly DesignFile[]) =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const made = yield* quark.agent.call(Design.create, { title: "Desk" });
    const { file } = (typeof made === "string" ? JSON.parse(made) : made) as { file: string };
    const revs: number[] = [];
    for (const doc of docs) {
      const base = revs.at(-1) ?? 1;
      const { rev } = yield* quark.call(Library.save, { file, base, patch: partsOf(doc) });
      yield* quark.call(Library.saveVersion, { file });
      revs.push(rev);
    }
    return { quark, file, revs };
  });

test(
  "what a window read is let go when it closes, and when the design is deleted",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const { quark, file, revs } = yield* stored(design("One"), design("Two"), design("Now"));
          const [one = 0, two = 0] = revs;
          const read = (rev: number, over: number) =>
            Effect.map(quark.call(Library.version, { file, rev, over }), (sent) => sent as Sent);
          /** Opens the design, reads two Versions, closes it, and reads one over the last. */
          const afterClosing = Effect.gen(function* () {
            yield* Effect.scoped(
              Effect.gen(function* () {
                const window = yield* quark.follow(Library.file, { file });
                yield* window.until((open) => open !== null);
                yield* read(two, one);
                expect((yield* read(one, two)).over).toBe(two);
              }),
            );
            // Matter ends a follow a moment after its window.
            yield* Effect.sleep(500);
            return yield* read(two, one);
          });
          let sent = yield* afterClosing;
          for (let tries = 0; sent.over !== undefined && tries < 5; tries++)
            sent = yield* afterClosing;
          expect(sent.over).toBeUndefined();

          const window = yield* quark.follow(Library.file, { file });
          yield* window.until((open) => open !== null);
          yield* read(one, two);
          yield* quark.call(Library.remove, { file });
          yield* quark.call(Library.restoreFile, { file });
          expect((yield* read(two, one)).over).toBeUndefined();
        }),
      ),
    ),
  LONG,
);

/** A design whose `form` is exactly `size` JSON bytes. */
function sized(size: number, form: (doc: DesignFile) => unknown): DesignFile {
  const line = "a".repeat(1900);
  const full = Array.from({ length: 20 }, (_, n) => words(line, `t${n}`));
  // A text takes 4,000 characters, so the last ones are spread over a screen's layers.
  const rest = (text: string) =>
    full.map((_, n) => words(text.slice(n * 4000, (n + 1) * 4000), `t${n}`));
  const of = (screens: number, text: string) =>
    design("", {
      pages: [
        {
          ...{ id: "p", name: "Page" },
          screens: Array.from({ length: screens }, (_, n) =>
            n ? screen(`s${n}`, ...full) : screen("s0", ...rest(text)),
          ),
        },
      ],
    });
  let screens = 1;
  while (bytes(form(of(screens + 1, ""))) <= size) screens++;
  const doc = of(screens, "b".repeat(size - bytes(form(of(screens, "")))));
  expect(bytes(form(doc))).toBe(size);
  return doc;
}

/** The most an answer in parts may take: Matter counts some bytes of its own beside it. */
const room = QUARK_LIMITS.resultBytes - 1024;
const inParts = (doc: DesignFile) => ({ parts: partsOf(doc) });

test(
  "a Version too large in parts comes as the plain design, up to the size Matter takes at all",
  () =>
    run(
      Effect.scoped(
        Effect.gen(function* () {
          const below = sized(room, inParts);
          const above = sized(room + 1, inParts);
          const most = sized(QUARK_LIMITS.resultBytes, (value) => ({ value }));
          const { quark, file, revs } = yield* stored(below, above, most, design("Now"));
          const [first = 0, second = 0, third = 0, now = 0] = revs;
          const read = (rev: number, over?: number) =>
            quark.call(Library.version, { file, rev, ...(over !== undefined && { over }) });
          expect(yield* read(first)).toEqual(inParts(below));
          expect(yield* read(second)).toEqual(above);
          // The largest Matter lets through, asked over a design that shares nothing with it.
          expect(yield* read(third, now)).toEqual(most);
        }),
      ),
    ),
  LONG,
);
