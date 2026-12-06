import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { applyDelta, diffNode, refFor, stateTree } from "../src/model/states.js";
import { nodeCss, shadowCss } from "../src/model/style.js";
import { makeResolver, tokenValue } from "../src/model/tokens.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const tokens = {
  modes: ["light", "dark"],
  set: {
    "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#1a1b26" } },
    "color.text": { type: "color", modes: { light: "#1b1b1b", dark: "#c0caf5" } },
    "color.accent": { type: "color", value: "{color.text}" },
    "space.4": { type: "dimension", value: 16 },
    "type.title": {
      type: "typography",
      value: { family: "Instrument Sans", size: 26, weight: 600, leading: 1.25 },
    },
  },
} as const;

function file(root: Node, extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens,
    pages: [
      {
        id: "main",
        name: "Pairing",
        screens: [{ id: "welcome", name: "Welcome", w: 390, h: 844, x: 0, y: 0, root }],
      },
    ],
    ...extra,
  } as DesignFile;
}

const welcome: Node = {
  id: "root",
  type: "frame",
  fill: "{color.ground}",
  pad: [112, 24],
  gap: "{space.4}",
  children: [
    { id: "title", type: "text", text: "Matter", font: "{type.title}", color: "{color.text}" },
    {
      id: "scan",
      type: "frame",
      h: 48,
      radius: 8,
      fill: "{color.accent}",
      children: [{ id: "scan-label", type: "text", text: "Scan the code" }],
    },
  ],
};

