// Libraries × Motions, the rest of the way: tokens the file's own motions read survive unlink
// and updates; a motion a state change or an instance override sets is tracked and renamed
// like a canvas layer's own; a copy reuses a motion the file already has; Compare lists a
// library update's motions.
import { describe, expect, test } from "vitest";
import { isIcon } from "../src/model/icons.js";
import {
  applyLibraryLink,
  detachLibraryComponent,
  keepRemovedFromLibrary,
  type LinkSource,
  libraryUpdateDiff,
  snapshotLibrary,
  unlinkLibrary,
} from "../src/model/libraries.js";
import { copyMotionsFromKit } from "../src/model/library-parts.js";
import { applyMotionOp, usedMotions } from "../src/model/motions.js";
import { findNode } from "../src/model/states.js";
import type { Component, DesignFile, Motion, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { buildLibraryUpdateParts } from "../ui/editor/components/model.js";

const CODE = `export default function mount(canvas, initial, kit) {
  return { frame(state) {} };
}`;

const spark: Motion = { name: "Spark", code: CODE, fps: 24, tokens: ["color.brand"] };
const pulse: Motion = { name: "Pulse", code: `${CODE}\n// pulse`, tokens: ["color.brand"] };

/** A card whose `art` canvas plays the kit's Pulse. */
const card: Component = {
  name: "Card",
  root: {
    id: "root",
    type: "frame",
    children: [{ id: "art", type: "canvas", motion: "pulse", w: 80, h: 80 }],
  },
};

const valid = (doc: unknown): DesignFile => {
  const read = checkFile(doc, { icon: isIcon });
  if (!read.ok) throw new Error(read.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
  return read.value;
};

const screen = (id: string, children: Node[], x = 0) => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x,
  y: 0,
  root: { id: "root", type: "frame" as const, children },
});

const kitFile = (
  brand: string | null = "#3355ff",
  motions: Record<string, Motion> = { spark, pulse },
  components: Record<string, Component> = { card },
): DesignFile =>
  valid({
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        ...(brand !== null && { "color.brand": { type: "color", value: brand } }),
        "color.ink": { type: "color", value: "#111111" },
      },
    },
    motions,
    components,
    pages: [{ id: "p1", name: "Sheet", screens: [screen("sheet", [])] }],
  });

const taken = (source: LinkSource) => {
  if ("refused" in source) throw new Error(source.refused);
  return source;
};
const meta = { file: "kit-file", title: "Motion kit", rev: 3 };
const snap = (doc = kitFile(), rev = 3) => taken(snapshotLibrary(doc, { ...meta, rev }, "mk"));
const link = (doc: DesignFile, source = snap()): DesignFile => {
  const result = applyLibraryLink(doc, "mk", source.library, source.assets);
  if (!result.ok) throw new Error(result.problem);
  return result.doc;
};

/** An app whose own Glow reads the kit's brand colour; Glow plays on Hero, nothing else names it. */
const ownGlow = (): DesignFile =>
  link({
    format: 2,
    tokens: { modes: ["light", "dark"], set: {} },
    motions: { glow: { name: "Glow", code: CODE, tokens: ["color.brand"] } },
    pages: [
      {
        id: "p1",
        name: "Flows",
        screens: [
          screen("hero", [{ id: "g", type: "canvas", motion: "glow", w: 100, h: 100 }]),
          screen("quiet", [], 500),
        ],
      },
    ],
  });

/**
 * An app that plays the kit's motions only through changes: Hero's Busy state switches its
 * canvas to Spark (and gives its title a CSS spin), and Home's card overrides its art with Spark.
 */
const changes = (): DesignFile =>
  link({
    format: 2,
    tokens: { modes: ["light", "dark"], set: {} },
    motions: { glow: { name: "Glow", code: CODE } },
    pages: [
      {
        id: "p1",
        name: "Flows",
        screens: [
          {
            ...screen("hero", [
              { id: "g", type: "canvas", motion: "glow", w: 100, h: 100 },
              { id: "title", type: "text", text: "Hi" },
            ]),
            states: [
              {
                id: "busy",
                name: "Busy",
                delta: {
                  edit: [
                    { id: "g", delta: { set: { motion: "mk.spark" } } },
                    { id: "title", delta: { set: { motion: "spin" } } },
                  ],
                },
              },
            ],
          },
          screen(
            "home",
            [{ id: "c", type: "instance", of: "mk.card", over: { art: { motion: "mk.spark" } } }],
            500,
          ),
        ],
      },
    ],
  });

describe("tokens the file's own motions read", () => {
  test('unlink "used" keeps a token only a local motion reads; "none" names it', () => {
    const doc = valid(ownGlow());
    const none = unlinkLibrary(doc, "mk", "none");
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.problem).toContain("{color.brand}");
    const used = unlinkLibrary(doc, "mk", "used");
    if (!used.ok) throw new Error(used.problem);
    const after = valid(used.doc);
    expect(after.libraries).toBeUndefined();
    expect(after.tokens.set["color.brand"]).toEqual({ type: "color", value: "#3355ff" });
    expect(after.tokens.set["color.ink"]).toBeUndefined();
  });

  test("an update that drops the token breaks it, and keeping removed keeps it", () => {
    const doc = ownGlow();
    const next = link(doc, snap(kitFile(null, { pulse: { ...pulse, tokens: [] } }), 4));
    expect(libraryUpdateDiff(doc, next, "mk").broken).toContainEqual({
      kind: "token",
      id: "color.brand",
    });
    const kept = valid(keepRemovedFromLibrary(doc, next, "mk"));
    expect(kept.tokens.set["color.brand"]).toEqual({ type: "color", value: "#3355ff" });
  });

  test("an update that changes the token names the screens playing the motion", () => {
    const doc = ownGlow();
    const next = link(doc, snap(kitFile("#ff0000"), 4));
    expect(libraryUpdateDiff(doc, next, "mk").screens).toEqual(["hero"]);
  });
});

