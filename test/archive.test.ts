// The portable file (.screens): a design goes out whole and comes back the same, and a damaged
// or foreign archive is refused with one plain line before anything is written.
import { createHash } from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, test } from "vitest";
import { collectBundle, type Source } from "../src/archive/collect.js";
import type { Bundle } from "../src/archive/format.js";
import { packBundle } from "../src/archive/pack.js";
import { unpackArchive } from "../src/archive/unpack.js";
import { handedOver, holdsWords } from "../src/archive/words.js";
import { assetId } from "../src/assets.js";
import type { DesignFile } from "../src/model/types.js";
import sample from "../src/sample.json" with { type: "json" };

/** A PNG header Screens reads the size from (w × h). */
function png(w: number, h: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  bytes[40] = seed;
  return bytes;
}

const picture = png(4, 3, 1);
const old = png(2, 2, 2);
const pictureId = assetId(picture);
const oldId = assetId(old);

const doc = {
  ...(sample as unknown as DesignFile),
  assets: { [pictureId]: { name: "Studio desk.png", type: "image/png", w: 4, h: 3, bytes: 64 } },
} as DesignFile;

/** A note as the store keeps it. */
const note = (n: number, crop?: string) => ({
  n,
  words: "Bigger, Tomas?",
  by: { kind: "person", name: "Mira" },
  at: 1000,
  where: { screen: "welcome", mode: "light", version: 7, from: "board" },
  box: { x: 0, y: 0, w: 40, h: 20 },
  replies: [],
  ...(crop && { crop }),
});

const source = (over: Partial<Source> = {}): Source => ({
  title: "Studio desk, Mira & Tomas.",
  rev: 7,
  touched: true,
  doc,
  versions: [
    {
      rev: 3,
      at: 1000,
      by: { kind: "person", name: "You" },
      note: "Before the dock",
      kind: "person",
      doc: Buffer.from(
        JSON.stringify({
          ...doc,
          assets: { [oldId]: { name: "old.png", type: "image/png", w: 2, h: 2, bytes: 64 } },
        }),
      ),
    },
  ],
  notes: [JSON.stringify(note(1, "p-missing")), JSON.stringify(note(2, oldId))],
  asset: (id) =>
    id === pictureId
      ? { type: "image/png", bytes: picture }
      : id === oldId
        ? { type: "image/png", bytes: old }
        : undefined,
  ...over,
});

function bundle(): Bundle {
  const collected = collectBundle(source());
  if (!collected.ok) throw new Error(collected.reason);
  return collected.bundle;
}

const packed = () => packBundle(bundle(), "0.1.0", new Date(Date.UTC(2026, 11, 6))).bytes;

/** The archive with one entry changed (or dropped, with undefined). */
function altered(
  bytes: Uint8Array,
  name: string,
  change: (entry: Uint8Array) => Uint8Array | undefined,
) {
  const entries = unzipSync(bytes);
  const entry = entries[name];
  if (!entry) throw new Error(`no ${name}`);
  const next = change(entry);
  const { [name]: _gone, ...rest } = entries;
  return zipSync(next ? { ...rest, [name]: next } : rest);
}

describe("collecting a file", () => {
  test("carries the design's pictures and the Versions' own; names what was lost before", () => {
    const collected = collectBundle(source());
    expect(collected.ok).toBe(true);
    if (!collected.ok) return;
    expect([...collected.bundle.assets.keys()].sort()).toEqual([oldId, pictureId].sort());
    // A note whose still is gone keeps its words, without the still.
    expect(collected.notCarried).toEqual(["note 1's picture"]);
    expect(collected.bundle.notes).toEqual([note(1), note(2, oldId)]);
  });
  test("leaves out a Version it can't carry whole, and names it, so the archive opens", () => {
    const broken = source({
      versions: [
        ...source().versions,
        {
          rev: 4,
          at: 2000,
          by: null,
          note: "Broken",
          kind: "agent",
          doc: Buffer.from('{"format":9}'),
        },
        {
          rev: 5,
          at: 3000,
          by: null,
          note: "Lost picture",
          kind: "agent",
          doc: Buffer.from(
            JSON.stringify({
              ...doc,
              assets: { "p-gone": { name: "gone.png", type: "image/png", w: 1, h: 1, bytes: 1 } },
            }),
          ),
        },
      ],
    });
    const collected = collectBundle(broken);
    if (!collected.ok) throw new Error(collected.reason);
    expect(collected.bundle.versions.map((v) => v.rev)).toEqual([3]);
    expect(collected.notCarried).toEqual(["Version 4", "Version 5", "note 1's picture"]);
    const packed = packBundle(collected.bundle, "0.1.0", new Date()).bytes;
    expect(unpackArchive(packed).ok).toBe(true);
  });
  test("holds each Version as the bytes it came in, so hundreds of large ones fit in memory", () => {
    const from = source();
    const collected = collectBundle(from);
    if (!collected.ok) throw new Error(collected.reason);
    expect(collected.bundle.versions[0]?.doc).toBe(from.versions[0]?.doc);
  });
  test("refuses when a picture the design draws is missing", () => {
    expect(collectBundle(source({ asset: () => undefined }))).toEqual({
      ok: false,
      reason: "A picture it uses is missing: Studio desk.png.",
    });
  });
});

