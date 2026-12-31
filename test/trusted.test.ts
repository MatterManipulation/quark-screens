// A start reads the designs that passed the check without checking them again, and only those:
// what changed in the store, what never passed and another build's designs are checked as ever.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { applyOps } from "../src/model/edit.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import sample from "../src/sample.json" with { type: "json" };
import { Library } from "../src/service.js";
import { decodeDoc, encode } from "../src/tools/shared.js";
import { CHECKED_FILE, makeChecked } from "../src/tools/trusted.js";

const checks = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/model/validate.js", async (original) => {
  const real = await original<typeof import("../src/model/validate.js")>();
  const checkFile: typeof real.checkFile = (...args) => {
    checks.count++;
    return real.checkFile(...args);
  };
  return { ...real, checkFile };
});

const good = encode(sample);
const broken = encode({ ...sample, start: { screen: "nowhere" } });
/** Rows SQLite takes as JSON that aren't designs this Screens reads. */
const strangers = ["null", "[]", "{}", encode({ ...sample, format: 3 }), broken];

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "screens-checked-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** What a start reading `text` answers, and how many checks it ran. */
const start = (text: string, build?: string) => {
  const designs = makeChecked(dir, build);
  checks.count = 0;
  const doc = designs.read(text);
  return { doc, checks: checks.count, designs };
};

describe("designs that passed the check", () => {
  test("are read as they were, without the check, at the next start", () => {
    const first = start(good);
    expect(first).toMatchObject({ checks: 1, doc: sample });
    // Whether or not the run ended well.
    expect(start(good)).toMatchObject({ checks: 0, doc: sample });
    first.designs.close([]);
    expect(start(good)).toMatchObject({ checks: 0, doc: sample });
  });

  test("a design changed in the store, or never one, is checked at every start", () => {
    start(good).designs.close([]);
    for (const text of [...strangers, ...strangers]) {
      const { doc, checks, designs } = start(text);
      expect({ doc, checks }).toEqual({ doc: undefined, checks: 1 });
      designs.close([JSON.parse(text) as DesignFile]);
    }
  });

  test("another build of Screens checks them again", () => {
    const [older, newer] = [join(dir, "older.js"), join(dir, "newer.js")];
    writeFileSync(older, "rules 1");
    writeFileSync(newer, "rules 2");
    start(good, older).designs.close([]);
    expect(start(good, older).checks).toBe(0);
    expect(start(good, newer).checks).toBe(1);
    expect(start(good, join(dir, "gone.js")).checks).toBe(1);
  });

  test("a design the check rewrites is rewritten at every start", () => {
    const screen = sample.pages[0]?.screens[0];
    if (!screen) throw new Error("The sample has a screen.");
    const { root } = screen;
    const added = { id: "note", type: "text", runs: ["Two ", "words"] };
    const text = encode({
      ...sample,
      pages: [
        { ...sample.pages[0], screens: [{ ...screen, root: { ...root, children: [added] } }] },
      ],
      start: { screen: screen.id },
      links: [],
      journeys: [],
      checks: [],
    });
    const whole = decodeDoc(text);
    expect(encode(whole)).toContain('"text":"Two words"');
    for (let run = 0; run < 2; run++) {
      const { doc, checks, designs } = start(text);
      expect({ doc, checks }).toEqual({ doc: whole, checks: 1 });
      designs.close([]);
    }
  });

  test("an edit's design is known at the next start; one that never passed isn't", () => {
    const { doc, designs } = start(good);
    const ops = [{ op: "tokens", set: { "gap.new": { type: "number", value: 12 } } }];
    const edited = applyOps(doc as DesignFile, ops as never);
    if (!edited.ok) throw new Error(edited.problems[0]?.message);
    const unread = { ...edited.file, start: { screen: "nowhere" } };
    // It passed, but isn't the design its text reads back as.
    const other = checkFile({ ...sample, start: { screen: "today" }, brief: undefined });
    if (!other.ok) throw new Error(other.problems[0]?.message);
    designs.close([edited.file, unread, other.value]);
    expect(start(encode(edited.file)).checks).toBe(0);
    expect(start(encode(unread))).toMatchObject({ doc: undefined, checks: 1 });
    expect(start(encode(other.value)).checks).toBe(1);
  });

  test("without its record, or with a damaged one, a start checks as ever", () => {
    const record = join(dir, CHECKED_FILE);
    start(good).designs.close([]);
    writeFileSync(record, readFileSync(record, "utf8").slice(0, 40));
    expect(start(good)).toMatchObject({ checks: 1, doc: sample });
    rmSync(record);
    mkdirSync(record);
    expect(start(good)).toMatchObject({ checks: 1, doc: sample });
  });
});

test(
  "the quark starts on what it wrote, and skips a design changed behind it as ever",
  () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
          const { id } = yield* quark.call(Library.copy, { file: "sample" });
          const listed = yield* quark.read(Library.files);
          yield* quark.stop;
          const lines = readFileSync(join(quark.dataDir, CHECKED_FILE), "utf8").trim().split("\n");
          expect(lines.length).toBeGreaterThan(0);
          yield* quark.restart;
          expect(yield* quark.read(Library.files)).toEqual(listed);
          for (const text of strangers) {
            yield* quark.stop;
            const db = new Database(join(quark.dataDir, "screens-v2.sqlite"));
            db.prepare("UPDATE files SET doc = ? WHERE id = ?").run(text, id);
            db.close();
            yield* quark.restart;
            const { files } = yield* quark.read(Library.files);
            expect(files.map((file) => file.id)).toEqual(["sample"]);
          }
        }),
      ),
    ),
  120_000,
);