describe("motions set by a state change or an instance override", () => {
  test("usedMotions finds them and never takes a CSS loop for a motion", () => {
    const doc = changes();
    expect([...usedMotions(doc.pages)].sort()).toEqual(["glow", "mk.spark"]);
    expect(usedMotions(doc.pages).has("spin")).toBe(false);
  });

  test('unlink "used" copies them in and renames every change and override', () => {
    const doc = valid(changes());
    const used = unlinkLibrary(doc, "mk", "used");
    if (!used.ok) throw new Error(used.problem);
    const after = valid(used.doc);
    expect(Object.keys(after.motions ?? {}).sort()).toEqual(["glow", "pulse", "spark"]);
    const hero = after.pages[0]?.screens[0];
    const edits = hero?.states?.[0]?.delta.edit ?? [];
    expect(edits[0]?.delta.set?.motion).toBe("spark");
    expect(edits[1]?.delta.set?.motion).toBe("spin");
    const home = after.pages[0]?.screens[1];
    expect(findNode(home?.root as Node, "c")?.over).toEqual({ art: { motion: "spark" } });
    // Spark's brand colour came too.
    expect(after.tokens.set["color.brand"]).toBeDefined();
  });

  test("an update dropping a motion only a change plays breaks it and keeps it local", () => {
    const doc = changes();
    const next = link(doc, snap(kitFile("#3355ff", { pulse }), 4));
    expect(libraryUpdateDiff(doc, next, "mk").broken).toContainEqual({
      kind: "motion",
      id: "mk.spark",
      name: "Spark",
    });
    const kept = valid(keepRemovedFromLibrary(doc, next, "mk"));
    expect(kept.motions?.spark).toEqual(spark);
    const home = kept.pages[0]?.screens[1];
    expect(findNode(home?.root as Node, "c")?.over).toEqual({ art: { motion: "spark" } });
  });

  test("a motion only an override plays can't be removed", () => {
    const doc = valid(changes());
    const used = unlinkLibrary(doc, "mk", "used");
    if (!used.ok) throw new Error(used.problem);
    const fail = (_at: string, message: string): never => {
      throw new Error(message);
    };
    expect(() => applyMotionOp(used.doc, { op: "remove_motion", id: "spark" }, fail)).toThrow(
      /Spark is used on hero/,
    );
  });
});

describe("copying a kit's motion in", () => {
  const library = snap().library;

  test("reuses the file's own motion when it plays the same, whatever it's called", () => {
    const base = valid(ownGlow());
    const same = { ...base, motions: { spark: { ...spark, name: "Mine" } } };
    expect(copyMotionsFromKit(same, library, ["mk.spark"])).toEqual({
      motions: {},
      map: new Map([["mk.spark", "spark"]]),
    });
    const renamed = { ...base, motions: { mine: spark } };
    expect(copyMotionsFromKit(renamed, library, ["mk.spark"]).map.get("mk.spark")).toBe("mine");
    const other = { ...base, motions: { spark: { ...spark, fps: 60 } } };
    expect(copyMotionsFromKit(other, library, ["mk.spark"])).toEqual({
      motions: { "spark-2": spark },
      map: new Map([["mk.spark", "spark-2"]]),
    });
  });

  test("detaching after an earlier copy makes no -2 duplicate", () => {
    const doc = changes();
    const first = detachLibraryComponent(doc, "mk.card");
    if (!first.ok) throw new Error(first.problem);
    const second = detachLibraryComponent(first.doc.file, "mk.card", "card2");
    if (!second.ok) throw new Error(second.problem);
    expect(Object.keys(second.doc.file.motions ?? {}).sort()).toEqual(["glow", "pulse"]);
    const art = findNode(second.doc.file.components?.card2?.root as Node, "art");
    expect(art?.motion).toBe("pulse");
  });
});

describe("Compare for a library update", () => {
  test("lists the kit's added, changed and removed motions", () => {
    const doc = changes();
    const glimmer: Motion = { name: "Glimmer", code: CODE };
    const next = link(doc, snap(kitFile("#3355ff", { pulse: { ...pulse, fps: 12 }, glimmer }), 4));
    const motions = buildLibraryUpdateParts(doc, next, "mk", []).filter((part) =>
      part.id.startsWith("motion:"),
    );
    expect(motions).toEqual([
      {
        id: "motion:mk.glimmer",
        kind: "other",
        name: "Motion: Glimmer",
        change: "added",
        needs: [],
      },
      { id: "motion:mk.pulse", kind: "other", name: "Motion: Pulse", change: "changed", needs: [] },
      { id: "motion:mk.spark", kind: "other", name: "Motion: Spark", change: "removed", needs: [] },
    ]);
  });
});
