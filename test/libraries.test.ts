// Design libraries: a file's saved Version linked into another as an embedded snapshot. Its
// tokens join the file's own (local wins), its components draw as `<kit>.<id>`, and linking,
// unlinking, copying in, pulling an update, archives and merges all keep the file whole.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, describe, expect, test } from "vitest";
import { componentsList, outline, tokensAnswer } from "../src/answers.js";
import { findAnswer } from "../src/answers-find.js";
import { collectBundle } from "../src/archive/collect.js";
import { packBundle } from "../src/archive/pack.js";
import { unpackArchive } from "../src/archive/unpack.js";
import { buildPacket } from "../src/export/packet.js";
import { drawnTree } from "../src/model/components.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { isIcon } from "../src/model/icons.js";
import {
  applyLibraryLink,
  componentProvenance,
  detachLibraryComponent,
  effectiveComponents,
  effectiveTokens,
  keepRemovedFromLibrary,
  type LinkSource,
  libraryUpdateDiff,
  snapshotLibrary,
  tokenProvenance,
  unlinkLibrary,
  withLibraries,
} from "../src/model/libraries.js";
import { mergeDocs } from "../src/model/merge.js";
import { proposalParts } from "../src/model/partial.js";
import { specAnswer } from "../src/model/spec.js";
import { findNode } from "../src/model/states.js";
import { tokenValue } from "../src/model/tokens.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { openStore } from "../src/store.js";
import { checked } from "./export-fixture.js";
import {
  appFile,
  kitMeta,
  mark,
  markId,
  studioKit,
  studioSnapshot,
  taken,
  withButton,
} from "./library-fixture.js";