describe("a .screens archive", () => {
  test("comes back whole: design, Versions, notes, pictures by their IDs", () => {
    const result = unpackArchive(packed());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bundle.doc).toEqual(doc);
    expect(result.bundle.title).toBe("Studio desk, Mira & Tomas.");
    expect(result.bundle.rev).toBe(7);
    expect(result.bundle.touched).toBe(true);
    expect(result.bundle.versions).toEqual(source().versions);
    expect(result.bundle.notes).toEqual([note(1), note(2, oldId)]);
    expect(result.bundle.assets.get(pictureId)?.bytes).toEqual(picture);
    expect(result.manifest.counts).toMatchObject({ pictures: 2, versions: 1, notes: 2 });
    expect(holdsWords(result.manifest.counts)).toBe(
      `${result.manifest.counts.screens} screens, 2 pictures, 1 Version, 2 notes`,
    );
  });

  test("lays out a manifest first, with every part's hash", () => {
    const entries = unzipSync(packed());
    expect(Object.keys(entries)[0]).toBe("manifest.json");
    const manifest = JSON.parse(strFromU8(entries["manifest.json"] as Uint8Array));
    expect(manifest).toMatchObject({ format: 2, kind: "screens-file", screens: "0.1.0" });
    expect(manifest.assets.map((a: { id: string }) => a.id).sort()).toEqual(
      [oldId, pictureId].sort(),
    );
    expect(Object.keys(entries).sort()).toEqual(
      [
        "manifest.json",
        "doc.json",
        "notes.json",
        "versions/3.json",
        `assets/${oldId}.png`,
        `assets/${pictureId}.png`,
      ].sort(),
    );
  });

  test("one byte changed in a picture is refused", () => {
    const bad = altered(packed(), `assets/${pictureId}.png`, (entry) => {
      const copy = entry.slice();
      copy[50] = (copy[50] ?? 0) ^ 1;
      return copy;
    });
    expect(unpackArchive(bad)).toEqual({ ok: false, reason: "A picture in it is damaged." });
  });

  test("a missing picture is refused", () => {
    const bad = altered(packed(), `assets/${pictureId}.png`, () => undefined);
    expect(unpackArchive(bad)).toEqual({ ok: false, reason: "A picture it lists is missing." });
  });

  test("a design that doesn't validate is refused, even with a matching hash", () => {
    const bytes = packed();
    const entries = unzipSync(bytes);
    const broken = strToU8(JSON.stringify({ ...doc, format: 9 }));
    const manifest = JSON.parse(strFromU8(entries["manifest.json"] as Uint8Array));
    manifest.doc.sha256 = createHash("sha256").update(broken).digest("hex");
    const bad = zipSync({
      ...entries,
      "manifest.json": strToU8(JSON.stringify(manifest)),
      "doc.json": broken,
    });
    const result = unpackArchive(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/^Its design doesn't read: /);
  });

  test("a changed design without a new hash is damaged", () => {
    const bad = altered(packed(), "doc.json", (entry) => strToU8(`${strFromU8(entry)} `));
    expect(unpackArchive(bad)).toEqual({ ok: false, reason: "Its design is damaged." });
  });

  test("a newer format asks for a newer Screens; other files are not Screens files", () => {
    const newer = altered(packed(), "manifest.json", (entry) =>
      strToU8(JSON.stringify({ ...JSON.parse(strFromU8(entry)), format: 99 })),
    );
    expect(unpackArchive(newer)).toEqual({
      ok: false,
      reason: "This file was saved by a newer Screens. Update Screens to open it.",
    });
    expect(unpackArchive(strToU8("hello"))).toEqual({
      ok: false,
      reason: "This isn't a Screens file, or it's damaged.",
    });
    expect(unpackArchive(zipSync({ "doc.json": strToU8("{}") }))).toMatchObject({ ok: false });
  });

  test("a picture ID that would leave its folder is refused", () => {
    const bad = altered(packed(), "manifest.json", (entry) => {
      const manifest = JSON.parse(strFromU8(entry));
      manifest.assets[0].id = "../../evil";
      return strToU8(JSON.stringify(manifest));
    });
    expect(unpackArchive(bad)).toEqual({
      ok: false,
      reason: "This isn't a Screens file, or it's damaged.",
    });
  });
});

