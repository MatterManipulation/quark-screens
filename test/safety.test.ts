// Safety copies: the store copied whole on a timer and before risky acts, thinned by age, read
// back file by file; an older database is copied before it is updated.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, test } from "vitest";
import { collectBundle } from "../src/archive/collect.js";
import { sourceInCopy } from "../src/archive/copy-source.js";
import {
  type CopyInfo,
  copiesToDrop,
  copyFolder,
  listCopies,
  takeCopy,
} from "../src/archive/safety.js";
import { AlreadyThere, writeFileAt } from "../src/archive/write-file.js";
import sample from "../src/sample.json" with { type: "json" };
import { openStore } from "../src/store.js";
import { STORE_VERSION } from "../src/store-open.js";
import { decodeDoc } from "../src/tools/shared.js";

const dirs: string[] = [];
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "screens-safety-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const doc = JSON.stringify(sample);
const DAY = 24 * 60 * 60 * 1000;
const copy = (name: string, at: number, reason: CopyInfo["reason"] = "timer"): CopyInfo => ({
  name,
  at,
  reason,
  files: [],
});

describe("which copies are kept", () => {
  const now = Date.UTC(2026, 11, 20, 12);
  test("every copy from the last two days, one a day before that, none past fourteen days", () => {
    const copies = [
      copy("a", now - 1 * 60 * 60 * 1000),
      copy("b", now - 30 * 60 * 60 * 1000),
      copy("c", now - 3 * DAY),
      copy("d", now - 3 * DAY - 60 * 60 * 1000),
      copy("e", now - 15 * DAY),
    ];
    expect(copiesToDrop(copies, now).sort()).toEqual(["d", "e"]);
  });
  test("a copy taken before an act stays its fourteen days; the newest always stays", () => {
    const copies = [
      copy("newest", now - 60 * 60 * 1000),
      copy("timer", now - 3 * DAY),
      copy("before-delete", now - 3 * DAY - 60 * 60 * 1000, "delete"),
      copy("timer-earlier", now - 3 * DAY - 2 * 60 * 60 * 1000),
    ];
    expect(copiesToDrop(copies, now)).toEqual(["timer-earlier"]);
    expect(copiesToDrop([copy("only", now - 40 * DAY)], now)).toEqual([]);
  });
});

describe("a safety copy", () => {
  test("holds the database and every picture, and brings one file back", async () => {
    const dir = fresh();
    const store = openStore(dir);
    store.create({ id: "f1", title: "Studio desk", doc, by: null, touched: true, note: "Made" });
    store.putNotes("f1", [{ n: 1 }]);
    writeFileSync(join(dir, "assets", "p-1.png"), "picture");
    const made = await takeCopy(dir, "delete", (target) => store.backup(target), {
      about: "Studio desk",
      fingerprint: store.fingerprint(),
    });
    store.close();
    expect(made).toMatchObject({ reason: "delete", about: "Studio desk" });
    expect(made.files).toEqual([{ id: "f1", title: "Studio desk" }]);
    expect(listCopies(dir).map((item) => item.name)).toEqual([made.name]);
    // Nothing half-made is left beside it.
    expect(readdirSync(join(dir, "safety"))).toEqual([made.name]);
    const folder = copyFolder(dir, made.name);
    expect(folder).toBeDefined();
    expect(copyFolder(dir, "../../etc")).toBeUndefined();
    const source = sourceInCopy(folder as string, "f1", decodeDoc);
    if (typeof source === "string") throw new Error(source);
    expect(source).toMatchObject({ title: "Studio desk", rev: 1, touched: true });
    expect(source.versions).toHaveLength(1);
    expect(collectBundle(source)).toMatchObject({ ok: true });
    expect(sourceInCopy(folder as string, "nope", decodeDoc)).toBe(
      "That file isn't in this safety copy.",
    );
  });

  test("an older database is copied whole before it is updated, then opens at this version", () => {
    const dir = fresh();
    const first = openStore(dir);
    first.create({ id: "f1", title: "Mira's app", doc, by: null, touched: false, note: "Made" });
    first.close();
    // Back to how version 3 left it.
    const raw = new Database(join(dir, "screens-v2.sqlite"));
    raw.exec(
      "UPDATE versions SET doc = (SELECT doc FROM files WHERE id = file); DROP TABLE packs; ALTER TABLE proposals DROP COLUMN agent; ALTER TABLE proposals DROP COLUMN story; ALTER TABLE files DROP COLUMN deleted; ALTER TABLE versions DROP COLUMN saved;",
    );
    raw.pragma("user_version = 3");
    raw.close();
    const store = openStore(dir);
    expect(store.files().map((file) => file.title)).toEqual(["Mira's app"]);
    store.close();
    const copies = listCopies(dir);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({
      reason: "update",
      files: [{ id: "f1", title: "Mira's app" }],
    });
    const old = new Database(join(dir, "safety", copies[0]?.name ?? "", "screens-v2.sqlite"), {
      readonly: true,
    });
    expect(old.pragma("user_version", { simple: true })).toBe(3);
    old.close();
    const now = new Database(join(dir, "screens-v2.sqlite"), { readonly: true });
    expect(now.pragma("user_version", { simple: true })).toBe(STORE_VERSION);
    now.close();
  });
});