const valid = (doc: DesignFile) => {
  const read = checkFile(doc, { icon: isIcon });
  if (!read.ok) throw new Error(read.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
  return read.value;
};

/** The app with Studio kit linked as `studio`, and Home using its button and brand colour. */
const linkedApp = (snapshot = studioSnapshot()): DesignFile => {
  const result = applyLibraryLink(appFile(), "studio", snapshot.library, snapshot.assets);
  if (!result.ok) throw new Error(result.problem);
  return valid(withButton(result.doc));
};

const screenOf = (doc: DesignFile, id: string) => {
  const screen = doc.pages.flatMap((page) => page.screens).find((item) => item.id === id);
  if (!screen) throw new Error(`no screen ${id}`);
  return screen;
};

describe("a library snapshot", () => {
  test("carries only the file's own tokens and components, its instances renamed to the kit", () => {
    const { library, assets } = studioSnapshot();
    expect(library).toMatchObject({
      file: "kit-file",
      title: "Studio kit",
      rev: 4,
      note: "Buttons",
    });
    expect(Object.keys(library.tokens ?? {}).sort()).toEqual([
      "color.brand",
      "color.on-brand",
      "radius.button",
    ]);
    expect(Object.keys(library.components ?? {}).sort()).toEqual(["badge", "button", "chip"]);
    // button draws chip: inside the snapshot it draws studio.chip.
    expect(
      findNode(library.components?.button?.root ?? { id: "", type: "frame" }, "chip"),
    ).toMatchObject({
      of: "studio.chip",
    });
    // The picture the badge draws comes along, tagged with the kit, without its alias.
    expect(library.assets).toEqual([markId]);
    expect(assets[markId]).toMatchObject({ name: "Mark.png", kit: "studio" });
    expect(assets[markId]?.alias).toBeUndefined();
  });

  test("never carries the libraries the library itself links", () => {
    const inner = taken(snapshotLibrary(studioKit(), { ...kitMeta, file: "inner" }, "inner"));
    const layered = applyLibraryLink(studioKit(), "inner", inner.library, inner.assets);
    if (!layered.ok) throw new Error(layered.problem);
    const outer = taken(snapshotLibrary(layered.doc, kitMeta, "studio"));
    expect(Object.keys(outer.library.components ?? {}).sort()).toEqual(["badge", "button", "chip"]);
    expect(JSON.stringify(outer.library)).not.toMatch(/inner\./);

    // A component drawing the inner library's would name a kit the linking file lacks: refused.
    const drawsInner: DesignFile = {
      ...layered.doc,
      components: {
        ...layered.doc.components,
        card: {
          name: "Card",
          root: {
            id: "card",
            type: "frame",
            children: [{ id: "cta", type: "instance", of: "inner.button" }],
          },
        },
      },
    };
    const refused = snapshotLibrary(drawsInner, kitMeta, "studio");
    expect(refused).toEqual({ refused: expect.stringMatching(/card draws inner\.button/) });
  });
});

describe("tokens: one flat namespace, the file's own wins", () => {
  test("library tokens resolve beneath the file's; a local one overrides, deleting it resets", () => {
    const doc = linkedApp();
    expect(tokenValue(effectiveTokens(doc), "color.brand", "dark")).toBe("#6688ff");
    expect(tokenProvenance(doc, "color.brand")).toEqual({ kind: "library", kit: "studio" });
    expect(tokenProvenance(doc, "color.text")).toEqual({ kind: "local" });

    const themed = applyOps(doc, [
      { op: "tokens", set: { "color.brand": { type: "color", value: "#00aa55" } } } as Op,
    ]);
    if (!themed.ok) throw new Error(JSON.stringify(themed.problems));
    expect(tokenProvenance(themed.file, "color.brand")).toEqual({
      kind: "overrides",
      kit: "studio",
    });
    expect(tokenValue(effectiveTokens(themed.file), "color.brand", "light")).toBe("#00aa55");
    // The library's own button now draws in the file's colour.
    const spec = specAnswer(themed.file, screenOf(themed.file, "home"), { layer: "save" });
    expect(JSON.stringify(spec)).toMatch(/#00aa55/);

    const reset = applyOps(themed.file, [{ op: "tokens", set: { "color.brand": null } } as Op]);
    if (!reset.ok) throw new Error(JSON.stringify(reset.problems));
    expect(tokenValue(effectiveTokens(reset.file), "color.brand", "light")).toBe("#3355ff");
    // The library's snapshot itself is untouched by either.
    expect(reset.file.libraries?.studio).toEqual(doc.libraries?.studio);
  });

  test("the tokens tool says which library each comes from or overrides", () => {
    const doc = linkedApp();
    const own = {
      ...doc,
      tokens: {
        ...doc.tokens,
        set: { ...doc.tokens.set, "radius.button": { type: "dimension" as const, value: 2 } },
      },
    };
    const answer = tokensAnswer(own, undefined) as {
      tokens: Record<string, Record<string, unknown>>;
    };
    expect(answer.tokens["color.brand"]).toMatchObject({ from: "studio" });
    expect(answer.tokens["radius.button"]).toMatchObject({ overrides: "studio", value: 2 });
    expect(answer.tokens["color.text"]?.from).toBeUndefined();
  });

  test("more tokens than a page holds say how to read the rest", () => {
    const set = Object.fromEntries(
      Array.from({ length: 230 }, (_, n) => [`space.t${n}`, { type: "dimension", value: n }]),
    );
    const many = { ...linkedApp(), libraries: {}, tokens: { modes: ["light"], set } };
    const first = tokensAnswer(many as unknown as DesignFile, undefined);
    expect(first).toMatchObject({
      more: "30 more tokens; read them with cursor 200.",
      cursor: 200,
    });
    const rest = tokensAnswer(many as unknown as DesignFile, undefined, first.cursor);
    expect(Object.keys(rest.tokens)).toHaveLength(30);
    expect(rest).not.toHaveProperty("more");
  });

  test("tokens a file repeats unchanged from its library are counted, and listed on asking", () => {
    const doc = linkedApp();
    const own = {
      ...doc,
      tokens: {
        ...doc.tokens,
        set: {
          ...doc.tokens.set,
          "color.on-brand": { type: "color" as const, value: "#ffffff" },
          "radius.button": { type: "dimension" as const, value: 2 },
        },
      },
    };
    type Answer = { tokens: Record<string, Record<string, unknown>>; unchanged?: string };
    const short = tokensAnswer(own, undefined) as Answer;
    expect(Object.keys(short.tokens)).not.toContain("color.on-brand");
    expect(short.tokens["radius.button"]).toMatchObject({ overrides: "studio", value: 2 });
    expect(short.tokens["color.brand"]).toMatchObject({ from: "studio" });
    expect(short.unchanged).toMatch(/^1 .*unchanged: true/);
    const all = tokensAnswer(own, undefined, 0, true) as Answer;
    expect(all.tokens["color.on-brand"]).toMatchObject({ overrides: "studio", value: "#ffffff" });
    expect(all.unchanged).toBeUndefined();
  });

  test("a library's tokens count their uses in its components", () => {
    const answer = tokensAnswer(studioKit(), undefined) as {
      tokens: Record<string, { uses?: number }>;
    };
    expect(answer.tokens["color.brand"]?.uses).toBe(1);
    expect(answer.tokens["radius.button"]?.uses).toBe(2);
  });
});

describe("components: <kit>.<id> beside the file's own", () => {
  test("an instance of a linked component draws, reads, inspects and exports", async () => {
    const doc = linkedApp();
    expect(Object.keys(effectiveComponents(doc) ?? {})).toEqual(
      expect.arrayContaining(["studio.button", "studio.chip", "studio.badge"]),
    );
    expect(componentProvenance(doc, "studio.button")).toEqual({
      kind: "library",
      kit: "studio",
      sourceId: "button",
    });
    const drawn = drawnTree(doc, screenOf(doc, "home"));
    expect(findNode(drawn, "save/label")).toMatchObject({ text: "Save" });
    // The kit's own instance inside it draws too.
    expect(findNode(drawn, "save/chip/glyph")).toMatchObject({ type: "icon" });
    expect(drawn.children?.find((child) => child.id === "save")).toMatchObject({ opacity: 0.8 });

    const head = outline(doc, 3, undefined, 0, new Map([["kit-file", 6]])) as Record<
      string,
      unknown
    >;
    expect(head.libraries).toEqual({
      studio: {
        file: "kit-file",
        title: "Studio kit",
        rev: 4,
        latestRev: 6,
        components: 3,
        tokens: 3,
      },
    });
    expect(Object.keys(head.components as object)).toContain("studio.button");

    const packet = await buildPacket({
      doc,
      title: "App",
      version: 3,
      picture: () => undefined,
      font: () => undefined,
    });
    const css = packet.files.find((file) => file.path === "tokens/css/tokens.css")?.data;
    expect(String(css)).toMatch(/color-brand/);
    const home = packet.files.find((file) => file.path.endsWith("screens/Home.css"))?.data;
    expect(String(home)).toMatch(/color-brand/);
  });

  test("outline lists the linked components the file places, and the rest on asking", () => {
    // Home places studio.button, which draws studio.chip; nothing places studio.badge.
    const doc = linkedApp();
    const head = outline(doc, 3) as { components?: object; unlisted?: string };
    expect(Object.keys(head.components ?? {}).sort()).toEqual(["studio.button", "studio.chip"]);
    expect(head.unlisted).toMatch(/^1 more .*components: true/);
    const all = componentsList(doc, 3) as { components?: object; pages?: unknown };
    expect(Object.keys(all.components ?? {}).sort()).toEqual([
      "studio.badge",
      "studio.button",
      "studio.chip",
    ]);
    expect(all.pages).toBeUndefined();
  });

  test("find says when an ID is no component, screen, token or picture here", () => {
    const doc = linkedApp();
    expect(findAnswer(doc, "window-pill").hint).toBe(
      "No component, screen, token or picture window-pill here, and no words match it.",
    );
    expect(findAnswer(doc, "chip").hint).toMatch(/linked: studio\.chip/);
    expect(findAnswer(doc, "settings").hint).toMatch(/^settings is a screen/);
    expect(findAnswer(doc, "{color.nope}").hint).toMatch(/^No token \{color\.nope\} here/);
  });

  test("a file can't draw a kit component it doesn't link, nor name a kit with a dot", () => {
    const missing = checkFile(withButton(appFile()), { icon: isIcon });
    expect(missing.ok).toBe(false);
    const { library, assets } = studioSnapshot();
    expect(applyLibraryLink(appFile(), "Studio.kit", library, assets)).toMatchObject({ ok: false });
    // A library whose carried picture isn't in the file doesn't read.
    const linked = linkedApp();
    const { [markId]: _gone, ...rest } = linked.assets ?? {};
    expect(checkFile({ ...linked, assets: rest }, { icon: isIcon }).ok).toBe(false);
  });

  test("a linked component is changed in its library, not here", () => {
    const result = applyOps(linkedApp(), [
      {
        op: "set",
        component: "studio.button",
        layers: ["label"],
        fields: { text: "No" },
      } as unknown as Op,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]?.message).toMatch(/linked library/);
  });
});

describe("linking and unlinking through edit ops", () => {
  const source: LinkSource = studioSnapshot();

  test("link_library takes the library the tool layer read; unlink keep used copies what is used", () => {
    const linked = applyOps(
      appFile(),
      [{ op: "link_library", id: "studio", from: "Studio kit" } as Op],
      { libraries: new Map([[0, source]]) },
    );
    if (!linked.ok) throw new Error(JSON.stringify(linked.problems));
    expect(linked.notes[0]).toMatch(/Linked Studio kit \(Version 4\) as studio: 3 components/);
    expect(linked.file.assets?.[markId]).toMatchObject({ kit: "studio" });

    const used = valid(withButton(linked.file));
    const kept = applyOps(used, [{ op: "unlink_library", id: "studio" } as Op]);
    if (!kept.ok) throw new Error(JSON.stringify(kept.problems));
    expect(kept.file.libraries).toBeUndefined();
    // The button and the chip it draws are the file's own now; Home draws the same.
    expect(Object.keys(kept.file.components ?? {}).sort()).toEqual(["button", "chip"]);
    expect(findNode(screenOf(kept.file, "home").root, "save")).toMatchObject({ of: "button" });
    expect(
      findNode(kept.file.components?.button?.root ?? { id: "", type: "frame" }, "chip"),
    ).toMatchObject({ of: "chip" });
    expect(Object.keys(kept.file.tokens.set)).toEqual(
      expect.arrayContaining(["color.brand", "color.on-brand", "radius.button"]),
    );
    expect(kept.notes[0]).toMatch(/Copied into this file: button, chip/);
    // The badge's picture went with the library: nothing here drew it.
    expect(kept.file.assets?.[markId]).toBeUndefined();
    expect(JSON.stringify(drawnTree(kept.file, screenOf(kept.file, "home")))).toBe(
      JSON.stringify(drawnTree(used, screenOf(used, "home"))),
    );
  });

  test("linking brings in the library's modes the file lacks, and says so", () => {
    const lightOnly = valid({
      ...appFile(),
      tokens: {
        modes: ["light"],
        set: {
          "color.text": { type: "color", value: "#111111" },
          "color.ground": { type: "color", value: "#ffffff" },
        },
      },
    });
    const linked = applyOps(
      lightOnly,
      [{ op: "link_library", id: "studio", from: "Studio kit" } as Op],
      { libraries: new Map([[0, source]]) },
    );
    if (!linked.ok) throw new Error(JSON.stringify(linked.problems));
    expect(linked.file.tokens.modes).toEqual(["light", "dark"]);
    expect(linked.notes[0]).toMatch(/Added its mode dark\.$/);
    expect(tokenValue(effectiveTokens(linked.file), "color.brand", "dark")).toBe("#6688ff");
  });

  test("find of a token's bare name says it is a token and how to find its uses", () => {
    expect(findAnswer(studioKit(), "color.brand").hint).toBe(
      "color.brand is a token; find {color.brand} for its uses.",
    );
    expect(findAnswer(studioKit(), "color.brandy").hint).toMatch(/^No component, screen, token/);
  });

  test("a library whose first mode is dark brings dark too, though no token names it", () => {
    const kit = studioKit();
    const darkFirst = studioSnapshot({
      ...kit,
      tokens: {
        modes: ["dark", "light"],
        set: {
          ...kit.tokens.set,
          "color.brand": { type: "color", value: "#6688ff", modes: { light: "#3355ff" } },
        },
      },
    });
    const lightOnly = valid({
      ...appFile(),
      tokens: {
        modes: ["light"],
        set: {
          "color.text": { type: "color", value: "#111111" },
          "color.ground": { type: "color", value: "#ffffff" },
        },
      },
    });
    const linked = applyOps(
      lightOnly,
      [{ op: "link_library", id: "studio", from: "Studio kit" } as Op],
      { libraries: new Map([[0, darkFirst]]) },
    );
    if (!linked.ok) throw new Error(JSON.stringify(linked.problems));
    expect(linked.file.tokens.modes).toEqual(["light", "dark"]);
    expect(linked.notes[0]).toMatch(/Added its mode dark\.$/);
    expect(tokenValue(effectiveTokens(linked.file), "color.brand", "dark")).toBe("#6688ff");
    expect(tokenValue(effectiveTokens(linked.file), "color.brand", "light")).toBe("#3355ff");
  });

  test("unlink keep none refuses while anything uses the library, and unlinks once nothing does", () => {
    const refused = applyOps(linkedApp(), [
      { op: "unlink_library", id: "studio", keep: "none" } as Op,
    ]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.problems[0]?.message).toMatch(/still used: studio\.button/);
    const { library, assets } = studioSnapshot();
    const unused = applyLibraryLink(appFile(), "studio", library, assets);
    if (!unused.ok) throw new Error(unused.problem);
    const gone = unlinkLibrary(unused.doc, "studio", "none");
    expect(gone).toMatchObject({ ok: true });
    if (gone.ok) expect(gone.doc).toEqual(valid(appFile()));
  });

  test("a link without the library read, or one the tool layer refused, fails its step", () => {
    const blind = applyOps(appFile(), [{ op: "link_library", id: "studio", from: "x" } as Op]);
    expect(blind).toMatchObject({ ok: false, step: 1 });
    const refused = applyOps(appFile(), [{ op: "link_library", id: "studio", from: "x" } as Op], {
      libraries: new Map([[0, { refused: "from: a file can't link itself." }]]),
    });
    if (!refused.ok) expect(refused.problems[0]?.message).toBe("from: a file can't link itself.");
  });

  test("detaching copies the component and the kit components it draws, and repoints instances", () => {
    const result = detachLibraryComponent(linkedApp(), "studio.button", "save-button");
    if (!result.ok) throw new Error(result.problem);
    const { file, id } = result.doc;
    expect(id).toBe("save-button");
    expect(findNode(screenOf(file, "home").root, "save")).toMatchObject({ of: "save-button" });
    expect(
      findNode(file.components?.["save-button"]?.root ?? { id: "", type: "frame" }, "chip"),
    ).toMatchObject({ of: "chip" });
    expect(file.libraries?.studio).toBeDefined();
    valid(file);
    expect(detachLibraryComponent(linkedApp(), "studio.nope")).toMatchObject({ ok: false });
  });
});

describe("pulling a newer Version", () => {
  /** Studio kit's Version 7: badge gone, button without pressed, color.on-brand renamed. */
  const nextKit = (): DesignFile => {
    const kit = studioKit();
    const { badge: _badge, ...components } = kit.components ?? {};
    const button = components.button;
    const { "color.on-brand": _old, ...set } = kit.tokens.set;
    const plain = JSON.parse(JSON.stringify(components).replaceAll("color.on-brand", "color.ink"));
    return checked({
      ...kit,
      tokens: { ...kit.tokens, set: { ...set, "color.ink": { type: "color", value: "#fefefe" } } },
      components: {
        ...plain,
        button: {
          ...plain.button,
          props: {
            ...button?.props,
            state: { kind: "variant", options: ["rest"], default: "rest" },
          },
        },
      },
    });
  };

  const usingAll = (): DesignFile => {
    const doc = linkedApp();
    const settings = screenOf(doc, "settings");
    return valid({
      ...doc,
      pages: doc.pages.map((page) => ({
        ...page,
        screens: page.screens.map((screen) =>
          screen.id === "settings"
            ? {
                ...settings,
                root: {
                  ...settings.root,
                  children: [
                    { id: "logo", type: "instance", of: "studio.badge" },
                    { id: "fine", type: "text", text: "v2", color: "{color.on-brand}" },
                  ],
                },
              }
            : screen,
        ),
      })),
    });
  };

  test("names the changed screens and what the Version drops that the file still uses", () => {
    const current = usingAll();
    const next = studioSnapshot(nextKit(), 7);
    const moved = applyLibraryLink(current, "studio", next.library, next.assets);
    if (!moved.ok) throw new Error(moved.problem);
    const diff = libraryUpdateDiff(current, moved.doc, "studio");
    expect(diff.screens).toEqual(["home", "settings"]);
    expect(diff.broken).toEqual([
      { kind: "component", id: "studio.badge", name: "Badge" },
      { kind: "variant", id: "studio.button", name: "Button", problem: "props.state: use rest." },
      { kind: "token", id: "color.on-brand" },
    ]);
    // As pulled, the file no longer reads; kept as its own, it does and draws as before.
    expect(checkFile(moved.doc, { icon: isIcon }).ok).toBe(false);
    const kept = valid(keepRemovedFromLibrary(current, moved.doc, "studio"));
    expect(kept.libraries?.studio?.rev).toBe(7);
    expect(Object.keys(kept.components ?? {}).sort()).toEqual(["badge", "button", "chip"]);
    expect(findNode(screenOf(kept, "settings").root, "logo")).toMatchObject({ of: "badge" });
    expect(findNode(screenOf(kept, "home").root, "save")).toMatchObject({ of: "button" });
    expect(kept.tokens.set["color.on-brand"]).toEqual({ type: "color", value: "#ffffff" });
    // The badge's picture stays, as the file's own.
    expect(kept.assets?.[markId]).toBeDefined();
    expect(kept.assets?.[markId]?.kit).toBeUndefined();
  });

  test("an update that drops nothing in use changes only what it changes", () => {
    const current = linkedApp();
    const kit = studioKit();
    const next = studioSnapshot(
      checked({
        ...kit,
        tokens: {
          ...kit.tokens,
          set: { ...kit.tokens.set, "color.brand": { type: "color", value: "#ff3366" } },
        },
      }),
      5,
    );
    const moved = applyLibraryLink(current, "studio", next.library, next.assets);
    if (!moved.ok) throw new Error(moved.problem);
    expect(libraryUpdateDiff(current, moved.doc, "studio")).toEqual({
      screens: ["home"],
      broken: [],
    });
    valid(moved.doc);
  });
});

describe("archives", () => {
  const source = (doc: DesignFile) => ({
    title: "App",
    rev: 3,
    touched: true,
    doc,
    versions: [
      {
        rev: 2,
        at: 1000,
        by: { kind: "person" as const, name: "You" },
        note: "Linked",
        kind: "person" as const,
        saved: true,
        doc: Buffer.from(JSON.stringify(doc)),
      },
    ],
    notes: [],
    asset: (id: string) =>
      id === markId ? { type: "image/png" as const, bytes: mark } : undefined,
  });

  test("format 2 carries the libraries, their pictures once, and saved Versions", () => {
    const doc = linkedApp();
    const collected = collectBundle(source(doc));
    if (!collected.ok) throw new Error(collected.reason);
    const { bytes, manifest } = packBundle(collected.bundle, "0.4.0", new Date(0));
    expect(manifest.format).toBe(2);
    expect(manifest.assets.map((item) => item.id)).toEqual([markId]);
    const back = unpackArchive(bytes);
    if (!back.ok) throw new Error(back.reason);
    expect(back.bundle.doc.libraries).toEqual(doc.libraries);
    expect(back.bundle.versions[0]).toMatchObject({ rev: 2, saved: true });
  });

  test("a format 1 archive still opens", () => {
    const collected = collectBundle(source(valid(appFile())));
    if (!collected.ok) throw new Error(collected.reason);
    const entries = unzipSync(packBundle(collected.bundle, "0.3.2", new Date(0)).bytes);
    const manifest = JSON.parse(strFromU8(entries["manifest.json"] as Uint8Array));
    const older = zipSync({
      ...entries,
      "manifest.json": strToU8(JSON.stringify({ ...manifest, format: 1 })),
    });
    const back = unpackArchive(older);
    expect(back.ok).toBe(true);
    const newer = zipSync({
      ...entries,
      "manifest.json": strToU8(JSON.stringify({ ...manifest, format: 3 })),
    });
    expect(unpackArchive(newer)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/newer Screens/),
    });
  });
});

