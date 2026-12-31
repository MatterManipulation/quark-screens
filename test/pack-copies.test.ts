// The hourly check on a store an older Screens left: its Versions and its safety copies are
// packed, and each copy still brings a file back whole.
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { afterEach, expect, test } from "vitest";
import { sourceInCopy } from "../src/archive/copy-source.js";
import { packCopies } from "../src/archive/pack-copies.js";
import { copyFolder, listCopies, takeCopy } from "../src/archive/safety.js";
import { atOnce } from "../src/archive/steps.js";
import { assetId } from "../src/assets.js";
import sample from "../src/sample.json" with { type: "json" };
import { openStore, type Store } from "../src/store.js";
import { STORE_VERSION } from "../src/store-open.js";
import { makeCarry } from "../src/tools/carry.js";
import type { Core } from "../src/tools/core.js";
import { decodeDoc } from "../src/tools/shared.js";
import { libraryTrash, safetyCheck } from "../src/tools/trash.js";
import { backToText, backToVersion, contents, DB, textLeft } from "./packs-fixture.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
/** The stand-in core tells nobody of a change, so nothing the work asks for is missing. */
const run = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  Effect.runPromise(work as Effect.Effect<A, E>);

const picture = Buffer.alloc(64);
picture.set([137, 80, 78, 71, 13, 10, 26, 10]);
picture.writeUInt32BE(120, 16);
picture.writeUInt32BE(80, 20);
const pictureId = assetId(picture);
const [page] = sample.pages;
const design = (n: number) =>
  JSON.stringify({
    ...sample,
    pages: [{ ...page, name: `Page ${n}` }, ...sample.pages.slice(1)],
    assets: { [pictureId]: { name: "desk", type: "image/png", w: 120, h: 80, bytes: 64 } },
  });
const note = (n: number) => ({
  n,
  words: `Note ${n}`,
  at: 1,
  by: { kind: "person", name: "You" },
  where: { screen: "home", mode: "light", version: 1 },
  box: { x: 0, y: 0, w: 1, h: 1 },
  replies: [],
});
const COUNT = 12;

/** The parts of a quark the check and a restore use, on `store`. */
const coreOn = (dataDir: string, db: Store) =>
  run(
    Effect.map(
      Semaphore.make(1),
      (lane) =>
        ({
          dataDir,
          db,
          lane,
          library: new Map(),
          proposals: new Map(),
          announce: () => Effect.void,
        }) as unknown as Core,
    ),
  );

/** A store of text Versions with `copies` safety copies of itself, opened by this Screens. */
async function older(copies: number) {
  const dir = mkdtempSync(join(tmpdir(), "screens-pack-copies-"));
  dirs.push(dir);
  const first = openStore(dir);
  first.create({ id: "f1", title: "Desk", doc: design(1), by: null, touched: true, note: "Made" });
  first.putAsset(pictureId, "image/png", 120, 80, picture, "png");
  for (let n = 2; n <= COUNT; n++)
    first.write("f1", n, design(n), true, {
      by: { kind: "person", name: "You" },
      note: `Edit ${n}`,
      kind: "person",
      saved: n % 2 === 0,
    });
  first.putNotes("f1", [note(1), note(2)]);
  first.close();
  backToText(dir);
  const raw = new Database(join(dir, DB));
  const store = { backup: (target: string) => raw.backup(target) };
  for (let n = 0; n < copies; n++) await takeCopy(dir, "timer", store.backup);
  raw.close();
  return dir;
}
const copyDbs = (dir: string) => listCopies(dir).map(({ name }) => join(dir, "safety", name, DB));

/** All a copy holds of f1, its picture's bytes included. */
function held(dir: string, name: string) {
  const source = sourceInCopy(copyFolder(dir, name) as string, "f1", decodeDoc);
  if (typeof source === "string") throw new Error(source);
  return { ...source, asset: source.asset(pictureId) };
}
const expected = Array.from({ length: COUNT }, (_, i) => design(i + 1));

/** Restores f1 from copy `name` as the window does, and answers what then stands in the store. */
async function restored(dir: string, name: string) {
  const store = openStore(dir);
  try {
    const core = await coreOn(dir, store);
    const { id } = await run(
      libraryTrash(core, makeCarry(core)).restoreCopy({ copy: name, file: "f1" }),
    );
    return {
      doc: store.doc(id),
      versions: store.allVersions(id).map(({ file: _file, ...version }) => version),
      notes: store.notes(id).map((text) => JSON.parse(text)),
      picture: store.assetBytes(pictureId),
    };
  } finally {
    store.close();
  }
}

