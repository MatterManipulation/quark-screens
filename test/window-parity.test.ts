import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { linksAt } from "../src/model/routes.js";
import { refFor } from "../src/model/states.js";
import type { DesignFile, Link, Node, Screen } from "../src/model/types.js";
import {
  addLinkOps,
  changeLinkOps,
  describeLink,
  destinationOf,
  destinationOptions,
  destinationValue,
  firstDestination,
  freeTriggers,
  layerLinks,
  removeLinkOps,
  secondsWords,
} from "../ui/editor/inspector/links.js";
import {
  baseName,
  pinOps,
  refRows,
  screenModes,
  toBase64,
  unpinOps,
} from "../ui/editor/inspector/references.js";

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "scan", type: "text", text: "Scan" },
    { id: "help", type: "text", text: "Help" },
  ],
};

const screen = (id: string, name: string, extra: Partial<Screen> = {}): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
  ...extra,
});

const desk = screen("desk", "Studio desk", {
  states: [
    { id: "busy", name: "Busy", delta: {} },
    { id: "quiet", name: "Quiet", delta: {} },
  ],
});
const scanner = screen("scanner", "Scanner", {
  states: [{ id: "found", name: "Found", delta: {} }],
});

const file = (links: Link[] = [], extra: Partial<DesignFile> = {}): DesignFile => ({
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  pages: [{ id: "main", name: "Main", screens: [desk, scanner, screen("mira", "Mira's room")] }],
  links,
  ...extra,
});

const press = (to: Link["to"], state?: string): Link => ({
  from: { screen: "desk", ...(state && { state }), layer: "scan" },
  to,
});

