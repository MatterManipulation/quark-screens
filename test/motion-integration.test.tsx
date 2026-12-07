// @vitest-environment jsdom
// Screens 0.4.1 Live Motion wired end to end: a library's motions travel with its link
// (snapshot, unlink, copy in, pull an update, archives), canvas layers draw in Art (a still
// at rest, live where asked, the same sandbox across a state change), the board wakes a
// hovered or selected screen, and the capture sandbox draws each still on a fresh canvas.
import { act, createRef, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { outline, readMotion } from "../src/answers.js";
import { collectBundle } from "../src/archive/collect.js";
import { packBundle } from "../src/archive/pack.js";
import { unpackArchive } from "../src/archive/unpack.js";
import { applyOps } from "../src/model/edit.js";
import { isIcon } from "../src/model/icons.js";
import {
  applyLibraryLink,
  detachLibraryComponent,
  effectiveMotions,
  keepRemovedFromLibrary,
  type LinkSource,
  libraryUpdateDiff,
  motionProvenance,
  snapshotLibrary,
  unlinkLibrary,
  withLibraries,
} from "../src/model/libraries.js";
import { findNode } from "../src/model/states.js";
import type { Component, DesignFile, Motion, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { versionAnswer } from "../src/model/versions.js";
import { Art } from "../ui/art/Art.js";
import {
  buildMotionSandboxDoc,
  MAX_MOTION_PNG_DIMENSION,
  validatePngDataUri,
} from "../ui/art/motion-sandbox-doc.js";
import { Board } from "../ui/editor/Board.js";
import { useArrivalKey } from "../ui/play/arrival.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    unobserve() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, {
    ResizeObserver: Quiet,
    IntersectionObserver: Quiet,
    FontFace: Quiet,
  });
  Object.defineProperty(document, "fonts", {
    value: { add() {}, ready: Promise.resolve() },
    configurable: true,
  });
  // Nobody asked for reduced motion: a live canvas mounts its sandbox.
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
});

const NUCLEUS_CODE = `export default function mount(canvas, initial, kit) {
  return { frame(state) {}, dispose() {} };
}`;

const nucleus: Motion = {
  name: "Matter Nucleus",
  code: NUCLEUS_CODE,
  tokens: ["color.brand"],
  params: {
    shape: {
      kind: "choice",
      options: ["galaxy", "blackHole", "pulsar", "star"],
      default: "galaxy",
    },
    voice: { kind: "number", min: 0, max: 1, step: 0.05, default: 0 },
  },
};

const orb: Component = {
  name: "Orb",
  root: {
    id: "root",
    type: "frame",
    w: 120,
    h: 120,
    children: [{ id: "mark", type: "canvas", motion: "nucleus", w: 120, h: 120 }],
  },
  props: {
    shape: {
      kind: "variant",
      layer: "mark",
      options: ["galaxy", "blackHole", "pulsar", "star"],
      default: "galaxy",
    },
    voice: { kind: "number", layer: "mark", min: 0, max: 1, default: 0 },
  },
};

const screen = (id: string, children: Node[], x = 0) => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x,
  y: 0,
  root: { id: "root", type: "frame" as const, fill: "{color.ground}", children },
});

const valid = (doc: DesignFile) => {
  const read = checkFile(doc, { icon: isIcon });
  if (!read.ok) throw new Error(read.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
  return read.value;
};

/** The design system: a brand token, the Nucleus motion and an Orb that plays it. */
const kitFile = (
  motions: Record<string, Motion> = { nucleus },
  components: Record<string, Component> = { orb },
): DesignFile =>
  valid({
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: { "color.brand": { type: "color", modes: { light: "#3355ff", dark: "#88aaff" } } },
    },
    motions,
    components,
    pages: [
      {
        id: "p1",
        name: "Sheet",
        screens: [{ ...screen("sheet", []), root: { id: "root", type: "frame" } }],
      },
    ],
  });