test("a packed copy holds all it held, and brings the same file back as before", async () => {
  const dir = await older(2);
  const [name = "", other = ""] = listCopies(dir).map((copy) => copy.name);
  const before = held(dir, name);
  expect(before.versions.map((version) => version.doc.toString())).toEqual(expected);
  expect(before.notes).toHaveLength(2);
  expect(before.asset?.bytes).toEqual(picture);
  const unpacked = await restored(dir, name);
  expect(unpacked.versions.map((version) => version.doc.toString())).toEqual(expected);
  expect(unpacked.notes).toEqual([note(1), note(2)]);

  await run(packCopies(dir));
  for (const path of [name, other].map((copy) => join(dir, "safety", copy, DB)))
    expect(textLeft(path)).toBe(0);
  expect(held(dir, name)).toEqual(before);
  expect(held(dir, other)).toEqual(before);
  expect(await restored(dir, name)).toEqual(unpacked);
  // Only the copy is left: no hidden file, and no log of the database it replaced.
  expect(readdirSync(join(dir, "safety", name)).sort()).toEqual(["assets", "copy.json", DB]);
});

test.each([1, 2, 3, 4, 5, 6])("a copy from version %i keeps every row and column", async (at) => {
  const dir = await older(0);
  const store = openStore(dir);
  store.create({ id: "f2", title: "Gone", doc: design(3), by: null, touched: false, note: "Made" });
  store.setDeleted("f2", 5);
  store.write("f1", COUNT + 1, design(1), true, { by: null, note: "Kept", kind: "keep" });
  const asked = { file: "f1", base: 2, baseDoc: design(2), rev: 1, at: 7, doc: design(4) };
  const by = { kind: "outside" as const, name: "Agent" };
  const told = { options: '[{"name":"A"}]', agent: '{"id":"a"}', story: '["Look"]' };
  store.putProposal({ ...asked, id: "p1", by, note: "One", ...told });
  store.putProposal({
    ...asked,
    id: "p0",
    by,
    note: "Two",
    options: null,
    agent: null,
    story: null,
  });
  store.putReview("f1", 3, 9);
  store.close();
  backToText(dir);
  backToVersion(join(dir, DB), at);
  const raw = new Database(join(dir, DB));
  await takeCopy(dir, "timer", (target) => raw.backup(target));
  raw.close();
  const [path = ""] = copyDbs(dir);
  const before = contents(path);
  expect(before.versions).toHaveLength(COUNT + 2);
  expect(before.versions.filter((row) => "saved" in row && row.saved === 1).length).toBe(
    at < 5 ? 1 : 1 + COUNT / 2,
  );
  await run(packCopies(dir));
  expect(textLeft(path)).toBe(0);
  expect(contents(path)).toEqual(before);
  const packed = new Database(path, { readonly: true });
  expect(packed.pragma("user_version", { simple: true })).toBe(STORE_VERSION);
  expect(packed.pragma("foreign_key_check")).toEqual([]);
  packed.close();
});

test("packing a copy takes only the room of the packed one", async () => {
  const dir = await older(1);
  const [path = ""] = copyDbs(dir);
  const [name = ""] = listCopies(dir).map((copy) => copy.name);
  const folder = join(dir, "safety", name);
  const whole = statSync(path).size;
  let most = 0;
  let going = true;
  const look = () => {
    if (!going) return;
    for (const item of readdirSync(folder).filter((entry) => entry.startsWith(".")))
      most = Math.max(most, statSync(join(folder, item), { throwIfNoEntry: false })?.size ?? 0);
    setImmediate(look);
  };
  look();
  await run(packCopies(dir));
  going = false;
  expect(most).toBeGreaterThan(0);
  expect(most).toBeLessThan(whole / 2);
  expect(statSync(path).size).toBeLessThan(whole / 2);
});