function run(doc: DesignFile, ops: Parameters<typeof applyOps>[1] | undefined): DesignFile {
  if (!ops) throw new Error("no ops");
  const result = applyOps(doc, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
}

describe("a link in words", () => {
  test("names the trigger and the screen and state it leads to", () => {
    const doc = file();
    expect(describeLink(doc, press({ screen: "scanner", state: "found" }))).toBe(
      "On press → Scanner · Found",
    );
    expect(describeLink(doc, { ...press("back"), on: "after", after: 1500 })).toBe(
      "After 1.5 s → Back",
    );
    expect(describeLink(doc, { ...press(null), on: "event", event: "Code read" })).toBe(
      "On Code read → Finish",
    );
    expect(describeLink(doc, press({ screen: "gone" }))).toBe("On press → A missing screen");
  });

  test("writes times in seconds", () => {
    expect(secondsWords(1000)).toBe("1 s");
    expect(secondsWords(250)).toBe("0.25 s");
    expect(secondsWords(0)).toBe("0 s");
  });

  test("a destination survives the menu's value both ways", () => {
    for (const to of [
      null,
      "back",
      { screen: "scanner" },
      { screen: "scanner", state: "found" },
    ] as const)
      expect(destinationOf(destinationValue(to))).toEqual(to);
    // A screen may be called "back"; the menu still tells it from going back.
    expect(destinationOf(destinationValue({ screen: "back" }))).toEqual({ screen: "back" });
  });

  test("offers every screen and state, then the ways out", () => {
    const labels = destinationOptions(file()).map((option) => option.label);
    expect(labels).toEqual([
      "Studio desk",
      "Studio desk · Busy",
      "Studio desk · Quiet",
      "Scanner",
      "Scanner · Found",
      "Mira's room",
      "Back",
      "Finish",
    ]);
  });

  test("a new link leads to the next screen, or back from a lone one", () => {
    expect(firstDestination(file(), "desk")).toEqual({ screen: "scanner" });
    expect(firstDestination(file(), "mira")).toEqual({ screen: "scanner" });
    const alone: DesignFile = { ...file(), pages: [{ id: "p", name: "P", screens: [desk] }] };
    expect(firstDestination(alone, "desk")).toBe("back");
  });
});

describe("the links a layer shows in a state", () => {
  test("Default shows only Default's links", () => {
    const doc = file([press({ screen: "scanner" }), press({ screen: "mira" }, "busy")]);
    const rows = layerLinks(doc, "desk", undefined, "scan");
    expect(rows.map((row) => row.link.to)).toEqual([{ screen: "scanner" }]);
    expect(rows[0]?.inherited).toBe(false);
  });

  test("a state shows Default's links unless its own stands in for the same trigger", () => {
    const timer: Link = { ...press("back"), on: "after", after: 2000 };
    const doc = file([press({ screen: "scanner" }), timer, press({ screen: "mira" }, "busy")]);
    const rows = layerLinks(doc, "desk", "busy", "scan");
    expect(rows.map((row) => [row.link.to, row.inherited, row.replacesDefault])).toEqual([
      [{ screen: "mira" }, false, true],
      ["back", true, false],
    ]);
    // The same links the player follows from that state.
    const played = linksAt(doc, { screen: "desk", state: "busy" }).filter(
      (link) => link.from.layer === "scan",
    );
    expect(new Set(played)).toEqual(new Set(rows.map((row) => row.link)));
  });

  test("a press and a timer each once; events any number", () => {
    const doc = file([press({ screen: "scanner" })]);
    expect(freeTriggers(layerLinks(doc, "desk", undefined, "scan"))).toEqual(["after", "event"]);
    expect(freeTriggers([])).toEqual(["press", "after", "event"]);
  });
});

describe("adding, changing and removing a link", () => {
  test("a link added while a state shows belongs to that state", () => {
    const doc = run(
      file(),
      addLinkOps(file(), { screen: "desk", state: "busy", layer: "scan" }, "press"),
    );
    expect(doc.links).toEqual([
      {
        from: { screen: "desk", state: "busy", layer: "scan" },
        on: "press",
        to: { screen: "scanner" },
      },
    ]);
    expect(linksAt(doc, { screen: "desk" })).toEqual([]);
  });

  test("a link added in Default has no state; a second event gets its own name", () => {
    const at = { screen: "desk", state: undefined, layer: "scan" };
    let doc = run(file(), addLinkOps(file(), at, "event"));
    doc = run(doc, addLinkOps(doc, at, "event"));
    doc = run(doc, addLinkOps(doc, at, "after"));
    expect(
      layerLinks(doc, "desk", undefined, "scan").map((row) => describeLink(doc, row.link)),
    ).toEqual(["After 1 s → Scanner", "On Event → Scanner", "On Event 2 → Scanner"]);
  });

  test("changing a link's trigger replaces it and keeps its destination", () => {
    const doc = file([press({ screen: "mira" })]);
    const [row] = layerLinks(doc, "desk", undefined, "scan");
    if (!row) throw new Error("no row");
    const next = run(doc, changeLinkOps(doc, row, undefined, { on: "after" }));
    expect(next.links).toEqual([
      { from: { screen: "desk", layer: "scan" }, on: "after", after: 1000, to: { screen: "mira" } },
    ]);
    const timed = layerLinks(next, "desk", undefined, "scan")[0];
    if (!timed) throw new Error("no row");
    const slower = run(next, changeLinkOps(next, timed, undefined, { after: 2500 }));
    expect(describeLink(slower, slower.links?.[0] as Link)).toBe("After 2.5 s → Mira's room");
  });

  test("a new destination for Default's link in a state changes that state only", () => {
    const doc = file([press({ screen: "scanner" })]);
    const [row] = layerLinks(doc, "desk", "busy", "scan");
    if (!row) throw new Error("no row");
    expect(row.inherited).toBe(true);
    const next = run(
      doc,
      changeLinkOps(doc, row, "busy", { to: { screen: "scanner", state: "found" } }),
    );
    expect(linksAt(next, { screen: "desk" })[0]?.to).toEqual({ screen: "scanner" });
    expect(linksAt(next, { screen: "desk", state: "busy" })[0]?.to).toEqual({
      screen: "scanner",
      state: "found",
    });
    expect(linksAt(next, { screen: "desk", state: "quiet" })[0]?.to).toEqual({ screen: "scanner" });
    // Default's link can't change its trigger or go from inside a state.
    expect(changeLinkOps(doc, row, "busy", { on: "after" })).toBeUndefined();
    expect(removeLinkOps(doc, row)).toBeUndefined();
  });

  test("removing a state's own link shows Default's again", () => {
    const doc = file([press({ screen: "scanner" }), press({ screen: "mira" }, "busy")]);
    const own = layerLinks(doc, "desk", "busy", "scan").find((row) => !row.inherited);
    if (!own) throw new Error("no row");
    const next = run(doc, removeLinkOps(doc, own));
    expect(
      layerLinks(next, "desk", "busy", "scan").map((row) => [row.link.to, row.inherited]),
    ).toEqual([[{ screen: "scanner" }, true]]);
  });

  test("removing or retriggering a link keeps a labelled sibling on the same trigger", () => {
    const skip: Link = { ...press("back"), label: "Skip" };
    const doc = file([press({ screen: "scanner" }), skip]);
    const plain = layerLinks(doc, "desk", undefined, "scan").find((row) => !row.link.label);
    if (!plain) throw new Error("no row");
    expect(run(doc, removeLinkOps(doc, plain)).links).toEqual([skip]);
    const timed = run(doc, changeLinkOps(doc, plain, undefined, { on: "after" }));
    expect(timed.links).toContainEqual(skip);
    expect(timed.links).toHaveLength(2);
  });

  test("renaming an event replaces that link alone", () => {
    const heard: Link = { ...press({ screen: "mira" }), on: "event", event: "Code read" };
    const doc = file([press({ screen: "scanner" }), heard]);
    const row = layerLinks(doc, "desk", undefined, "scan").find((item) => item.link.on === "event");
    if (!row) throw new Error("no row");
    const next = run(doc, changeLinkOps(doc, row, undefined, { event: "Computer answered" }));
    expect(next.links?.map((link) => describeLink(next, link))).toEqual([
      "On press → Scanner",
      "On Computer answered → Mira's room",
    ]);
  });

  test("removing takes only that link, not a sibling with another trigger", () => {
    const timer: Link = { ...press("back"), on: "after", after: 500 };
    const doc = file([press({ screen: "scanner" }), timer]);
    const row = layerLinks(doc, "desk", undefined, "scan")[0];
    if (!row) throw new Error("no row");
    expect(run(doc, removeLinkOps(doc, row)).links).toEqual([timer]);
  });
});

describe("reference pictures in the screen panel", () => {
  const asset = { name: "mira.png", type: "image/png" as const, w: 390, h: 844, bytes: 2048 };
  const withRefs = (refs: Screen["refs"], ref?: string): DesignFile => {
    const doc = file([], {
      assets: { "p-light": asset, "p-every": asset, "p-old": asset },
    });
    return {
      ...doc,
      pages: doc.pages.map((page) => ({
        ...page,
        screens: page.screens.map((item) =>
          item.id === "desk" ? { ...item, ...(refs && { refs }), ...(ref && { ref }) } : item,
        ),
      })),
    };
  };
  const deskOf = (doc: DesignFile) => screenById(doc, "desk") as Screen;

  test("shows Default, the state on show and states with pictures, a slot per mode", () => {
    const doc = withRefs({ "quiet/dark": "p-light" });
    const rows = refRows(deskOf(doc), doc.tokens.modes, "busy");
    expect(rows.map((row) => row.state)).toEqual(["default", "busy", "quiet"]);
    expect(rows[2]?.slots).toEqual([
      { mode: "light", key: "quiet/light" },
      { mode: "dark", key: "quiet/dark", asset: "p-light", from: "mode" },
    ]);
  });

  test("each slot shows what look against compares with", () => {
    const doc = withRefs({ "default/light": "p-light", busy: "p-every" }, "p-old");
    const desk = deskOf(doc);
    for (const row of refRows(desk, doc.tokens.modes, "busy"))
      for (const slot of row.slots)
        expect(slot.asset).toBe(
          refFor(desk, row.state === "default" ? undefined : row.state, slot.mode),
        );
    const [defaults, busy] = refRows(desk, doc.tokens.modes, "busy");
    expect(defaults?.slots.map((slot) => slot.from)).toEqual(["mode", "screen"]);
    expect(busy?.slots.map((slot) => slot.from)).toEqual(["state", "state"]);
  });

  test("a screen fixed to one mode shows that mode alone", () => {
    expect(screenModes({ ...desk, mode: "dark" }, ["light", "dark"])).toEqual(["dark"]);
    expect(screenModes(desk, ["light", "dark"])).toEqual(["light", "dark"]);
  });

  test("pinning adds the picture and pins it to that state and mode; unpinning undoes it", () => {
    const doc = file();
    const pinned = run(doc, pinOps(deskOf(doc), "busy/dark", { id: "p-light", ...asset }));
    expect(pinned.assets?.["p-light"]).toEqual(asset);
    expect(deskOf(pinned).refs).toEqual({ "busy/dark": "p-light" });
    const row = refRows(deskOf(pinned), pinned.tokens.modes, undefined).find(
      (item) => item.state === "busy",
    );
    const slot = row?.slots.find((item) => item.mode === "dark");
    if (!row || !slot) throw new Error("no slot");
    const unpinned = run(pinned, unpinOps(deskOf(pinned), row, slot));
    expect(deskOf(unpinned).refs).toBeUndefined();
  });

  test("unpinning a picture for every mode takes the state's or the screen's entry", () => {
    const doc = withRefs({ busy: "p-every" }, "p-old");
    const rows = refRows(deskOf(doc), doc.tokens.modes, "busy");
    const [defaults, busy] = rows;
    const busyDark = busy?.slots[1];
    const defaultLight = defaults?.slots[0];
    if (!busy || !busyDark || !defaults || !defaultLight) throw new Error("no slot");
    expect(deskOf(run(doc, unpinOps(deskOf(doc), busy, busyDark))).refs).toBeUndefined();
    expect(deskOf(run(doc, unpinOps(deskOf(doc), defaults, defaultLight))).ref).toBeUndefined();
    expect(unpinOps(deskOf(doc), busy, { mode: "light", key: "busy/light" })).toBeUndefined();
  });
});

describe("sending a picture", () => {
  test("bytes go as base64, a large picture in slices", () => {
    const small = new Uint8Array([137, 80, 78, 71]);
    expect(toBase64(small)).toBe(Buffer.from(small).toString("base64"));
    const large = new Uint8Array(200_000).map((_, i) => i % 251);
    expect(toBase64(large)).toBe(Buffer.from(large).toString("base64"));
  });

  test("a picked file is named by its last part", () => {
    expect(baseName("/home/mira/Studio desk.png")).toBe("Studio desk.png");
    expect(baseName("C:\\Users\\Tomas\\pair.webp")).toBe("pair.webp");
    expect(baseName("/")).toBe("picture");
  });
});
