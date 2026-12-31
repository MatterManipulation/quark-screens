// Versions kept packed (src/store-pack.ts): each reads back as written whatever happens
// between, and a damaged one is an error, never another design.
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, test } from "vitest";
import { listCopies } from "../src/archive/safety.js";
import { atOnce } from "../src/archive/steps.js";
import { openStore } from "../src/store.js";
import { STORE_VERSION, upgrade } from "../src/store-open.js";
import { versionPacks, versionReader } from "../src/store-pack.js";
import { backToText, DB, textLeft } from "./packs-fixture.js";

const dirs: string[] = [];
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "screens-packs-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
// Too varied to pack small alone, as a real design is: an edit packs small only against it.
const varied = (seed: string) =>
  Array.from({ length: 400 }, (_, i) => createHash("sha256").update(`${seed}${i}`).digest("hex"));
const layers = varied("a");
const moved = varied("b");
/** Design `n`: one layer edited, and every ninth moves so far that it starts a new key. */
const design = (n: number) =>
  JSON.stringify({ pages: [], text: (n % 18 < 9 ? layers : moved).with(n, `edit ${n}`) });
const file = { id: "f1", title: "Tomas", by: null, touched: false, note: "Made" };
const made = { by: null, note: "", kind: "agent" as const };
const designs = (count: number) => Array.from({ length: count }, (_, i) => design(i + 1));
/** A store in `dir` with `count` Versions of f1. */
const filled = (dir: string, count: number) => {
  const store = openStore(dir);
  store.create({ ...file, doc: design(1) });
  for (let n = 2; n <= count; n++) store.write("f1", n, design(n), false, made);
  return store;
};
const docs = (store: ReturnType<typeof openStore>, id = "f1") =>
  store.allVersions(id).map((version) => version.doc.toString());

describe("a Version kept packed", () => {
  test("reads back as written, one by one and all together, across keys", () => {
    const dir = fresh();
    const store = filled(dir, 40);
    for (let n = 1; n <= 40; n++) expect(store.version("f1", n)).toBe(design(n));
    expect(docs(store)).toEqual(designs(40));
    store.close();
    const raw = new Database(join(dir, DB), { readonly: true });
    const keys = raw.prepare("SELECT count(*) FROM packs WHERE key IS NULL").pluck().get();
    expect(keys).toBe(5);
    raw.close();
  });

  test("cut again at its revision holds the design saved last, as do those after it", () => {
    const store = filled(fresh(), 3);
    // Revision 9 is a key; the same revision is saved again with another design, then built on.
    store.write("f1", 9, design(9), false, made);
    expect(store.version("f1", 9)).toBe(design(9));
    store.write("f1", 9, design(4), false, { ...made, note: "again", saved: true });
    store.write("f1", 10, design(10), false, made);
    store.write("f1", 11, design(11), false, made);
    expect(docs(store)).toEqual([1, 2, 3, 4, 10, 11].map(design));
    expect(store.versionRow("f1", 9)).toMatchObject({ note: "again", saved: true });
    store.close();
  });

  test("of an ID used again after its file is gone is the new file's own", () => {
    const store = openStore(fresh());
    for (const word of ["first", "second"]) {
      const edited = (n: number) =>
        JSON.stringify({ pages: [], text: layers.with(200, word).with(0, `L${n}`) });
      store.create({ ...file, doc: edited(1) });
      for (let n = 2; n <= 5; n++) store.write("f1", n, edited(n), false, made);
      for (let n = 1; n <= 5; n++) expect(store.version("f1", n)).toBe(edited(n));
      store.remove("f1");
    }
    store.close();
  });
});

describe("a key other Versions are packed against", () => {
  test("can't be replaced or taken away, and the file goes whole all the same", () => {
    const dir = fresh();
    const store = filled(dir, 12);
    // Revision 1 is the key of 2 to 8; 9 starts another.
    expect(() => store.write("f1", 1, design(5), false, made)).toThrow(/FOREIGN KEY/);
    expect(store.doc("f1")).toBe(design(12));
    expect(docs(store)).toEqual(designs(12));
    const raw = new Database(join(dir, DB));
    expect(() => raw.exec("DELETE FROM packs WHERE rev = 9")).toThrow(/FOREIGN KEY/);
    store.write("f1", 12, design(4), false, { ...made, note: "again" });
    expect(docs(store)).toEqual([...designs(11), design(4)]);
    store.create({ ...file, id: "f2", doc: design(5) });
    store.remove("f1");
    expect(raw.prepare("SELECT file, rev FROM packs").all()).toEqual([{ file: "f2", rev: 1 }]);
    raw.close();
    store.close();
  });

  test("comes in with a file whatever order its Versions are in", () => {
    const store = openStore(fresh());
    const orders = {
      up: Array.from({ length: 20 }, (_, i) => i + 1),
      down: Array.from({ length: 20 }, (_, i) => 20 - i),
      mixed: Array.from({ length: 20 }, (_, i) => ((i * 7) % 20) + 1),
    };
    for (const [id, order] of Object.entries(orders)) {
      const versions = order.map((rev) => ({
        ...made,
        rev,
        at: rev,
        doc: Buffer.from(design(rev)),
      }));
      const row = {
        id,
        title: id,
        rev: 20,
        touched: false,
        doc: design(20),
        notes: [],
        assets: [],
      };
      store.importFile({ ...row, versions });
      expect(docs(store, id)).toEqual(designs(20));
      store.write(id, 21, design(21), false, made);
      expect(docs(store, id)).toEqual(designs(21));
      store.remove(id);
    }
    store.close();
  });
});