test.each([
  ["while the store was being packed", 5],
  ["before the store gave its room back", COUNT],
])("a copy taken %s is packed too", async (_when, steps) => {
  const dir = await older(0);
  const store = openStore(dir);
  const packing = store.packOld();
  for (let n = 0; n < steps; n++) packing.next();
  // One newer than those still text, packed before them.
  store.write("f1", COUNT + 1, design(3), true, { by: null, note: "", kind: "agent" });
  await takeCopy(dir, "timer", store.backup);
  const [path = ""] = copyDbs(dir);
  const before = contents(path);
  const big = statSync(path).size;
  expect(textLeft(path)).toBe(COUNT - steps);
  await run(packCopies(dir));
  expect(statSync(path).size).toBeLessThan(big / 2);
  expect(contents(path)).toEqual(before);
  const at = statSync(path).ino;
  await run(packCopies(dir));
  expect(statSync(path).ino).toBe(at);
  store.close();
});

test("a copy whose packing was cut short is whole, and is packed the next time", async () => {
  const dir = await older(1);
  const [path = ""] = copyDbs(dir);
  const [name = ""] = listCopies(dir).map((copy) => copy.name);
  const before = held(dir, name);
  // What a kill may leave: the hidden file half written, and a log of changes SQLite would play
  // into whatever file is there next.
  const hidden = join(dir, "safety", name, ".packing.sqlite");
  copyFileSync(path, hidden);
  const raw = new Database(hidden);
  raw.pragma("journal_mode = WAL");
  raw.exec("UPDATE versions SET doc = '{}'");
  const log = readFileSync(`${hidden}-wal`);
  raw.close();
  writeFileSync(hidden, readFileSync(path).subarray(0, 20_000));
  writeFileSync(`${hidden}-wal`, log);
  expect(held(dir, name)).toEqual(before);
  await run(packCopies(dir));
  expect(textLeft(path)).toBe(0);
  expect(held(dir, name)).toEqual(before);
  expect(readdirSync(join(dir, "safety", name)).filter((item) => item.startsWith("."))).toEqual([]);
});

test("two Screens packing the same copy at once, one of them stopped, leave it whole", async () => {
  const dir = await older(0);
  const store = openStore(dir);
  // Enough of them that the second is still packing when the first is done.
  for (let n = COUNT + 1; n <= 100; n++)
    store.write("f1", n, design(n), true, { by: null, note: "", kind: "agent" });
  await takeCopy(dir, "timer", store.backup);
  store.close();
  const [path = ""] = copyDbs(dir);
  const before = contents(path);
  const second = Effect.andThen(
    Effect.forEach(Array.from({ length: 80 }), () => Effect.yieldNow),
    packCopies(dir),
  );
  await run(Effect.raceFirst(packCopies(dir), second));
  expect(contents(path)).toEqual(before);
  await run(packCopies(dir));
  expect(textLeft(path)).toBe(0);
  expect(contents(path)).toEqual(before);
  expect(readdirSync(dirname(path)).sort()).toEqual(["assets", "copy.json", DB]);
});

test("a copy that can't be packed stays as it was, and the next is still packed", async () => {
  const dir = await older(2);
  const [first = "", second = ""] = copyDbs(dir);
  const [name = "", other = ""] = listCopies(dir).map((copy) => copy.name);
  const before = held(dir, name);
  // A folder where the hidden file goes: nothing can be written there.
  mkdirSync(join(dir, "safety", name, ".packing.sqlite", "taken"), { recursive: true });
  await run(packCopies(dir));
  expect(textLeft(first)).toBe(COUNT);
  expect(held(dir, name)).toEqual(before);
  expect(textLeft(second)).toBe(0);
  expect(held(dir, other).versions).toEqual(before.versions);
});

/** The version the database at `path` is at. */
const versionAt = (path: string) => {
  const db = new Database(path, { readonly: true });
  const at = db.pragma("user_version", { simple: true });
  db.close();
  return at;
};
const DAY = 24 * 60 * 60 * 1000;