/** An app file: Home has an Orb instance; Hero plays the linked motion straight. */
const appFile = (): DesignFile => ({
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: { "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#000000" } } },
  },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        screen("home", [{ id: "hero", type: "instance", of: "mk.orb", props: { shape: "star" } }]),
        screen(
          "hero",
          [
            {
              id: "glow",
              type: "canvas",
              motion: "mk.nucleus",
              w: 200,
              h: 100,
              params: { shape: "pulsar" },
              blend: "plus-lighter",
            },
          ],
          500,
        ),
      ],
    },
  ],
});

const taken = (source: LinkSource) => {
  if ("refused" in source) throw new Error(source.refused);
  return source;
};
const meta = { file: "kit-file", title: "Motion kit", rev: 3 };
const snapshot = (doc = kitFile(), rev = 3) => taken(snapshotLibrary(doc, { ...meta, rev }, "mk"));
const linked = (snap = snapshot()): DesignFile => {
  const result = applyLibraryLink(appFile(), "mk", snap.library, snap.assets);
  if (!result.ok) throw new Error(result.problem);
  return valid(result.doc);
};

describe("Libraries × Motions", () => {
  test("a snapshot carries the kit's motions and renames its components' canvas layers", () => {
    const { library } = snapshot();
    expect(library.motions).toEqual({ nucleus });
    expect(findNode(library.components?.orb?.root as Node, "mark")?.motion).toBe("mk.nucleus");
    const doc = linked();
    expect(Object.keys(effectiveMotions(doc) ?? {})).toEqual(["mk.nucleus"]);
    expect(withLibraries(doc).motions?.["mk.nucleus"]).toEqual(nucleus);
    expect(motionProvenance(doc, "mk.nucleus")).toEqual({
      kind: "library",
      kit: "mk",
      sourceId: "nucleus",
    });
    // A linked motion's canvas params are checked against its declared params.
    const wrong: unknown = JSON.parse(
      JSON.stringify(doc).replace('"shape":"pulsar"', '"shape":"comet"'),
    );
    const read = checkFile(wrong, { icon: isIcon });
    expect(read.ok ? [] : read.problems.map((p) => p.message)).toContainEqual(
      "params.shape: use one of galaxy, blackHole, pulsar, star.",
    );
  });

  test("a kit whose components play another library's motion is refused", () => {
    const source = {
      ...kitFile(),
      components: {
        orb: {
          ...orb,
          root: { ...orb.root, children: [{ id: "m", type: "canvas", motion: "x.y" }] },
        },
      },
    } as DesignFile;
    const result = snapshotLibrary(source, meta, "mk");
    expect("refused" in result && result.refused).toContain("orb plays x.y");
  });

  test("outline lists linked motions and each library's motion count; read reads one", () => {
    const doc = linked();
    const answer = outline(doc, 1) as Record<string, unknown>;
    expect(answer.motions).toEqual({
      "mk.nucleus": "Matter Nucleus: shape galaxy|blackHole|pulsar|star, voice 0..1",
    });
    expect((answer.libraries as Record<string, { motions?: number }>).mk?.motions).toBe(1);
    expect(readMotion(doc, 1, "mk.nucleus")?.motion.code).toBe(NUCLEUS_CODE);
  });

  test('unlink "used" makes the played motion the file\'s own and repoints every canvas', () => {
    const doc = linked();
    const none = unlinkLibrary(doc, "mk", "none");
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.problem).toContain("mk.nucleus");
    const used = unlinkLibrary(doc, "mk", "used");
    if (!used.ok) throw new Error(used.problem);
    const after = valid(used.doc);
    expect(after.libraries).toBeUndefined();
    expect(after.motions).toEqual({ nucleus });
    // The motion's token came along, and both the copied Orb and Hero play the local motion.
    expect(after.tokens.set["color.brand"]).toBeDefined();
    expect(findNode(after.components?.orb?.root as Node, "mark")?.motion).toBe("nucleus");
    expect(findNode(after.pages[0]?.screens[1]?.root as Node, "glow")?.motion).toBe("nucleus");
  });

  test("copying a linked component in carries its motion as the file's own", () => {
    const doc = linked();
    const result = detachLibraryComponent(doc, "mk.orb");
    if (!result.ok) throw new Error(result.problem);
    const after = valid(result.doc.file);
    expect(result.doc.id).toBe("orb");
    expect(after.motions).toEqual({ nucleus });
    expect(findNode(after.components?.orb?.root as Node, "mark")?.motion).toBe("nucleus");
    // Hero still plays the library's, which stays linked.
    expect(findNode(after.pages[0]?.screens[1]?.root as Node, "glow")?.motion).toBe("mk.nucleus");
  });

  test("an update that changes a motion names the screens; one that drops it keeps it local", () => {
    const doc = linked();
    const faster = linked(snapshot(kitFile({ nucleus: { ...nucleus, fps: 60 } }), 4));
    expect(libraryUpdateDiff(doc, faster, "mk")).toEqual({ screens: ["home", "hero"], broken: [] });

    // Version 5 drops the Nucleus (and the Orb that played it).
    const dropped = kitFile({ other: { name: "Other", code: NUCLEUS_CODE } }, {});
    const without = taken(snapshotLibrary(dropped, { ...meta, rev: 5 }, "mk"));
    const next = applyLibraryLink(doc, "mk", without.library, without.assets);
    if (!next.ok) throw new Error(next.problem);
    const diff = libraryUpdateDiff(doc, next.doc, "mk");
    expect(diff.broken).toContainEqual({
      kind: "motion",
      id: "mk.nucleus",
      name: "Matter Nucleus",
    });
    const kept = valid(keepRemovedFromLibrary(doc, next.doc, "mk"));
    expect(kept.motions).toEqual({ nucleus });
    expect(findNode(kept.pages[0]?.screens[1]?.root as Node, "glow")?.motion).toBe("nucleus");
    expect(findNode(kept.components?.orb?.root as Node, "mark")?.motion).toBe("nucleus");
  });

  test("a format 2 archive carries a library's motions", () => {
    const doc = linked();
    const collected = collectBundle({
      title: "App",
      rev: 2,
      touched: true,
      doc,
      versions: [],
      notes: [],
      asset: () => undefined,
    });
    if (!collected.ok) throw new Error(collected.reason);
    const back = unpackArchive(packBundle(collected.bundle, "0.4.1", new Date(0)).bytes);
    if (!back.ok) throw new Error(back.reason);
    expect(back.bundle.doc.libraries?.mk?.motions).toEqual({ nucleus });
    expect(valid(back.bundle.doc as DesignFile)).toBeDefined();
  });

  test("a saved Version says so to agents; a component set needs no screen", () => {
    const version = { rev: 2, at: 0, kind: "person" as const, by: null, note: "Kit" };
    expect(versionAnswer({ ...version, saved: true })).toMatchObject({ saved: true });
    expect(versionAnswer(version)).not.toHaveProperty("saved");
    const local = { ...kitFile(), pages: kitFile().pages };
    const result = applyOps(local, [
      { op: "set", component: "orb", layers: ["mark"], fields: { stillAt: 2 } },
    ]);
    expect(result.ok).toBe(true);
  });
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.restoreAllMocks();
});