describe("a store from before Versions were packed", () => {
  test("opens and works as it was left, until its Versions are packed", () => {
    const dir = fresh();
    filled(dir, 12).close();
    backToText(dir);
    const version = () => {
      const raw = new Database(join(dir, DB), { readonly: true });
      const at = raw.pragma("user_version", { simple: true });
      raw.close();
      return at;
    };
    const store = openStore(dir);
    expect(store.waiting()).toBe(true);
    // Every way a Version comes in keeps it as an older Screens reads it.
    store.write("f1", 13, design(13), false, made);
    store.create({ ...file, id: "f2", doc: design(2) });
    const carried = { ...made, rev: 4, at: 4, doc: Buffer.from(design(4)) };
    const row = { id: "f3", title: "f3", rev: 4, touched: false, doc: design(4) };
    store.importFile({ ...row, versions: [carried], notes: [], assets: [] });
    store.shrink();
    const same = () => {
      expect(docs(store)).toEqual(designs(13));
      expect(store.version("f1", 13)).toBe(design(13));
      expect(docs(store, "f2")).toEqual([design(2)]);
      expect(docs(store, "f3")).toEqual([design(4)]);
    };
    same();
    expect(listCopies(dir)).toEqual([]);
    expect(version()).toBe(STORE_VERSION - 1);
    expect(textLeft(join(dir, DB))).toBe(15);
    atOnce(store.packOld());
    expect(store.waiting()).toBe(false);
    same();
    store.close();
    expect(version()).toBe(STORE_VERSION);
    expect(textLeft(join(dir, DB))).toBe(0);
  });

  test("cut short after any step holds every Version whole, and is packed from there", () => {
    const dir = fresh();
    filled(dir, 12).close();
    backToText(dir);
    const store = openStore(dir);
    const steps = store.packOld();
    const left: number[] = [];
    for (let done = false; !done; ) {
      // What a kill leaves: the files as they are, the log never played in.
      const cut = fresh();
      for (const end of ["", "-wal"]) copyFileSync(join(dir, DB + end), join(cut, DB + end));
      left.push(textLeft(join(cut, DB)));
      const again = openStore(cut);
      expect(docs(again)).toEqual(designs(12));
      atOnce(again.packOld());
      again.shrink();
      expect(docs(again)).toEqual(designs(12));
      again.close();
      expect(textLeft(join(cut, DB))).toBe(0);
      done = steps.next().done === true;
    }
    expect(left).toEqual(Array.from({ length: 13 }, (_, n) => 12 - n));
    store.close();
  });

  test("keeps the text of a Version whose pack reads back otherwise by a single byte", () => {
    const dir = fresh();
    filled(dir, 3).close();
    backToText(dir);
    const raw = new Database(join(dir, DB));
    // Bytes that are no UTF-8 read as the same words as others do: only the bytes tell.
    const odd = Buffer.concat([Buffer.from('{"a":"'), Buffer.from([0xff]), Buffer.from('"}')]);
    raw.prepare("UPDATE versions SET doc = CAST(? AS TEXT) WHERE rev = 2").run(odd);
    upgrade(raw, STORE_VERSION - 1);
    atOnce(versionPacks(raw).packOld());
    const read = versionReader(raw, "f1").bytesAt;
    const at = raw.prepare("SELECT CAST(doc AS BLOB) FROM versions WHERE rev = ?").pluck();
    expect(read(2, at.get(2) as Buffer)).toEqual(odd);
    raw.close();
  });

  test("is packed on from where it stopped, beside new Versions and a file deleted for good", () => {
    const dir = fresh();
    const first = filled(dir, 12);
    for (const id of ["f0", "f2"]) first.create({ ...file, id, doc: design(3) });
    first.close();
    backToText(dir);
    const store = openStore(dir);
    const steps = store.packOld();
    for (let n = 0; n < 6; n++) steps.next();
    store.close();
    const again = openStore(dir);
    expect(docs(again)).toEqual(designs(12));
    const rest = again.packOld();
    rest.next();
    // The newest old Version saved again before its turn, a new one, a file gone before its own.
    again.write("f1", 12, design(12), false, { ...made, note: "again" });
    again.write("f1", 13, design(13), false, made);
    again.remove("f2");
    expect(docs(again)).toEqual(designs(13));
    atOnce(rest);
    again.shrink();
    expect(docs(again)).toEqual(designs(13));
    expect(docs(again, "f0")).toEqual([design(3)]);
    again.close();
    expect(textLeft(join(dir, DB))).toBe(0);
  });

  test("copied while it is being packed gives a whole copy", async () => {
    const dir = fresh();
    filled(dir, 40).close();
    backToText(dir);
    const store = openStore(dir);
    const target = join(fresh(), DB);
    const steps = store.packOld();
    for (let n = 0; n < 5; n++) steps.next();
    const copied = store.backup(target);
    // SQLite copies 100 pages a turn: the rest is packed between its turns.
    for (let done = false; !done; ) {
      done = steps.next().done === true;
      await new Promise(setImmediate);
    }
    await copied;
    store.close();
    const copy = new Database(target, { readonly: true });
    const read = versionReader(copy, "f1").at;
    const rows = copy.prepare("SELECT rev, doc FROM versions ORDER BY rev").all() as {
      rev: number;
      doc: string;
    }[];
    expect(rows.map((row) => read(row.rev, row.doc))).toEqual(designs(40));
    copy.close();
  });

  test("on a full disk stays readable, and is packed once there is room", () => {
    const dir = fresh();
    filled(dir, 12).close();
    backToText(dir);
    const db = new Database(join(dir, DB));
    upgrade(db, STORE_VERSION - 1);
    const all = () => {
      const read = versionReader(db, "f1").at;
      const rows = db.prepare("SELECT rev, doc FROM versions ORDER BY rev").all();
      return (rows as { rev: number; doc: string }[]).map((row) => read(row.rev, row.doc));
    };
    db.exec("VACUUM");
    // SQLite may take no page more: it fails as it does on a full disk.
    const pages = Number(db.pragma("page_count", { simple: true }));
    db.pragma(`max_page_count = ${pages}`);
    const packs = versionPacks(db);
    expect(() => atOnce(packs.packOld())).toThrow(/full/);
    expect(all()).toEqual(designs(12));
    db.pragma(`max_page_count = ${pages * 2}`);
    atOnce(packs.packOld());
    expect(packs.anyOld()).toBe(false);
    expect(all()).toEqual(designs(12));
    db.close();
  });
});

