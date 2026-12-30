// Opening a copy and bringing a file back read each Version as the one before it but for what
// differs, and check only that. A wrong Version is refused as when each was checked by itself:
// wherever it is, however alike its neighbours are, and when only its shared parts are wrong.
import { strToU8, unzipSync, zipSync } from "fflate";
import { expect, test, vi } from "vitest";
import { collectBundle } from "../src/archive/collect.js";
import { sha256 } from "../src/archive/format.js";
import { packBundle } from "../src/archive/pack.js";
import { unpackArchive } from "../src/archive/unpack.js";
import { like } from "../src/model/like.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

vi.mock("../src/model/validate.js", async (original) => {
  const real = await original<typeof import("../src/model/validate.js")>();
  return { ...real, checkFile: vi.fn(real.checkFile) };
});

const box = (id: string, ...children: Node[]): Node => ({ id, type: "frame", children });
const chip = (layer = "words") => ({
  name: "Chip",
  root: box("root", { id: layer, type: "text", text: "Go" }),
});
const over = { words: { text: "Yes" } };
const screen = (id: string, ...children: Node[]) => ({
  ...{ id, name: id, w: 390, h: 844, x: 0, y: 0 },
  root: box("root", ...children),
});
const design = {
  format: 2,
  tokens: { modes: ["light"], set: { gap: { type: "dimension", value: 8 } } },
  components: {
    chip: chip(),
    outer: { name: "Outer", root: box("root", { id: "in", type: "instance", of: "chip", over }) },
  } as Record<string, unknown>,
  pages: [
    {
      ...{ id: "p", name: "Page" },
      screens: [
        screen(
          "first",
          { id: "a", type: "instance", of: "chip", over },
          { id: "b", type: "instance", of: "outer", pad: "{gap}" },
        ),
        screen("middle"),
        screen("last"),
      ],
    },
  ],
  links: [
    { from: { screen: "first", layer: "a" }, to: { screen: "last" } },
    { from: { screen: "first", layer: "b" }, to: null },
  ],
};
const good = JSON.stringify(design);
/** The good design with one thing wrong; all else reads as in its neighbours. */
const wrong = (change: (doc: typeof design) => unknown) => {
  const doc = structuredClone(design);
  change(doc);
  return JSON.stringify(doc);
};

const faults: Readonly<Record<string, string>> = {
  "a layer's field": good.replace('"w":390', '"w":"wide"'),
  "a token it uses is gone": wrong((doc) => Reflect.deleteProperty(doc.tokens.set, "gap")),
  "a component it draws is gone": wrong((doc) => delete doc.components.outer),
  "a component inside another is gone": wrong((doc) => delete doc.components.chip),
  "a component lost the layer an instance changes": wrong((doc) => {
    doc.components.chip = chip("other");
  }),
  "a component holds itself": wrong((doc) => {
    const root = box("root", { id: "words", type: "instance", of: "outer" });
    doc.components.chip = { ...chip(), root };
  }),
  "a link's screen, the last, is gone": wrong((doc) => doc.pages[0]?.screens.pop()),
  "one screen twice": wrong((doc) => doc.pages[0]?.screens.push(screen("middle"))),
  "its start is gone": wrong((doc) => Object.assign(doc, { start: { screen: "gone" } })),
  // Written again as JSON it is null, and null is a good end.
  "a number past all numbers where null was": good.replace('"to":null', '"to":1e999'),
  "a key called __proto__": good.replace('"chip":{', '"chip":{"__proto__":{"name":"Chip"},'),
  "another format": good.replace('"format":2', '"format":3'),
};