test("the first check keeps the store whole as an older Screens opens it, then packs the rest", async () => {
  const dir = await older(1);
  const before = contents(join(dir, DB));
  const store = openStore(dir);
  const heldFirst: unknown[] = [];
  const packOld = function* () {
    heldFirst.push(...listCopies(dir).map(({ reason }) => reason), versionAt(join(dir, DB)));
    yield* store.packOld();
  };
  const core = await coreOn(dir, { ...store, packOld });
  const carry = makeCarry(core);
  await run(safetyCheck(core, carry));
  expect(heldFirst).toEqual(["update", "timer", STORE_VERSION - 1]);
  const copies = listCopies(dir);
  const [back = "", packed = ""] = copyDbs(dir);
  const asLeft = () => {
    expect(versionAt(back)).toBe(STORE_VERSION - 1);
    expect(textLeft(back)).toBe(COUNT);
    expect(contents(back)).toEqual(before);
  };
  asLeft();
  expect(textLeft(packed)).toBe(0);
  expect(textLeft(join(dir, DB))).toBe(0);
  expect(contents(join(dir, DB))).toEqual(before);
  // The next finds nothing to do; after an edit, the copy it takes is a packed one.
  await run(safetyCheck(core, carry));
  expect(listCopies(dir)).toEqual(copies);
  store.write("f1", COUNT + 1, design(1), true, { by: null, note: "", kind: "agent" });
  await run(safetyCheck(core, carry));
  expect(listCopies(dir).map(({ reason }) => reason)).toEqual(["timer", "update", "timer"]);
  expect(copyDbs(dir).map(textLeft)).toEqual([0, COUNT, 0]);
  asLeft();
  // Put in the store's place, it is the store as it was, and is taken up again from there.
  store.close();
  copyFileSync(back, join(dir, DB));
  const again = openStore(dir);
  expect(again.waiting()).toBe(true);
  expect(again.allVersions("f1").map((version) => version.doc.toString())).toEqual(expected);
  again.close();
});

test("the copy to go back with goes after its days, or is packed while it is the newest", async () => {
  const dir = await older(0);
  const store = openStore(dir);
  const core = await coreOn(dir, store);
  const carry = makeCarry(core);
  await run(safetyCheck(core, carry));
  const [copy] = listCopies(dir);
  if (!copy) throw new Error("no copy");
  const aged = (days: number) =>
    writeFileSync(
      join(dir, "safety", copy.name, "copy.json"),
      JSON.stringify({ ...copy, at: Date.now() - days * DAY }),
    );
  aged(13.9);
  await run(safetyCheck(core, carry));
  expect(copyDbs(dir).map(textLeft)).toEqual([COUNT]);
  aged(14.1);
  await run(safetyCheck(core, carry));
  expect(copyDbs(dir).map(textLeft)).toEqual([0]);
  store.write("f1", COUNT + 1, design(1), true, { by: null, note: "", kind: "agent" });
  await run(safetyCheck(core, carry));
  expect(listCopies(dir).map(({ reason }) => reason)).toEqual(["timer"]);
  store.close();
});

test("a check stopped between its copy and the packing uses that copy the next time", async () => {
  const dir = await older(0);
  const store = openStore(dir);
  const packOld = function* () {
    yield* [];
    throw new Error("stopped");
  };
  const stopped = await coreOn(dir, { ...store, packOld } as Store);
  await run(safetyCheck(stopped, makeCarry(stopped)));
  expect(store.waiting()).toBe(true);
  const made = listCopies(dir);
  expect(made.map(({ reason }) => reason)).toEqual(["update"]);
  const core = await coreOn(dir, store);
  await run(safetyCheck(core, makeCarry(core)));
  expect(listCopies(dir)).toEqual(made);
  expect(textLeft(join(dir, DB))).toBe(0);
  store.close();
});

/** Copy `name` made `days` ago. */
const madeAgo = (dir: string, name: string, days: number) => {
  const file = join(dir, "safety", name, "copy.json");
  const info = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...info, at: Date.now() - days * DAY }));
};

test.each([
  ["a day old", 1.1, false],
  ["past its days", 14.1, false],
  ["already in the newer form", 0, true],
])("an update copy %s isn't the one to go back with: another is made", async (_, days, newer) => {
  const dir = await older(0);
  const store = openStore(dir);
  const before = contents(join(dir, DB));
  const old = await takeCopy(dir, "update", store.backup, { fingerprint: store.fingerprint() });
  madeAgo(dir, old.name, days);
  if (newer) {
    const copy = openStore(join(dir, "safety", old.name));
    atOnce(copy.packOld());
    copy.close();
  }
  const core = await coreOn(dir, store);
  await run(safetyCheck(core, makeCarry(core)));
  const [back] = listCopies(dir);
  expect(back?.reason).toBe("update");
  expect(back?.name).not.toBe(old.name);
  expect(versionAt(copyDbs(dir)[0] ?? "")).toBe(STORE_VERSION - 1);
  expect(contents(copyDbs(dir)[0] ?? "")).toEqual(before);
  expect(textLeft(join(dir, DB))).toBe(0);
  store.close();
});