function draw(element: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

/** The live sandboxes drawn inside the host (the cold-still capture sandbox lives elsewhere). */
const liveFrames = (el: HTMLElement) => [...el.querySelectorAll("iframe[sandbox]")];
const nothing = () => undefined;

describe("Art draws canvas layers", () => {
  const doc = linked();
  const hero = doc.pages[0]?.screens[1] as DesignFile["pages"][number]["screens"][number];

  test("at rest a still and no sandbox; live a sandbox; in capture neither", () => {
    const rest = draw(<Art file={doc} screen={hero} mode="dark" assetUrl={nothing} still />);
    const layer = rest.querySelector<HTMLElement>('[data-motion-id="mk.nucleus"]');
    expect(layer?.getAttribute("data-layer")).toBe("glow");
    expect(layer?.getAttribute("data-motion-light")).toBe("false");
    expect(JSON.parse(layer?.getAttribute("data-motion-params") ?? "{}")).toEqual({
      shape: "pulsar",
      voice: 0,
    });
    expect(JSON.parse(layer?.getAttribute("data-motion-tokens") ?? "{}")).toEqual({
      "color.brand": "#88aaff",
    });
    expect(layer?.style.mixBlendMode).toBe("plus-lighter");
    expect(layer?.querySelector("img[data-motion-still]")).not.toBeNull();
    expect(liveFrames(rest)).toHaveLength(0);
    act(() => root?.unmount());

    const live = draw(
      <Art file={doc} screen={hero} mode="light" assetUrl={nothing} still liveMotion />,
    );
    expect(liveFrames(live)).toHaveLength(1);
    expect(liveFrames(live)[0]?.getAttribute("sandbox")).toBe("allow-scripts");
    act(() => root?.unmount());

    const capture = draw(
      <Art file={doc} screen={hero} mode="light" assetUrl={nothing} still capture liveMotion />,
    );
    expect(liveFrames(capture)).toHaveLength(0);
    expect(document.querySelectorAll("[data-motion-capture-host]")).toHaveLength(0);
  });

  test("a state change keeps the same sandbox and sends it the new params", () => {
    const withStates = {
      ...doc,
      pages: [
        {
          ...doc.pages[0],
          screens: [
            {
              ...hero,
              states: [
                {
                  id: "hole",
                  name: "Black hole",
                  delta: {
                    edit: [{ id: "glow", delta: { set: { params: { shape: "blackHole" } } } }],
                  },
                },
              ],
            },
          ],
        },
      ],
    } as DesignFile;
    const shown = withStates.pages[0]?.screens[0] as typeof hero;
    let toState: (state: string | undefined) => void = () => {};
    function Playing() {
      const [state, setState] = useState<string | undefined>();
      toState = setState;
      return (
        <Art
          file={withStates}
          screen={shown}
          state={state}
          mode="light"
          assetUrl={nothing}
          liveMotion
        />
      );
    }
    const el = draw(<Playing />);
    const before = liveFrames(el)[0];
    expect(before).toBeDefined();
    act(() => toState("hole"));
    expect(liveFrames(el)[0]).toBe(before);
    const params = el
      .querySelector('[data-motion-id="mk.nucleus"]')
      ?.getAttribute("data-motion-params");
    expect(JSON.parse(params ?? "{}")).toMatchObject({ shape: "blackHole" });
  });

  test("Try it keeps a screen mounted while only its state changes", () => {
    const keys: (string | undefined)[] = [];
    let step: (screen: string, key: string) => void = () => {};
    function Probe() {
      const [at, setAt] = useState({ screen: "hero", key: "hero#0" });
      step = (screen, key) => setAt({ screen, key });
      keys.push(useArrivalKey(at.screen, at.key));
      return null;
    }
    draw(<Probe />);
    act(() => step("hero", "hero:hole#1"));
    act(() => step("home", "home#2"));
    act(() => step("hero", "hero#3"));
    expect([...new Set(keys)]).toEqual(["hero#0", "home#2", "hero#3"]);
  });
});

describe("the board wakes a hovered or selected screen", () => {
  const doc = linked();
  const page = doc.pages[0] as DesignFile["pages"][number];
  const board = (selected?: string) => (
    <Board
      ref={createRef()}
      doc={doc}
      page={page}
      mode="light"
      assetUrl={nothing}
      screen={selected}
      selected={new Set()}
      states={{}}
      onScreen={nothing}
      onLayer={nothing}
      onPickAt={nothing}
      onMove={nothing}
      onApply={nothing}
    />
  );

  test("at rest no screen holds a sandbox; hovering one wakes it; leaving calms it", () => {
    const el = draw(board());
    expect(liveFrames(el)).toHaveLength(0);
    const frame = el.querySelector<HTMLElement>('[data-screen="hero"] [data-layer="glow"]');
    act(() => {
      frame?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
    });
    expect(liveFrames(el)).toHaveLength(1);
    act(() => {
      frame
        ?.closest(".screens-frame-art")
        ?.dispatchEvent(
          new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }),
        );
    });
    expect(liveFrames(el)).toHaveLength(0);
  });

  test("the selected screen plays", () => {
    const el = draw(board("hero"));
    expect(liveFrames(el)).toHaveLength(1);
    expect(el.querySelector('[data-screen="hero"] iframe[sandbox]')).not.toBeNull();
  });
});