describe("files Matter handed over", () => {
  const data = "/m/home/quarks/screens";
  test("an attachment or a received file needs no further yes; another path does", () => {
    expect(handedOver("/m/home/agent/attachments/abc/desk.png", data)).toBe(true);
    expect(handedOver("/m/home/received/abc/desk.screens", data)).toBe(true);
    expect(handedOver("/m/home/agent/attachments/../../secret/desk.png", data)).toBe(false);
    expect(handedOver("/home/mira/Pictures/desk.png", data)).toBe(false);
    // Only the Matter home's own folders: a "received" folder further up is the person's.
    expect(handedOver("/m/received/desk.png", data)).toBe(false);
  });
});

/** The archive with one JSON entry rewritten and its hash in the manifest kept true. */
function rewritten(bytes: Uint8Array, name: string, change: (value: unknown) => unknown) {
  const entries = unzipSync(bytes);
  const text = strToU8(JSON.stringify(change(JSON.parse(strFromU8(entries[name] as Uint8Array)))));
  const manifest = JSON.parse(strFromU8(entries["manifest.json"] as Uint8Array));
  const hash = createHash("sha256").update(text).digest("hex");
  if (name === "notes.json") manifest.notes.sha256 = hash;
  else
    for (const version of manifest.versions)
      if (`versions/${version.rev}.json` === name) version.sha256 = hash;
  return zipSync({ ...entries, [name]: text, "manifest.json": strToU8(JSON.stringify(manifest)) });
}
const manifestChanged = (bytes: Uint8Array, change: (manifest: Record<string, unknown>) => void) =>
  altered(bytes, "manifest.json", (entry) => {
    const manifest = JSON.parse(strFromU8(entry));
    change(manifest);
    return strToU8(JSON.stringify(manifest));
  });

describe("damaged history is refused before anything is written", () => {
  test("notes numbered twice", () => {
    const bad = rewritten(packed(), "notes.json", () => [note(1), note(1)]);
    expect(unpackArchive(bad)).toEqual({ ok: false, reason: "Its notes don't read." });
  });
  test("a note that isn't one, and a note whose still isn't carried", () => {
    expect(unpackArchive(rewritten(packed(), "notes.json", () => [{ n: 1 }]))).toEqual({
      ok: false,
      reason: "Its notes don't read.",
    });
    expect(unpackArchive(rewritten(packed(), "notes.json", () => [note(1, "p-missing")]))).toEqual({
      ok: false,
      reason: "A picture a note uses is missing.",
    });
  });
  test("a saved Version whose design doesn't read, or whose picture isn't carried", () => {
    const broken = rewritten(packed(), "versions/3.json", (value) => ({
      ...(value as object),
      doc: { format: 2, pages: "none" },
    }));
    expect(unpackArchive(broken)).toEqual({ ok: false, reason: "Version 3 in it doesn't read." });
    const lost = rewritten(packed(), "versions/3.json", (value) => ({
      ...(value as object),
      doc: {
        ...doc,
        assets: { "p-gone": { name: "gone.png", type: "image/png", w: 1, h: 1, bytes: 1 } },
      },
    }));
    expect(unpackArchive(lost)).toEqual({
      ok: false,
      reason: "A picture Version 3 uses is missing.",
    });
  });
  test("a saved Version that doesn't unpack, by its name", () => {
    const bytes = Buffer.from(packed());
    const name = Buffer.from("versions/3.json");
    const start = bytes.indexOf(name) + name.length;
    bytes.fill(0xff, start, start + 20);
    expect(unpackArchive(bytes)).toEqual({ ok: false, reason: "Version 3 in it is damaged." });
  });
  test("counts that don't match what it holds", () => {
    const bad = manifestChanged(packed(), (manifest) => {
      (manifest.counts as Record<string, number>).versions = 9;
    });
    expect(unpackArchive(bad)).toEqual({
      ok: false,
      reason: "What it holds doesn't match its list.",
    });
  });
  test("a revision out of range", () => {
    const bad = manifestChanged(packed(), (manifest) => {
      manifest.rev = 2 ** 53;
    });
    expect(unpackArchive(bad)).toEqual({
      ok: false,
      reason: "This isn't a Screens file, or it's damaged.",
    });
  });
});

describe("a picture's ID is its content", () => {
  test("an archive whose picture ID names other bytes is refused", () => {
    // Another picture's ID over these bytes, with every hash in the manifest true.
    const entries = unzipSync(packed());
    const manifest = JSON.parse(strFromU8(entries["manifest.json"] as Uint8Array));
    const item = manifest.assets.find((a: { id: string }) => a.id === oldId);
    const fake = png(9, 9, 9);
    item.sha256 = createHash("sha256").update(fake).digest("hex");
    const bad = zipSync({
      ...entries,
      [`assets/${oldId}.png`]: fake,
      "manifest.json": strToU8(JSON.stringify(manifest)),
    });
    expect(unpackArchive(bad)).toEqual({
      ok: false,
      reason: "A picture in it doesn't match its name.",
    });
  });
});