describe("Deleted in the store", () => {
  test("a deleted file leaves the list, keeps everything, and comes back", () => {
    const store = openStore(fresh());
    store.create({ id: "f1", title: "Tomas", doc, by: null, touched: false, note: "Made" });
    store.putNotes("f1", [{ n: 1 }]);
    const before = store.fingerprint();
    store.setDeleted("f1", 5);
    expect(store.fingerprint()).not.toBe(before);
    expect(store.files()).toEqual([]);
    expect(store.trash()).toMatchObject([{ id: "f1", title: "Tomas", deleted: 5 }]);
    expect(store.notes("f1")).toHaveLength(1);
    expect(store.allVersions("f1")).toHaveLength(1);
    store.setDeleted("f1", null);
    expect(store.files().map((file) => file.id)).toEqual(["f1"]);
    expect(store.trash()).toEqual([]);
    store.close();
  });
});

test("a Version marked as saved is a change the next safety copy must hold", () => {
  const store = openStore(fresh());
  store.create({ id: "f1", title: "Tomas", doc, by: null, touched: false, note: "Made" });
  const before = store.fingerprint();
  store.markSaved("f1", 1);
  expect(store.fingerprint()).not.toBe(before);
  store.close();
});

describe("an import lands whole or not at all", () => {
  test("a failed import leaves no rows and none of the picture files it wrote", () => {
    const dir = fresh();
    const store = openStore(dir);
    store.create({ id: "f1", title: "Mira", doc, by: null, touched: false, note: "Made" });
    const picture = { id: "p-new", type: "image/png", w: 1, h: 1, extension: "png" };
    const row = {
      id: "f2",
      title: "Tomas",
      rev: 3,
      touched: true,
      doc,
      versions: [
        { rev: 2, at: 1, by: null, note: "a", kind: "agent" as const, doc: Buffer.from(doc) },
      ],
      notes: [],
      assets: [{ ...picture, bytes: new Uint8Array([1, 2, 3]) }],
    };
    // A file ID already taken fails the transaction after the picture's row went in.
    expect(() => store.importFile({ ...row, id: "f1" })).toThrow();
    expect(store.row("f1")).toMatchObject({ title: "Mira" });
    expect(store.asset("p-new")).toBeUndefined();
    expect(existsSync(join(dir, "assets", "p-new.png"))).toBe(false);
    // The same import, whole, lands with its picture.
    store.importFile(row);
    expect(store.row("f2")).toMatchObject({ title: "Tomas", rev: 3 });
    expect(store.asset("p-new")).toMatchObject({ bytes: 3 });
    expect(existsSync(join(dir, "assets", "p-new.png"))).toBe(true);
    store.close();
  });
});

describe("saving a .screens file", () => {
  test("never replaces a file nobody approved replacing; replaces one that was", async () => {
    const dir = fresh();
    const path = join(dir, "Studio.screens");
    writeFileSync(path, "kept");
    await expect(writeFileAt(path, new Uint8Array([1]), false)).rejects.toBeInstanceOf(
      AlreadyThere,
    );
    expect(readFileSync(path, "utf8")).toBe("kept");
    await writeFileAt(path, strBytes("new"), true);
    expect(readFileSync(path, "utf8")).toBe("new");
    await writeFileAt(join(dir, "Fresh.screens"), strBytes("one"), false);
    expect(readFileSync(join(dir, "Fresh.screens"), "utf8")).toBe("one");
    // Nothing half-written is left beside them.
    expect(readdirSync(dir).filter((name) => name.endsWith(".part"))).toEqual([]);
  });
});

function strBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