describe("the capture sandbox", () => {
  test("draws every capture on a fresh canvas, so no still keeps the last one's pixels", () => {
    // The module is prelude + kit + runtime + the user's code; with no code, the runtime is
    // handed `undefined` at the very end. Run everything before that hand-off as a plain script.
    const srcdoc = buildMotionSandboxDoc("");
    const moduleText = /<script type="module">([\s\S]*?)<\/script>/.exec(srcdoc)?.[1] ?? "";
    const bootstrap = moduleText.slice(
      0,
      moduleText.lastIndexOf(";window.__screensRuntime(undefined);"),
    );
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const win = frame.contentWindow as Window & typeof globalThis;
    const doc = frame.contentDocument as Document;
    doc.body.innerHTML = '<canvas id="c"></canvas>';
    // Each frame paints its tag on whatever the canvas already holds; toDataURL reads it back.
    (win.HTMLCanvasElement.prototype as HTMLCanvasElement).toDataURL = function (
      this: HTMLCanvasElement,
    ) {
      return `data:image/png;base64,${this.dataset.ink ?? ""}`;
    };
    const posted: { type: string; png?: string }[] = [];
    // The sandbox posts to its parent: the jsdom window itself, not the test's global.
    vi.spyOn(win.parent, "postMessage").mockImplementation((msg: unknown) => {
      posted.push(msg as { type: string; png?: string });
    });
    const script = doc.createElement("script");
    script.textContent = bootstrap;
    doc.body.append(script);
    const mounted: HTMLCanvasElement[] = [];
    const runtime = (win as unknown as { __screensRuntime: (fn: unknown) => void })
      .__screensRuntime;
    runtime((canvas: HTMLCanvasElement) => {
      mounted.push(canvas);
      return {
        frame(state: { params: { tag: string } }) {
          canvas.dataset.ink = `${canvas.dataset.ink ?? ""}${state.params.tag}`;
        },
      };
    });
    const capture = (reqId: string, tag: string) =>
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win.parent,
          data: {
            type: "capture",
            reqId,
            state: { width: 40, height: 40, dpr: 2, params: { tag }, t: 0, still: true },
          },
        }),
      );
    capture("a", "A");
    capture("b", "B");
    const stills = posted.filter((msg) => msg.type === "captured").map((msg) => msg.png);
    expect(stills).toEqual(["data:image/png;base64,A", "data:image/png;base64,B"]);
    expect(mounted).toHaveLength(2);
    expect(mounted[0]).not.toBe(mounted[1]);
    expect(doc.querySelectorAll("canvas")).toHaveLength(1);
    frame.remove();
  });

  test("takes a 2× still of a wide desktop canvas, up to 8192 px a side", () => {
    expect(MAX_MOTION_PNG_DIMENSION).toBe(8192);
    const ihdr = (w: number, h: number) => {
      const bytes = Buffer.alloc(33);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
      bytes.writeUInt32BE(13, 8);
      bytes.write("IHDR", 12, "ascii");
      bytes.writeUInt32BE(w, 16);
      bytes.writeUInt32BE(h, 20);
      return `data:image/png;base64,${bytes.toString("base64")}`;
    };
    expect(validatePngDataUri(ihdr(5760, 2400))).toEqual({ ok: true, width: 5760, height: 2400 });
    expect(validatePngDataUri(ihdr(8192, 8192)).ok).toBe(true);
    expect(validatePngDataUri(ihdr(8193, 100)).ok).toBe(false);
  });
});