describe("three-way merge with libraries", () => {
  test("a link made on one side lands whole with its pictures; the other side's edits stay", () => {
    const base = valid(appFile());
    const ours = linkedApp();
    const theirs = valid({
      ...base,
      pages: base.pages.map((page) => ({ ...page, name: "Flows, Tomas" })),
    });
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.libraries?.studio?.rev).toBe(4);
    expect(merged.doc.assets?.[markId]).toMatchObject({ kit: "studio" });
    expect(merged.doc.pages[0]?.name).toBe("Flows, Tomas");
    valid(merged.doc);
  });

  test("both sides moving the link differently clash as library:<kit>", () => {
    const base = linkedApp();
    const at = (rev: number) => {
      const next = studioSnapshot(studioKit(), rev);
      const moved = applyLibraryLink(base, "studio", next.library, next.assets);
      if (!moved.ok) throw new Error(moved.problem);
      return moved.doc;
    };
    const merged = mergeDocs(base, at(5), at(6));
    expect(merged.clashParts).toEqual(["library:studio"]);
    expect(merged.clashes).toEqual(["library Studio kit"]);
    expect(merged.doc.libraries?.studio?.rev).toBe(5);
  });

  test("a proposal's screen that draws a linked component needs the library's part", () => {
    const base = valid(appFile());
    const parts = proposalParts(base, linkedApp());
    const library = parts.find((part) => part.id === "library:studio");
    expect(library).toMatchObject({ kind: "other", name: "Library Studio kit", change: "added" });
    expect(parts.find((part) => part.id === "screen:home")?.needs).toContain("library:studio");
    // The library's picture is part of it, not a part of its own.
    expect(parts.some((part) => part.id === `picture:${markId}`)).toBe(false);
  });
});