test("two Screens at once: a copy finished after the other changed the store is thrown away", async () => {
  const dir = await older(0);
  const store = openStore(dir);
  const other = openStore(dir);
  const backup = async (target: string) => {
    // The other Screens makes its copy, changes the store and packs it while this one copies.
    const core = await coreOn(dir, other);
    await run(safetyCheck(core, makeCarry(core)));
    return store.backup(target);
  };
  const core = await coreOn(dir, { ...store, backup });
  await run(safetyCheck(core, makeCarry(core)));
  const updates = listCopies(dir).filter(({ reason }) => reason === "update");
  expect(updates).toHaveLength(1);
  expect(versionAt(join(dir, "safety", updates[0]?.name ?? "", DB))).toBe(STORE_VERSION - 1);
  expect(readdirSync(join(dir, "safety")).filter((name) => name.startsWith("."))).toEqual([]);
  expect(textLeft(join(dir, DB))).toBe(0);
  other.close();
  store.close();
});

test("a copy past its days goes without being packed first", async () => {
  const dir = await older(2);
  const [, last = ""] = listCopies(dir).map((copy) => copy.name);
  madeAgo(dir, last, 15);
  const folder = join(dir, "safety", last);
  const packed: string[] = [];
  const watcher = watch(folder, (_, name) => packed.push(String(name)));
  const store = openStore(dir);
  const core = await coreOn(dir, store);
  await run(safetyCheck(core, makeCarry(core)));
  await new Promise(setImmediate);
  watcher.close();
  expect(packed.filter((name) => name.startsWith(".packing"))).toEqual([]);
  expect(copyFolder(dir, last)).toBeUndefined();
  store.close();
});

test("without room for the copy that comes first the store stays as it was, and old copies make room", async () => {
  const dir = await older(1);
  const store = openStore(dir);
  store.create({ id: "old", title: "Old", doc: design(1), by: null, touched: false, note: "Made" });
  store.setDeleted("old", 1);
  let asked = 0;
  const leftThen: number[] = [];
  const backup = (target: string) => {
    leftThen.push(...copyDbs(dir).map(textLeft));
    return asked++ === 0
      ? Promise.reject(new Error("database or disk is full"))
      : store.backup(target);
  };
  const core = await coreOn(dir, { ...store, backup });
  await expect(run(safetyCheck(core, makeCarry(core)))).rejects.toThrow();
  // The older copy was packed before the full one was tried, and it was tried only once.
  expect(leftThen).toEqual([0]);
  expect(versionAt(join(dir, DB))).toBe(STORE_VERSION - 1);
  expect(textLeft(join(dir, DB))).toBe(COUNT + 1);
  expect(store.row("old")).toBeDefined();
  expect(store.allVersions("f1").map((version) => version.doc.toString())).toEqual(expected);
  await run(safetyCheck(core, makeCarry(core)));
  expect(listCopies(dir).map(({ reason }) => reason)).toContain("update");
  expect(textLeft(join(dir, DB))).toBe(0);
  expect(store.row("old")).toBeUndefined();
  expect(store.allVersions("f1").map((version) => version.doc.toString())).toEqual(expected);
  store.close();
});

test("without room to pack or to shrink, the store reads on and the check does the rest", async () => {
  const dir = await older(1);
  const store = openStore(dir);
  store.create({ id: "old", title: "Old", doc: design(1), by: null, touched: false, note: "Made" });
  store.setDeleted("old", 1);
  const full = (): undefined => {
    throw new Error("database or disk is full");
  };
  const packOld = function* () {
    yield full();
  };
  for (const short of [{ packOld }, { shrink: full }]) {
    const core = await coreOn(dir, { ...store, ...short } as Store);
    await run(safetyCheck(core, makeCarry(core)));
    expect(store.allVersions("f1").map((version) => version.doc.toString())).toEqual(expected);
    // The deleted file past its days went, after a copy; the copies were packed.
    expect(store.row("old")).toBeUndefined();
    for (const { name, reason } of listCopies(dir))
      if (reason !== "update") expect(textLeft(join(dir, "safety", name, DB))).toBe(0);
  }
  store.close();
});