const gathered = (texts: readonly string[]) => {
  const versions = texts.map((text, index) => ({
    ...{ rev: index + 1, at: 1, by: null, note: "", kind: "agent" as const },
    doc: Buffer.from(text),
  }));
  const doc = JSON.parse(good) as DesignFile;
  const file = { title: "Desk", rev: texts.length, touched: true, doc, versions };
  const collected = collectBundle({ ...file, notes: [], asset: () => undefined });
  if (!collected.ok) throw new Error(collected.reason);
  return collected;
};
/** An archive with exactly these texts as its Versions, each hash right. */
function opened(texts: readonly string[]) {
  const { bundle } = gathered(texts.map(() => good));
  const { bytes, manifest } = packBundle(bundle, "0", new Date(0));
  const packed = texts.map((text, index) =>
    strToU8(`{"rev":${index + 1},"at":1,"by":null,"note":"","kind":"agent","doc":${text}}`),
  );
  const versions = packed.map((part, index) => ({ rev: index + 1, sha256: sha256(part) }));
  const parts = Object.fromEntries(packed.map((part, n) => [`versions/${n + 1}.json`, part]));
  const list = strToU8(JSON.stringify({ ...manifest, versions }));
  return unpackArchive(zipSync({ ...unzipSync(bytes), ...parts, "manifest.json": list }));
}

// First, in the middle, last, two beside each other, two apart, every one.
const places = [[1], [3], [5], [3, 4], [2, 5], [1, 2, 3, 4, 5]];

test.each(Object.entries(faults))("a Version is refused wherever it is: %s", (_fault, bad) => {
  expect(checkFile(JSON.parse(bad)).ok).toBe(false);
  for (const at of places) {
    const texts = [1, 2, 3, 4, 5].map((rev) => (at.includes(rev) ? bad : good));
    expect(opened(texts)).toEqual({ ok: false, reason: `Version ${at[0]} in it doesn't read.` });
    const { notCarried, bundle } = gathered(texts);
    expect(notCarried).toEqual(at.map((rev) => `Version ${rev}`));
    expect(bundle.versions.map(({ doc }) => `${doc}`)).toEqual(texts.filter((t) => t === good));
  }
});

test("each Version comes back as it was, not as its neighbour", () => {
  const { format, ...rest } = design;
  const texts = [good, JSON.stringify({ ...rest, format }), good.replace("Yes", "No"), good];
  const read = opened(texts);
  expect(read.ok && read.bundle.versions.map(({ doc }) => `${doc}`)).toEqual(texts);
});

test.each([
  ["opened", opened],
  ["gathered", gathered],
])("a Version %s is checked as the very object of the one before it", (_how, read) => {
  // Both read the same, and not as the design does: only the first is there to be met.
  const other = good.replace("Yes", "No");
  read([other, other]);
  const [first, second] = vi.mocked(checkFile).mock.calls.slice(-2);
  expect(JSON.stringify(first?.[0])).toBe(other);
  expect(second?.[0] === first?.[0]).toBe(true);
});

test("what reads the same is the very same object, met by its ID wherever it went", () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => ({ id, of: [id] }));
  const now = structuredClone([{ id: "new" }, a, { ...c, of: [] }, b]);
  const read = like([a, b, c], now);
  expect(read).toEqual(now);
  expect([read[1] === a, read[2] === c, read[3] === b]).toEqual([true, false, true]);
  expect(now[1]).not.toBe(a);
  expect([like({ x: 0 }, { x: -0 }), like([0], [-0])]).toEqual([{ x: -0 }, [-0]]);
});

test("a Version of one ID many times over is compared once, not each time", () => {
  let met = 0;
  const held = [
    {
      id: "a",
      get of() {
        met++;
        return ["a"];
      },
    },
  ];
  const copies = Array.from({ length: 100 }, () => ({ id: "a", of: ["b"] }));
  // The very same object isn't gone through at all.
  like(held, [held[0], { id: "b" }]);
  expect(met).toBe(0);
  // The first in its place, and not.
  for (const now of [copies, [{ id: "new", of: [] }, ...copies]]) {
    met = 0;
    expect(like(held, now)).toEqual(now);
    expect(met).toBe(1);
  }
});