describe("the resolved view", () => {
  test("is the file itself without libraries, and stable per file with them", () => {
    const plain = valid(appFile());
    expect(withLibraries(plain)).toBe(plain);
    expect(effectiveTokens(plain)).toBe(plain.tokens);
    const doc = linkedApp();
    expect(withLibraries(doc)).toBe(withLibraries(doc));
    expect(withLibraries(withLibraries(doc))).toBe(withLibraries(doc));
    expect(effectiveComponents(withLibraries(doc))).toBe(effectiveComponents(doc));
    expect(tokenProvenance(withLibraries(doc), "color.brand")).toEqual({
      kind: "library",
      kit: "studio",
    });
  });
});

describe("saved Versions in the store", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const fresh = () => {
    const dir = mkdtempSync(join(tmpdir(), "screens-libraries-"));
    dirs.push(dir);
    return dir;
  };
  const doc = JSON.stringify(valid(appFile()));
  const you = { kind: "person" as const, name: "You" };

  test("automatic Versions never count; saved ones, Keep and a marked one do", () => {
    const store = openStore(fresh());
    store.create({ id: "kit", title: "Studio kit", doc, by: null, touched: false, note: "Made" });
    // The ten-minute checkpoint of a person's edits, and an agent's edit.
    store.write("kit", 2, doc, true, { by: you, note: "Edited Home", kind: "person" });
    store.write("kit", 3, doc, false, { by: null, note: "Changed Home", kind: "agent" });
    expect(store.latestSaved().get("kit")).toBeUndefined();
    expect(store.versionRow("kit", 3)).toMatchObject({ kind: "agent", saved: false });
    store.write("kit", 4, doc, true, { by: you, note: "Buttons", kind: "person", saved: true });
    expect(store.latestSaved().get("kit")).toBe(4);
    store.write("kit", 5, doc, true, { by: null, note: "Kept", kind: "keep" });
    expect(store.latestSaved().get("kit")).toBe(5);
    store.write("kit", 6, doc, true, { by: you, note: "Edited Home", kind: "person" });
    store.markSaved("kit", 6);
    expect(store.versions("kit", 1, 0)[0]).toMatchObject({
      rev: 6,
      note: "Edited Home",
      saved: true,
    });
    // A file in Deleted offers no Version to link.
    store.setDeleted("kit", Date.now());
    expect(store.latestSaved().has("kit")).toBe(false);
    store.close();
  });

  test("an older database learns which Versions were saved: every Keep", () => {
    const dir = fresh();
    const first = openStore(dir);
    first.create({ id: "kit", title: "Studio kit", doc, by: null, touched: false, note: "Made" });
    first.write("kit", 2, doc, true, { by: null, note: "Kept", kind: "keep" });
    first.write("kit", 3, doc, true, { by: you, note: "Saved", kind: "person" });
    first.close();
    // Back to how version 4 left it.
    const raw = new Database(join(dir, "screens-v2.sqlite"));
    raw.exec(
      "UPDATE versions SET doc = (SELECT doc FROM files WHERE id = file); DROP TABLE packs; ALTER TABLE proposals DROP COLUMN agent; ALTER TABLE proposals DROP COLUMN story; ALTER TABLE versions DROP COLUMN saved;",
    );
    raw.pragma("user_version = 4");
    raw.close();
    const store = openStore(dir);
    expect(store.latestSaved().get("kit")).toBe(2);
    expect(store.versionRow("kit", 3)?.saved).toBe(false);
    store.close();
  });
});
