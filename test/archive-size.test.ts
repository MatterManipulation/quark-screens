// What Save a copy writes, Open a copy opens: a file too large for one .screens file is refused
// before it is written, in words that say what to do.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import { zipSync } from "fflate";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { tooLarge, unpackArchive } from "../src/archive/unpack.js";
import type { DesignFile } from "../src/model/types.js";
import sample from "../src/sample.json" with { type: "json" };
import { openStore } from "../src/store.js";
import { makeCarry } from "../src/tools/carry.js";
import type { Core } from "../src/tools/core.js";
import type { Entry } from "../src/tools/shared.js";

const limits = vi.hoisted(() => ({ fileBytes: 0, unpackedBytes: 0, versions: 0 }));
vi.mock("../src/archive/format.js", async (original) => {
  const format = await original<typeof import("../src/archive/format.js")>();
  return { ...format, archiveLimits: Object.assign(limits, { ...format.archiveLimits }) };
});

const doc = sample as unknown as DesignFile;
const text = JSON.stringify(doc);
const usual = { ...limits };
let dir: string;
let store: ReturnType<typeof openStore>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "screens-archive-size-"));
  store = openStore(dir);
});
afterEach(() => {
  Object.assign(limits, usual);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A file with `versions` saved Versions, saved as an archive: its bytes, or why not. */
async function saved(versions: number, design = doc) {
  const id = `f${versions}`;
  const text = JSON.stringify(design);
  store.create({ id, title: "Desk", doc: text, by: null, touched: true, note: "Created" });
  for (let rev = 2; rev <= versions; rev++)
    store.write(id, rev, text, true, { by: null, note: "", kind: "agent" });
  const row = store.files().find((file) => file.id === id);
  const carry = makeCarry({ dataDir: dir, db: store, library: new Map() } as unknown as Core);
  const archive = carry.archiveOf({ row, doc: design } as Entry);
  return Effect.runPromise(
    Effect.match(archive, { onSuccess: ({ bytes }) => bytes, onFailure: (error) => error.message }),
  );
}
const duplicate = /Duplicate it and save the duplicate/;
const fewer = /^This file is more than .* Use fewer or smaller pictures/;

test("a file that would unpack past the limit isn't saved, and says to save a duplicate", async () => {
  limits.unpackedBytes = 6 * text.length;
  expect(await saved(8)).toMatch(duplicate);
  // The duplicate it names, the design with one Version, is saved and opens.
  const alone = await saved(1);
  expect(typeof alone !== "string" && unpackArchive(alone).ok).toBe(true);
});

test("whatever the limit, what is saved opens again", async () => {
  // Around the exact size: the manifest and each Version's facts count too.
  const answers = [];
  for (let over = 0; over <= 4_000; over += 500) {
    limits.unpackedBytes = 4 * text.length + over;
    store.remove("f3");
    const bytes = await saved(3);
    if (typeof bytes === "string") expect(bytes).toMatch(duplicate);
    else expect(unpackArchive(bytes).ok).toBe(true);
    answers.push(typeof bytes);
  }
  expect(new Set(answers)).toEqual(new Set(["string", "object"]));
});

test("a file with more Versions than opens isn't saved", async () => {
  limits.versions = 2;
  expect(await saved(3)).toMatch(duplicate);
});

test("a file whose design alone is past the limit isn't told to save a duplicate", async () => {
  limits.unpackedBytes = 1.5 * text.length;
  expect(await saved(8)).toMatch(fewer);
});

test("a file whose pictures alone are past the limit isn't told to save a duplicate", async () => {
  const picture = randomBytes(100_000);
  store.putAsset("photo", "image/png", 1, 1, picture, "png");
  const photo = { name: "Photo", type: "image/png", w: 1, h: 1, bytes: picture.length } as const;
  limits.fileBytes = picture.length;
  expect(await saved(2, { ...doc, assets: { photo } })).toMatch(fewer);
});

test("an entry stored as it is counts by the bytes it gives, whatever size it claims", () => {
  // Arrange: 1,000 bytes that the archive's list says unpack to none.
  const bytes = Buffer.from(zipSync({ a: new Uint8Array(1_000) }, { level: 0 }));
  const listed = bytes.readUInt32LE(bytes.length - 6);
  bytes.writeUInt32LE(0, listed + 24);
  // Act and assert
  limits.unpackedBytes = 1_000;
  expect(tooLarge(bytes)).toBeUndefined();
  limits.unpackedBytes = 999;
  expect(tooLarge(bytes)).toMatch(/holds more than Screens opens/);
});