describe("checkFile", () => {
  test("accepts a tokenised screen and resolves aliases per mode", () => {
    const result = checkFile(file(welcome));
    expect(result.ok).toBe(true);
    expect(tokenValue(tokens, "color.accent", "dark")).toBe("#c0caf5");
  });

  test("names the layer and the field to fix, and several problems at once", () => {
    const bad = file({
      ...welcome,
      children: [
        { id: "title", type: "text", text: "x", size: "huge" },
        { id: "icon", type: "icon", icon: "star", children: [] },
        { id: "ghost", type: "frame", fill: "{color.nope}" },
      ],
    } as unknown as Node);
    const result = checkFile(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const text = result.problems.map((p) => `${p.at}: ${p.message}`).join("\n");
    expect(text).toContain("root/title: size is a number of px");
    expect(text).toContain("children: only a frame holds layers");
    expect(text).toContain("{color.nope} isn't in the file");
  });

  test("turns CSS words agents reach for into the matching field", () => {
    const result = checkFile(
      file({ id: "root", type: "frame", padding: 12, backgroundColor: "#fff" } as unknown as Node),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pages[0]?.screens[0]?.root).toMatchObject({ pad: 12, fill: "#fff" });
  });

  test("refuses url() in paints and shadows so a design can't reach the network", () => {
    const result = checkFile(
      file({ id: "root", type: "frame", fill: "linear-gradient(url(http://x), red)" }),
    );
    expect(result.ok).toBe(false);
  });

  test("finds alias cycles", () => {
    const cyclic = {
      modes: ["light"],
      set: { a: { type: "color", value: "{b}" }, b: { type: "color", value: "{a}" } },
    };
    const result = checkFile({ ...file(welcome), tokens: cyclic } as unknown as DesignFile);
    expect(result.ok).toBe(false);
  });
});

describe("states", () => {
  test("a state stores only its difference and Default edits carry through", () => {
    const failed: Node = {
      ...welcome,
      children: [
        {
          id: "title",
          type: "text",
          text: "Couldn't reach it",
          font: "{type.title}",
          color: "{color.text}",
        },
        ...(welcome.children?.slice(1) ?? []),
      ],
    };
    const delta = diffNode(welcome, failed);
    expect(delta).toEqual({
      edit: [{ id: "title", delta: { set: { text: "Couldn't reach it" } } }],
    });
    const moved = { ...welcome, gap: 24 } as Node;
    expect(applyDelta(moved, delta)).toMatchObject({ gap: 24 });
    expect(applyDelta(moved, delta).children?.[0]).toMatchObject({ text: "Couldn't reach it" });
  });
});

describe("applyOps", () => {
  test("a batch is all or nothing and blames the step", () => {
    const start = file(welcome);
    const result = applyOps(start, [
      { op: "set", screen: "welcome", layers: ["title"], fields: { text: "Hello" } },
      { op: "set", screen: "welcome", layers: ["missing"], fields: { text: "x" } },
    ]);
    expect(result).toMatchObject({ ok: false, step: 2 });
  });

  test("whole-screen writes, states, links with timers and events, start", () => {
    const start = file(welcome);
    const result = applyOps(start, [
      {
        op: "screen",
        id: "reaching",
        name: "Reaching",
        root: {
          type: "frame",
          children: [
            { type: "text", text: "Reaching the computer" },
            { type: "dots" },
            { type: "text", text: "Cancel" },
          ],
        },
      },
      { op: "state", screen: "reaching", id: "slow", name: "Slow" },
      {
        op: "set",
        screen: "reaching",
        state: "slow",
        layers: ["reaching-the-computer"],
        fields: { text: "Still reaching" },
      },
      { op: "link", from: { screen: "welcome", layer: "scan" }, to: { screen: "reaching" } },
      {
        op: "link",
        from: { screen: "reaching" },
        on: "after",
        after: 2000,
        label: "Computer answered",
        to: { screen: "welcome" },
      },
      {
        op: "link",
        from: { screen: "reaching" },
        on: "event",
        event: "Not reachable",
        kind: "failure",
        to: { screen: "reaching", state: "slow" },
      },
      { op: "start", screen: "welcome" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const reaching = screenById(result.file, "reaching");
    expect(reaching?.root.children?.map((c) => c.id)).toEqual([
      "reaching-the-computer",
      "dots",
      "cancel",
    ]);
    expect(reaching && stateTree(reaching, "slow").children?.[0]).toMatchObject({
      text: "Still reaching",
    });
    expect(reaching?.states?.[0]?.delta).toEqual({
      edit: [{ id: "reaching-the-computer", delta: { set: { text: "Still reaching" } } }],
    });
    expect(result.file.links).toHaveLength(3);
  });

  test("removing a layer from Default drops its stale state overrides", () => {
    const step1 = applyOps(file(welcome), [
      { op: "state", screen: "welcome", id: "busy", name: "Busy" },
      {
        op: "set",
        screen: "welcome",
        state: "busy",
        layers: ["scan-label"],
        fields: { text: "Scanning" },
      },
    ]);
    if (!step1.ok) throw new Error(JSON.stringify(step1.problems));
    const step2 = applyOps(step1.file, [
      { op: "remove", screen: "welcome", layers: ["scan"] },
      {
        op: "layer",
        screen: "welcome",
        node: { id: "scan-label", type: "text", text: "Reused ID" },
      },
    ]);
    expect(step2.ok).toBe(true);
  });

  test("a screen's top frame is root unless named", () => {
    const done = applyOps(file(welcome), [
      { op: "screen", id: "next", root: { type: "frame", children: [] } },
    ]);
    expect(done.ok && screenById(done.file, "next")?.root.id).toBe("root");
  });

  test("a link from a layer that doesn't exist is refused", () => {
    const result = applyOps(file(welcome), [
      { op: "link", from: { screen: "welcome", layer: "nope" }, to: null },
    ]);
    expect(result).toMatchObject({ ok: false, step: 1 });
  });

  test("screens move across pages and keep their links", () => {
    const result = applyOps(file(welcome), [
      { op: "page", id: "settings", name: "Settings" },
      { op: "link", from: { screen: "welcome", layer: "scan" }, to: { screen: "welcome" } },
      { op: "screen", id: "welcome", page: "settings" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.pages.map((p) => p.screens.length)).toEqual([0, 1]);
    expect(result.file.links).toHaveLength(1);
  });
});

describe("reference pictures", () => {
  const assets = {
    "p-light": { name: "light.png", type: "image/png", w: 390, h: 844, bytes: 1 },
    "p-dark": { name: "dark.png", type: "image/png", w: 390, h: 844, bytes: 1 },
    "p-slow": { name: "slow.png", type: "image/png", w: 390, h: 844, bytes: 1 },
  } as const;

  test("are kept by state and mode, and the closest one is found", () => {
    const done = applyOps(file(welcome, { assets } as Partial<DesignFile>), [
      { op: "state", screen: "welcome", id: "slow", name: "Slow" },
      {
        op: "screen",
        id: "welcome",
        ref: "p-light",
        refs: { "default/dark": "p-dark", "slow/dark": "p-slow" },
      },
    ]);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    const screen = screenById(done.file, "welcome");
    expect(screen && refFor(screen, undefined, "light")).toBe("p-light");
    expect(screen && refFor(screen, undefined, "dark")).toBe("p-dark");
    expect(screen && refFor(screen, "slow", "dark")).toBe("p-slow");
    expect(screen && refFor(screen, "slow", "light")).toBeUndefined();
    const less = applyOps(done.file, [
      { op: "screen", id: "welcome", refs: { "default/dark": null } },
      { op: "remove_state", screen: "welcome", id: "slow" },
    ]);
    expect(less.ok && screenById(less.file, "welcome")?.refs).toBeUndefined();
  });

  test("refuse an unknown state, mode or picture", () => {
    const done = applyOps(file(welcome, { assets } as Partial<DesignFile>), [
      { op: "screen", id: "welcome", refs: { "gone/dark": "p-dark", "default/sepia": "p-dark" } },
    ]);
    expect(done.ok).toBe(false);
    const missing = applyOps(file(welcome, { assets } as Partial<DesignFile>), [
      { op: "screen", id: "welcome", refs: { default: "p-none" } },
    ]);
    expect(missing.ok).toBe(false);
  });
});

describe("nodeCss", () => {
  const light = makeResolver(tokens, "light");
  test("fill along the row's main axis grows; hug in a column fits content", () => {
    expect(
      nodeCss({ id: "f", type: "field", w: "fill" }, { resolve: light, parent: "row" }),
    ).toMatchObject({ flexGrow: 1, flexBasis: 0 });
    expect(
      nodeCss({ id: "b", type: "frame", w: "hug" }, { resolve: light, parent: "column" }),
    ).toMatchObject({ width: "fit-content" });
  });
  test("a turned layer rotates about its centre; zero draws no transform", () => {
    expect(
      nodeCss({ id: "c", type: "frame", rotate: -4 }, { resolve: light, parent: "column" }),
    ).toMatchObject({ transform: "rotate(-4deg)" });
    expect(
      nodeCss({ id: "c", type: "frame", rotate: 0 }, { resolve: light, parent: "column" }),
    ).not.toHaveProperty("transform");
  });
  test("typography tokens resolve, own fields win, tracking is em", () => {
    const css = nodeCss(
      { id: "t", type: "text", font: "{type.title}", weight: 700, tracking: 0.2 },
      { resolve: light, parent: "column" },
    );
    expect(css).toMatchObject({
      fontSize: "26px",
      fontWeight: 700,
      lineHeight: 1.25,
      letterSpacing: "0.2em",
    });
    expect(String(css.fontFamily)).toContain("Instrument Sans");
  });
  test("an overlay covers the device with its scrim", () => {
    const css = nodeCss(
      { id: "o", type: "frame", overlay: "center", scrim: "rgba(0,0,0,0.5)" },
      { resolve: light, parent: "column" },
    );
    expect(css).toMatchObject({
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.5)",
      justifyContent: "center",
    });
  });
  test("shadows get px units", () => {
    expect(shadowCss("0 4 12 0 #0003, 0 1 2 -1 rgba(0,0,0,0.2)")).toBe(
      "0 4px 12px 0 #0003, 0 1px 2px -1px rgba(0,0,0,0.2)",
    );
  });
});