describe("a damaged pack", () => {
  /** A store of two files, damaged by `harm` while closed. */
  const damaged = (harm: (raw: Database.Database) => void) => {
    const dir = fresh();
    const first = filled(dir, 12);
    first.create({ ...file, id: "f2", doc: design(5) });
    first.close();
    const raw = new Database(join(dir, DB));
    harm(raw);
    raw.close();
    return openStore(dir);
  };
  const bytesOf = (raw: Database.Database, rev: number) =>
    raw.prepare("SELECT bytes FROM packs WHERE file = 'f1' AND rev = ?").pluck().get(rev) as Buffer;
  const setBytes = (raw: Database.Database, rev: number, bytes: Buffer) =>
    raw.prepare("UPDATE packs SET bytes = ? WHERE file = 'f1' AND rev = ?").run(bytes, rev);

  test("is an error at every byte it could be wrong in, never another design", () => {
    const dir = fresh();
    filled(dir, 3).close();
    const raw = new Database(join(dir, DB));
    const read = () => versionReader(raw, "f1").at(2, "null");
    const whole = bytesOf(raw, 2);
    const wrong: number[] = [];
    for (let at = 0; at < whole.length; at++)
      for (const bytes of [
        Buffer.from(whole.map((byte, i) => (i === at ? byte ^ 0x10 : byte))),
        whole.subarray(0, at),
      ]) {
        setBytes(raw, 2, bytes);
        try {
          // A bit zstd doesn't use may change nothing; anything else must not read.
          if (read() !== design(2)) wrong.push(at);
        } catch {}
      }
    expect(wrong).toEqual([]);
    raw.close();
  });

  test("leaves the other Versions, the other files and new edits as they were", () => {
    const store = damaged((raw) => setBytes(raw, 1, Buffer.from(bytesOf(raw, 1)).fill(7, 40, 60)));
    // Revision 1 is the key of 2 to 8; 9 starts another.
    for (let n = 1; n <= 8; n++)
      expect(() => store.version("f1", n)).toThrow(/Version 1 .* damaged/);
    for (let n = 9; n <= 12; n++) expect(store.version("f1", n)).toBe(design(n));
    expect(store.version("f2", 1)).toBe(design(5));
    expect(store.doc("f1")).toBe(design(12));
    store.close();
  });

  test("of the newest key still lets its file be edited, each new Version whole", () => {
    const store = damaged((raw) => setBytes(raw, 9, Buffer.from("not a pack")));
    expect(() => store.version("f1", 12)).toThrow();
    for (let n = 13; n <= 15; n++) store.write("f1", n, design(n), false, made);
    for (let n = 13; n <= 15; n++) expect(store.version("f1", n)).toBe(design(n));
    store.close();
  });

  test("that is gone is an error that names the Version, never a blank design", () => {
    const store = damaged((raw) => raw.exec("DELETE FROM packs WHERE file = 'f1' AND rev = 12"));
    expect(() => store.version("f1", 12)).toThrow(/Version 12 .* damaged/);
    expect(() => store.allVersions("f1")).toThrow(/Version 12 .* damaged/);
    expect(store.version("f1", 11)).toBe(design(11));
    store.close();
  });
});
