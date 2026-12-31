// Notes are kept in SQLite beside the file: a version 2 database gains the tables, and
// deleting a file takes its notes and review with it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, test } from "vitest";
import { openStore } from "../src/store.js";

const dirs: string[] = [];
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "screens-notes-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const doc = JSON.stringify({ format: 2, tokens: { modes: ["light"], set: {} }, pages: [] });

describe("notes in the store", () => {
  test("a version 2 database gains notes and reviews, its files untouched", () => {
    const dir = fresh();
    const first = openStore(dir);
    first.create({ id: "f1", title: "Studio desk", doc, by: null, touched: false, note: "Made" });
    first.close();
    // Back to how version 2 left it.
    const raw = new Database(join(dir, "screens-v2.sqlite"));
    raw.exec(
      "UPDATE versions SET doc = (SELECT doc FROM files WHERE id = file); DROP TABLE packs; ALTER TABLE proposals DROP COLUMN agent; ALTER TABLE proposals DROP COLUMN story; DROP TABLE notes; DROP TABLE reviews; ALTER TABLE files DROP COLUMN deleted; ALTER TABLE versions DROP COLUMN saved;",
    );
    raw.pragma("user_version = 2");
    raw.close();

    const store = openStore(dir);
    expect(store.files().map((file) => file.title)).toEqual(["Studio desk"]);
    store.putNotes("f1", [{ n: 1 }, { n: 2 }]);
    expect(store.notes("f1").map((text) => JSON.parse(text).n)).toEqual([1, 2]);
    store.putReview("f1", 4, 10);
    expect(store.review("f1")).toEqual({ rev: 4, at: 10 });
    expect(store.reviews()).toEqual([{ file: "f1", rev: 4, at: 10 }]);
    store.close();
  });

  test("a newer database is refused", () => {
    const dir = fresh();
    openStore(dir).close();
    const raw = new Database(join(dir, "screens-v2.sqlite"));
    raw.pragma("user_version = 99");
    raw.close();
    expect(() => openStore(dir)).toThrow(/newer Screens/);
  });

  test("a note is replaced by number, dropped alone, and goes with its file", () => {
    const store = openStore(fresh());
    store.create({ id: "f1", title: "Mira", doc, by: null, touched: false, note: "Made" });
    store.putNotes("f1", [{ n: 1 }]);
    store.putNotes("f1", [{ n: 1, words: "again" } as { n: number }, { n: 2 }]);
    expect(store.notes("f1").map((text) => JSON.parse(text))).toEqual([
      { n: 1, words: "again" },
      { n: 2 },
    ]);
    store.dropNote("f1", 1);
    expect(store.notes("f1")).toHaveLength(1);
    store.putReview("f1", 1, 1);
    // Deleted for good (not moved to Deleted): its notes and review go with it.
    store.remove("f1");
    expect(store.notes("f1")).toEqual([]);
    expect(store.review("f1")).toBeUndefined();
    store.close();
  });
});
