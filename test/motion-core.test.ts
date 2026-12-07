// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kitAnswer, outline, readMotion } from "../src/answers.js";
import { expandTree, propsApplied } from "../src/model/components.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { checkField } from "../src/model/field-check.js";
import { mergeDocs } from "../src/model/merge.js";
import { clashTitle } from "../src/model/merge-parts.js";
import {
  checkMotions,
  hashMotionCode,
  motionLimits,
  motionParamsProblems,
  resolveMotionParams,
  resolveMotionTokens,
} from "../src/model/motions.js";
import { planKeep, proposalParts, takeParts } from "../src/model/partial.js";
import { nodeCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { DesignFile, Motion, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { readBoundedMotionFile } from "../src/tools/asset-paths.js";
import { MotionCanvas } from "../ui/art/MotionCanvas.js";
import { captureMotionStill, settleMotions } from "../ui/art/motion-capture.js";
import {
  fromOklch,
  hueOf,
  MOTION_KIT_SOURCE,
  mix,
  motionKit,
  rgb,
  seeded,
} from "../ui/art/motion-kit.js";
import { MAX_LIVE_MOTIONS, MotionPool, motionStillKey } from "../ui/art/motion-pool.js";
import {
  buildMotionSandboxDoc,
  escapeInlineScript,
  MAX_MOTION_ERROR_CHARS,
  MAX_MOTION_PNG_CHARS,
  MOTION_SANDBOX_ATTR,
  motionSandboxCsp,
  rewriteMotionModule,
  validateMotionMessage,
  validatePngDataUri,
} from "../ui/art/motion-sandbox-doc.js";
import { sha256Base64 } from "../ui/art/sha256.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_MOTION_CODE = `export default function mount(canvas, initial, kit) {
  const ctx = canvas.getContext("2d");
  return {
    frame(state) {
      if (!ctx) return;
      const [r, g, b] = kit.rgb(state.tokens["color.accent"] || "#6366f1");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgb(" + r + "," + g + "," + b + ")";
      ctx.fillRect(0, 0, 8, 8);
    },
    dispose() {},
  };
}`;

const VALID_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function baseDoc(extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.accent": {
          type: "color",
          modes: { light: "#4f46e5", dark: "#818cf8" },
        },
        "color.warn": {
          type: "color",
          modes: { light: "#d97706", dark: "#fbbf24" },
        },
        "color.danger": {
          type: "color",
          modes: { light: "#dc2626", dark: "#f87171" },
        },
        "space.4": { type: "dimension", value: 16 },
      },
    },
    pages: [
      {
        id: "p1",
        name: "Main",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: { id: "root", type: "frame", children: [] },
          },
        ],
      },
    ],
    ...extra,
  };
}

let mountHost: HTMLDivElement | undefined;
afterEach(() => {
  mountHost?.remove();
  mountHost = undefined;
  vi.restoreAllMocks();
});

// ──────────────────────────────────────────────────────────────────────────────
// 1. Model, Limits, Validation & Pure Helpers
// ──────────────────────────────────────────────────────────────────────────────

describe("motion model & validation", () => {
  it("validates a well-formed motion and canvas layer with plus-lighter blend", () => {
    const doc = baseDoc({
      motions: {
        nucleus: {
          name: "Matter Nucleus",
          code: SAMPLE_MOTION_CODE,
          fps: 30,
          stillAt: 1.5,
          tokens: ["color.accent", "color.warn"],
          params: {
            shape: {
              kind: "choice",
              options: ["galaxy", "blackHole", "pulsar"],
              default: "galaxy",
            },
            voice: { kind: "number", min: 0, max: 1, step: 0.05, default: 0 },
            pointing: { kind: "toggle", default: false },
          },
        },
      },
      pages: [
        {
          id: "p1",
          name: "Main",
          screens: [
            {
              id: "home",
              name: "Home",
              w: 390,
              h: 844,
              x: 0,
              y: 0,
              root: {
                id: "root",
                type: "frame",
                children: [
                  {
                    id: "mark",
                    type: "canvas",
                    motion: "nucleus",
                    w: 112,
                    h: 64,
                    blend: "plus-lighter",
                    stillAt: 2.25,
                    params: { shape: "blackHole", voice: 0.5, pointing: true },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const res = checkFile(doc);
    expect(res.ok).toBe(true);

    // Verify blend: "plus-lighter" maps cleanly to CSS mixBlendMode
    const markNode = doc.pages[0]?.screens[0]?.root.children?.[0] as Node;
    const css = nodeCss(markNode, {
      resolve: makeResolver(doc.tokens, "dark"),
      parent: "column",
    });
    expect(css.mixBlendMode).toBe("plus-lighter");
    expect(css.width).toBe("112px");
    expect(css.height).toBe("64px");
  });

  it("enforces max 64 motions per file and 64 KB UTF-8 code cap", () => {
    // 64 motions is accepted
    const okMotions: Record<string, Motion> = {};
    for (let i = 0; i < motionLimits.count; i++) {
      okMotions[`m${i}`] = { name: `Motion ${i}`, code: SAMPLE_MOTION_CODE };
    }
    expect(checkMotions({ motions: okMotions })).toEqual([]);

    // 65 motions is rejected
    const tooMany = { ...okMotions, m64: { name: "One too many", code: SAMPLE_MOTION_CODE } };
    const countProblems = checkMotions({ motions: tooMany });
    expect(countProblems.some((p) => p.message.includes("64"))).toBe(true);

    // Exact 65536 UTF-8 bytes allowed; 65537 rejected (including multi-byte chars)
    const exactAscii = "a".repeat(motionLimits.codeBytes);
    expect(checkMotions({ motions: { exact: { name: "Exact", code: exactAscii } } })).toEqual([]);
    const overAscii = "a".repeat(motionLimits.codeBytes + 1);
    expect(checkMotions({ motions: { over: { name: "Over", code: overAscii } } })).toHaveLength(1);
    // 3-byte UTF-8 char '€': 21846 * 3 = 65538 bytes (> 65536 even though string.length < 65536)
    const overMultibyte = "€".repeat(21_846);
    expect(overMultibyte.length).toBeLessThan(motionLimits.codeBytes);
    expect(
      checkMotions({ motions: { utf8: { name: "UTF8", code: overMultibyte } } }).some((p) =>
        p.message.includes("65536"),
      ),
    ).toBe(true);
  });

  it("validates fps bounds, invalid IDs, stillAt, tokens, and param schemas", () => {
    expect(
      checkMotions({ motions: { ok: { name: "Ok", code: SAMPLE_MOTION_CODE, fps: 1 } } }),
    ).toEqual([]);
    expect(
      checkMotions({ motions: { ok: { name: "Ok", code: SAMPLE_MOTION_CODE, fps: 60 } } }),
    ).toEqual([]);

    for (const badFps of [0, -10, 61, 30.5, Number.NaN]) {
      expect(
        checkMotions({ motions: { bad: { name: "Bad", code: SAMPLE_MOTION_CODE, fps: badFps } } })
          .length,
      ).toBeGreaterThan(0);
    }

    for (const badId of ["", "_leading", "has space", "a".repeat(65), "bad/slash"]) {
      expect(
        checkMotions({ motions: { [badId]: { name: "Bad", code: SAMPLE_MOTION_CODE } } }).length,
      ).toBeGreaterThan(0);
    }

    const badParams = checkMotions({
      motions: {
        bad: {
          name: "Bad",
          code: SAMPLE_MOTION_CODE,
          stillAt: -1,
          params: {
            c1: { kind: "choice", options: ["a", "b"], default: "c" },
            cNull: { kind: "choice", options: null as never, default: "a" },
            n1: { kind: "number", min: 10, max: 5, default: 7 },
            n2: { kind: "number", min: 0, max: 1, step: 0, default: 0.5 },
            n3: { kind: "number", min: 0, max: 1, default: 2 },
            t1: { kind: "toggle", default: "yes" as never },
          },
        },
      },
    });
    expect(badParams.length).toBeGreaterThanOrEqual(7);

    // Malformed choice options (null / non-array) never throw in motionParamsProblems / resolveMotionParams
    const malformedMotion = {
      params: {
        shape: { kind: "choice", options: null as unknown as string[], default: "galaxy" },
      },
    } as unknown as Motion;
    expect(motionParamsProblems(malformedMotion, { shape: "galaxy" }).length).toBeGreaterThan(0);
    expect(resolveMotionParams(malformedMotion, { shape: "galaxy" })).toEqual({ shape: "galaxy" });
  });

  it("keeps CSS motion enum on non-canvas layers and motion IDs on canvas layers", () => {
    expect(checkField("motion", "spin", "icon")).toBeUndefined();
    expect(checkField("motion", "nucleus", "icon")).toBeDefined();
    expect(checkField("motion", "nucleus", "canvas")).toBeUndefined();
    expect(checkField("motion", "matter.nucleus", "canvas")).toBeUndefined();
    expect(checkField("motion", "bad id!", "canvas")).toBeDefined();
    expect(checkField("blend", "plus-lighter")).toBeUndefined();
  });

  it("resolves motion tokens per mode, merges/clamps params, and hashes code deterministically", () => {
    const doc = baseDoc();
    const motion: Motion = {
      name: "Test",
      code: SAMPLE_MOTION_CODE,
      tokens: ["color.accent", "space.4"],
      params: {
        shape: { kind: "choice", options: ["galaxy", "pulsar"], default: "galaxy" },
        voice: { kind: "number", min: 0, max: 1, default: 0.25 },
        pointing: { kind: "toggle", default: false },
      },
    };

    expect(resolveMotionTokens(motion, makeResolver(doc.tokens, "light"))).toEqual({
      "color.accent": "#4f46e5",
      "space.4": "16",
    });
    expect(resolveMotionTokens(motion, makeResolver(doc.tokens, "dark"))).toEqual({
      "color.accent": "#818cf8",
      "space.4": "16",
    });

    expect(
      resolveMotionParams(motion, {
        shape: "pulsar",
        voice: 5, // clamped to max 1
        pointing: true,
        unknown: "ignored",
      }),
    ).toEqual({ shape: "pulsar", voice: 1, pointing: true });

    expect(
      resolveMotionParams(motion, {
        shape: "invalid",
        voice: Number.NaN,
        pointing: "not-bool",
      }),
    ).toEqual({ shape: "galaxy", voice: 0.25, pointing: false });

    const h1 = hashMotionCode(SAMPLE_MOTION_CODE);
    const h2 = hashMotionCode(SAMPLE_MOTION_CODE);
    const h3 = hashMotionCode(`${SAMPLE_MOTION_CODE}\n// changed`);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(16);
    expect(h1).not.toBe(h3);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 2. Components: `number` prop & direct canvas `params` binding
// ──────────────────────────────────────────────────────────────────────────────

describe("component props -> canvas params binding", () => {
  const nucleusDoc = baseDoc({
    motions: {
      nucleus: {
        name: "Matter Nucleus",
        code: SAMPLE_MOTION_CODE,
        params: {
          shape: {
            kind: "choice",
            options: ["galaxy", "blackHole", "pulsar", "star"],
            default: "galaxy",
          },
          ink: { kind: "choice", options: ["accent", "warn", "danger"], default: "accent" },
          pointing: { kind: "toggle", default: false },
          voice: { kind: "number", min: 0, max: 1, step: 0.05, default: 0 },
        },
      },
    },
    components: {
      "matter-nucleus": {
        name: "Matter Nucleus",
        root: {
          id: "root",
          type: "frame",
          w: 112,
          h: 64,
          children: [
            { id: "mark", type: "canvas", motion: "nucleus", w: 112, h: 64 },
            { id: "caption", type: "text", text: "Idle" },
          ],
        },
        props: {
          shape: {
            kind: "variant",
            layer: "mark",
            options: ["galaxy", "blackHole", "pulsar", "star"],
            default: "galaxy",
          },
          ink: {
            kind: "variant",
            layer: "mark",
            options: ["accent", "warn", "danger"],
            default: "accent",
          },
          pointing: { kind: "toggle", layer: "mark", default: false },
          voice: { kind: "number", layer: "mark", min: 0, max: 1, step: 0.05, default: 0 },
          showCaption: { kind: "toggle", layer: "caption", default: true },
        },
      },
    },
    pages: [
      {
        id: "p1",
        name: "Main",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              children: [
                {
                  id: "hero-mark",
                  type: "instance",
                  of: "matter-nucleus",
                  props: {
                    shape: "star",
                    ink: "danger",
                    pointing: true,
                    voice: 0.75,
                    showCaption: false,
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  it("merges variant, toggle, and number props orthogonally into canvas.params with zero deltas", () => {
    expect(checkFile(nucleusDoc).ok).toBe(true);

    const comp = nucleusDoc.components?.["matter-nucleus"];
    const rootNode = nucleusDoc.pages[0]?.screens[0]?.root;
    const instance = rootNode?.children?.[0];
    expect(comp).toBeDefined();
    expect(rootNode).toBeDefined();
    expect(instance).toBeDefined();
    if (!comp || !rootNode || !instance) return;

    const applied = propsApplied(comp.root, instance, comp.props);
    const mark = applied.children?.find((c) => c.id === "mark");
    const caption = applied.children?.find((c) => c.id === "caption");

    expect(mark?.params).toEqual({
      shape: "star",
      ink: "danger",
      pointing: true,
      voice: 0.75,
    });
    expect(mark?.hidden).toBeUndefined();
    // Non-canvas toggle still hides/shows the layer as before
    expect(caption?.hidden).toBe(true);

    // Expanding full tree preserves merged canvas params
    const expanded = expandTree(rootNode, nucleusDoc.components);
    const expandedMark = expanded.children?.[0]?.children?.[0];
    expect(expandedMark?.id).toBe("hero-mark/mark");
    expect(expandedMark?.params).toEqual({
      shape: "star",
      ink: "danger",
      pointing: true,
      voice: 0.75,
    });
  });

  it("falls back to default for out-of-bounds number props and flags invalid instances in checkFile", () => {
    const comp = nucleusDoc.components?.["matter-nucleus"];
    expect(comp).toBeDefined();
    if (!comp) return;
    const outOfRangeInstance: Node = {
      id: "hero-mark",
      type: "instance",
      of: "matter-nucleus",
      props: { voice: 2.5 },
    };
    const applied = propsApplied(comp.root, outOfRangeInstance, comp.props);
    expect(applied.children?.[0]?.params).toEqual({
      shape: "galaxy",
      ink: "accent",
      pointing: false,
      voice: 0,
    });

    // Validation catches out-of-range instance number prop
    const badDoc: DesignFile = {
      ...nucleusDoc,
      pages: [
        {
          id: "p1",
          name: "Main",
          screens: [
            {
              id: "home",
              name: "Home",
              w: 390,
              h: 844,
              x: 0,
              y: 0,
              root: { id: "root", type: "frame", children: [outOfRangeInstance] },
            },
          ],
        },
      ],
    };
    const checked = checkFile(badDoc);
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.problems.some((p) => p.message.includes("props.voice"))).toBe(true);
    }
  });

  it("applies all variant deltas BEFORE direct canvas param bindings and validates component prop compatibility", () => {
    // Variant delta on a later prop resets mark.params, but earlier prop `shape` must survive!
    const root: Node = {
      id: "root",
      type: "frame",
      children: [{ id: "mark", type: "canvas", motion: "nucleus", w: 100, h: 100 }],
    };
    const applied = propsApplied(
      root,
      { id: "inst", type: "instance", of: "c", props: { shape: "pulsar", preset: "alt" } },
      {
        shape: {
          kind: "variant",
          layer: "mark",
          options: ["galaxy", "pulsar"],
          default: "galaxy",
        },
        preset: {
          kind: "variant",
          options: ["base", "alt"],
          default: "base",
          deltas: {
            alt: { edit: [{ id: "mark", delta: { set: { params: { ink: "warn" } } } }] },
          },
        },
      },
    );
    expect(applied.children?.[0]?.params).toEqual({ ink: "warn", shape: "pulsar" });

    // Component check catches undeclared param, unknown variant option, and out-of-range number bounds
    const mismatchDoc = baseDoc({
      motions: nucleusDoc.motions,
      components: {
        bad: {
          name: "Bad Nucleus",
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "mark", type: "canvas", motion: "nucleus", w: 100, h: 100 }],
          },
          props: {
            shape: {
              kind: "variant",
              layer: "mark",
              options: ["galaxy", "nebula"],
              default: "galaxy",
            },
            voice: { kind: "number", layer: "mark", min: 0, max: 2, default: 0.5 },
            nonexistent: { kind: "toggle", layer: "mark", default: false },
          },
        },
      },
    });
    const checked = checkFile(mismatchDoc);
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.problems.some((p) => p.message.includes("nebula"))).toBe(true);
      expect(checked.problems.some((p) => p.message.includes("0..2"))).toBe(true);
      expect(checked.problems.some((p) => p.message.includes("nonexistent"))).toBe(true);
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 3. MotionKit Math Parity with Matter (`sdk/color.ts` + `pixelArt.seeded`)
// ──────────────────────────────────────────────────────────────────────────────

describe("MotionKit primitives", () => {
  it("seeded() matches @matter/ui pixelArt.seeded exact sequence", () => {
    const next = seeded(0x5eed);
    // Reference LCG from Matter src/ui/pixel-art.ts
    let state = 0x5eed >>> 0;
    for (let i = 0; i < 20; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const expected = state / 4294967296;
      expect(next()).toBe(expected);
    }
    // Determinism across fresh calls
    const a = seeded(12345);
    const b = seeded(12345);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("rgb(), mix(), hueOf(), and fromOklch() match Matter src/sdk/color.ts exactly", () => {
    expect(rgb("#6366f1")).toEqual([99, 102, 241]);
    expect(rgb("#0f8")).toEqual([0, 255, 136]);
    expect(rgb("#6366f180")).toEqual([99, 102, 241]);
    expect(rgb("rgb(12, 34, 56)")).toEqual([12, 34, 56]);
    expect(rgb("rgba(100%, 50%, 0%, 0.5)")).toEqual([255, 128, 0]);
    expect(rgb("white")).toEqual([255, 255, 255]);
    expect(rgb("black")).toEqual([0, 0, 0]);
    expect(rgb("transparent")).toEqual([0, 0, 0]);
    expect(rgb("hsl(120 100% 50%)")).toEqual([0, 255, 0]);
    expect(rgb("hsla(240, 100%, 50%, 0.5)")).toEqual([0, 0, 255]);
    expect(rgb("oklch(0.7 0.15 240)")).toEqual(rgb(fromOklch(0.7, 0.15, 240)));
    expect(rgb("oklch(70% 37.5% 0.5turn)")).toEqual(rgb(fromOklch(0.7, 0.15, 180)));

    // mix(a, b, k): k of a laid over b -> mix(red, blue, 0.1) is mostly blue
    expect(mix("#ff0000", "#0000ff", 1)).toBe("#ff0000");
    expect(mix("#ff0000", "#0000ff", 0)).toBe("#0000ff");
    expect(mix("#ff0000", "#0000ff", 0.1)).toBe("#1a00e6");
    expect(mix("#ffffff", "#000000", 0.5)).toBe("#808080");

    // OKLCH round-trip & exact values matching Matter's color.ts
    const accent = "#6366f1";
    const { hue, chroma } = hueOf(accent);
    expect(hue).toBeGreaterThan(260);
    expect(hue).toBeLessThan(285);
    expect(chroma).toBeGreaterThan(0.18);
    expect(chroma).toBeLessThan(0.25);

    const vivid = fromOklch(0.7, 0.15, hue);
    expect(vivid).toMatch(/^#[0-9a-f]{6}$/);
    const roundTrip = hueOf(vivid);
    expect(Math.abs(((roundTrip.hue - hue + 540) % 360) - 180)).toBeLessThan(1.5);
    expect(Math.abs(roundTrip.chroma - 0.15)).toBeLessThan(0.01);

    // Pure achromatic white/black
    expect(fromOklch(1, 0, 0)).toBe("#ffffff");
    expect(fromOklch(0, 0, 0)).toBe("#000000");
  });

  it("MOTION_KIT_SOURCE executes identically to TS exports and contains no script breakout", () => {
    expect(MOTION_KIT_SOURCE).not.toMatch(/<\/script/i);
    expect(MOTION_KIT_SOURCE).not.toContain("<!--");
    const factory = new Function(
      `${MOTION_KIT_SOURCE}; return createMotionKit();`,
    ) as () => typeof motionKit;
    const inlineKit = factory();
    const s1 = motionKit.seeded(0x5eed);
    const s2 = inlineKit.seeded(0x5eed);
    expect([s1(), s1(), s1()]).toEqual([s2(), s2(), s2()]);
    expect(inlineKit.rgb("#4f46e5")).toEqual(motionKit.rgb("#4f46e5"));
    expect(inlineKit.rgb("white")).toEqual([255, 255, 255]);
    expect(inlineKit.rgb("hsl(120 100% 50%)")).toEqual([0, 255, 0]);
    expect(inlineKit.rgb("oklch(0.7 0.15 240)")).toEqual(motionKit.rgb("oklch(0.7 0.15 240)"));
    expect(inlineKit.mix("#ff0000", "#0000ff", 0.35)).toBe(
      motionKit.mix("#ff0000", "#0000ff", 0.35),
    );
    expect(inlineKit.hueOf("#4f46e5")).toEqual(motionKit.hueOf("#4f46e5"));
    expect(inlineKit.fromOklch(0.72, 0.14, 240)).toBe(motionKit.fromOklch(0.72, 0.14, 240));
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 4. Sandbox Security Invariants & postMessage Bridge Validator
// ──────────────────────────────────────────────────────────────────────────────

describe("null-origin sandbox security & postMessage validation", () => {
  it("enforces strict sandbox attribute and CSP as the very first tag in <head>", () => {
    expect(MOTION_SANDBOX_ATTR).toBe("allow-scripts");
    expect(MOTION_SANDBOX_ATTR).not.toContain("allow-same-origin");
    expect(MOTION_SANDBOX_ATTR).not.toContain("allow-top-navigation");
    expect(MOTION_SANDBOX_ATTR).not.toContain("allow-forms");
    expect(MOTION_SANDBOX_ATTR).not.toContain("allow-popups");

    const doc = buildMotionSandboxDoc(SAMPLE_MOTION_CODE, 30);
    const headMatch = /<head>([\s\S]*?)<\/head>/i.exec(doc);
    expect(headMatch).not.toBeNull();
    const headContent = (headMatch?.[1] ?? "").trimStart();
    const cspMatch = /^<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(
      headContent,
    );
    expect(cspMatch).not.toBeNull();
    const csp = cspMatch?.[1] ?? "";
    for (const directive of [
      "default-src 'none'",
      "frame-src 'none'",
      "child-src 'none'",
      "worker-src 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ]) {
      expect(csp).toContain(directive);
    }

    // script-src allows exactly the SHA-256 of the document's own two scripts — never inline at large
    const scriptSrc = /script-src ([^;]*);/.exec(csp)?.[1] ?? "";
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    const scripts = [...doc.matchAll(/<script( type="module")?>([\s\S]*?)<\/script>/g)];
    expect(scripts.map((m) => m[1] ?? "classic")).toEqual(["classic", ' type="module"']);
    expect(doc.match(/<script type="module">/g)).toHaveLength(1);
    const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("base64");
    expect(scriptSrc).toBe(scripts.map((m) => `'sha256-${digest(m[2] ?? "")}'`).join(" "));
    expect(csp).toBe(motionSandboxCsp(scripts.map((m) => digest(m[2] ?? ""))));
    // The user's code lives only in the module, after the prelude has shadowed every global
    const reporter = scripts[0]?.[2] ?? "";
    const moduleText = scripts[1]?.[2] ?? "";
    expect(reporter).not.toContain("kit.rgb");
    expect(moduleText).toContain("kit.rgb");
    expect(moduleText.indexOf('"RTCPeerConnection"')).toBeLessThan(200);
    expect(moduleText.indexOf('"RTCPeerConnection"')).toBeLessThan(
      moduleText.indexOf("createMotionKit"),
    );

    // Non-configurable shadowing of network & WebRTC globals in bootstrap prelude
    for (const api of [
      "RTCPeerConnection",
      "webkitRTCPeerConnection",
      "mozRTCPeerConnection",
      "RTCDataChannel",
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "EventSource",
      "sendBeacon",
      "HTMLIFrameElement",
      "HTMLObjectElement",
      "HTMLEmbedElement",
    ]) {
      expect(moduleText).toContain(`"${api}"`);
    }
    expect(moduleText).toContain('const FRAME_TAGS = ["iframe", "frame", "object", "embed"];');
    expect(moduleText).toContain('Object.defineProperty(proto, "createElement"');
    expect(moduleText).toContain('Object.defineProperty(proto, "createElementNS"');
    expect(doc).toContain("configurable: false, writable: false");

    // Capture handler disposes and remounts afresh per capture
    expect(doc).toContain('msg.type === "capture"');
    const captureIdx = doc.indexOf('msg.type === "capture"');
    expect(doc.slice(captureIdx, captureIdx + 300)).toContain("disposeInstance();");

    // Exact USER_LINE_OFFSET equals the newline count before user module line 1,
    // in both scripts; the user's line 1 follows the module's prelude, kit and runtime.
    const offsets = [...doc.matchAll(/const USER_LINE_OFFSET = (\d+);/g)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(2);
    expect(offsets[0]).toBe(offsets[1]);
    const userStart = doc.indexOf("function mount(canvas, initial, kit)");
    expect(userStart).toBeGreaterThan(doc.indexOf('<script type="module">'));
    const actualNewlinesBeforeUser = (doc.slice(0, userStart).match(/\n/g) ?? []).length;
    expect(offsets[0]).toBe(actualNewlinesBeforeUser);

    // Zero eval / new Function / blob: URLs inside generated sandbox doc
    expect(doc).not.toMatch(/\beval\s*\(/);
    expect(doc).not.toMatch(/\bnew\s+Function\b/);
    expect(doc).not.toContain("blob:");
  });

  it("hashes each script exactly as a browser parses it, so the CSP lets only those run", () => {
    const node = (text: string) =>
      createHash("sha256")
        .update(Buffer.from(new TextEncoder().encode(text)))
        .digest("base64");
    expect(sha256Base64("")).toBe("47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=");
    expect(sha256Base64("abc")).toBe("ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=");
    for (const text of ["a".repeat(55), "a".repeat(56), "a".repeat(64), "é☃𝄞\u2028", "x\uD800y"]) {
      expect(sha256Base64(text)).toBe(node(text));
    }
    expect(sha256Base64(MOTION_KIT_SOURCE)).toBe(node(MOTION_KIT_SOURCE));

    // The HTML parser turns CR LF / CR into LF and NUL into U+FFFD before hashing.
    const crlf =
      "// one\r\n// two\r// three\0\r\nexport default function mount() { return { frame() {} }; }\r\n";
    const doc = buildMotionSandboxDoc(crlf, 30);
    expect(doc).not.toContain("\r");
    expect(doc).not.toContain("\0");
    const moduleText = /<script type="module">([\s\S]*?)<\/script>/.exec(doc)?.[1] ?? "";
    expect(moduleText).toContain("// three\uFFFD\nfunction mount()");
    const scriptSrc = /script-src ([^;]*);/.exec(doc)?.[1] ?? "";
    expect(scriptSrc).toContain(`'sha256-${node(moduleText)}'`);
    // Line 3 of the user's code is still line 3 after normalizing.
    const offset = Number(/const USER_LINE_OFFSET = (\d+);/.exec(doc)?.[1]);
    const lines = doc.split("\n");
    expect(lines[offset]).toBe("// one");
    expect(lines[offset + 2]).toBe("// three\uFFFD");
  });

  it("neutralizes </script> and <!-- breakout attempts in motion code", () => {
    const hostile = `
      const payload = "</script><img src=x onerror=alert(1)>";
      const upper = "</SCRIPT ><script>evil()</script>";
      const mixed = "</sCrIpT/foo><!--<script>-->";
      export default function mount(canvas) {
        return { frame() {}, dispose() {} };
      }
    `;
    const escaped = escapeInlineScript(hostile);
    expect(escaped).not.toMatch(/<\/script/i);
    expect(escaped).not.toContain("<!--");

    const doc = buildMotionSandboxDoc(hostile, 30);
    // Exactly 2 closing script tags exist in the whole document: compile reporter + motion module
    const closingScripts = doc.match(/<\/script>/gi) ?? [];
    expect(closingScripts).toHaveLength(2);
    expect(doc).not.toContain("<!--");
  });

  it("rewrites export default forms accurately while ignoring strings and comments", () => {
    const inCommentAndString = `
      // export default function fake1() {}
      const s = "export default function fake2() {}";
      const t = \`hello \${"export default x"} world\`;
      export default function realMount(canvas, initial, kit) {
        return { frame() {}, dispose() {} };
      }
    `;
    const r1 = rewriteMotionModule(inCommentAndString);
    expect(r1.hasDefault).toBe(true);
    expect(r1.code).toContain("function realMount(");
    expect(r1.code).toContain("window.__screensRuntime(realMount);");
    expect(r1.code).toContain('"export default function fake2() {}"');

    const arrow = `export default (canvas, initial, kit) => ({ frame() {}, dispose() {} });`;
    const r2 = rewriteMotionModule(arrow);
    expect(r2.hasDefault).toBe(true);
    expect(r2.code).toContain("const __screensDefaultMount = (canvas, initial, kit) =>");

    const noExport = `function helper() { return 1; }`;
    expect(rewriteMotionModule(noExport).hasDefault).toBe(false);

    // `export { mount as default }` and mixed named/default export clause
    const namedAsDefault = `function mount(canvas) { return { frame() {}, dispose() {} }; }\nexport { mount as default };`;
    const r3 = rewriteMotionModule(namedAsDefault);
    expect(r3.hasDefault).toBe(true);
    expect(r3.code).toContain("window.__screensRuntime(mount);");
    expect(r3.code).not.toContain("as default");

    const mixedExport = `const helper = 1;\nfunction myMount(c) { return { frame() {} }; }\nexport { helper, myMount as default };`;
    const r4 = rewriteMotionModule(mixedExport);
    expect(r4.hasDefault).toBe(true);
    expect(r4.code).toContain("export { helper };");
    expect(r4.code).toContain("window.__screensRuntime(myMount);");

    // Regex after control condition `if (cond) /a{b}/` must not corrupt braceDepth
    const regexAfterIf = `function check(s) {\n  if (s) /foo{bar/.test(s);\n}\nexport default function mount(c) { return { frame() {} }; }`;
    const r5 = rewriteMotionModule(regexAfterIf);
    expect(r5.hasDefault).toBe(true);
    expect(r5.code).toContain("window.__screensRuntime(mount);");
  });

  it("strictly validates postMessage origin, source, shapes, PNG IHDR bounds, and byte limits", () => {
    const win = {} as MessageEventSource;
    const otherWin = {} as MessageEventSource;

    // Valid messages require origin === "null" AND matching source
    expect(
      validateMotionMessage({ origin: "null", source: win, data: { type: "ready" } }, win),
    ).toEqual({
      type: "ready",
    });
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: { type: "error", phase: "frame", message: "boom", line: 12 },
        },
        win,
      ),
    ).toEqual({ type: "error", phase: "frame", message: "boom", line: 12 });
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: { type: "captured", reqId: "cap-1", png: VALID_PNG },
        },
        win,
      ),
    ).toEqual({ type: "captured", reqId: "cap-1", png: VALID_PNG });

    // Non-"null" origin rejected even when source matches
    for (const badOrigin of ["", "https://evil.example", "http://localhost:3000", "file://"]) {
      expect(
        validateMotionMessage({ origin: badOrigin, source: win, data: { type: "ready" } }, win),
      ).toBeNull();
    }

    // Spoofed or null source rejected
    expect(
      validateMotionMessage({ origin: "null", source: otherWin, data: { type: "ready" } }, win),
    ).toBeNull();
    expect(
      validateMotionMessage({ origin: "null", source: win, data: { type: "ready" } }, null),
    ).toBeNull();
    expect(
      validateMotionMessage({ origin: "null", source: null, data: { type: "ready" } }, win),
    ).toBeNull();

    // Non-PNG data URIs, corrupt magic headers, and > 8192×8192 IHDR bombs rejected
    const hugeIhdr = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(hugeIhdr, 0);
    hugeIhdr.writeUInt32BE(13, 8);
    hugeIhdr.write("IHDR", 12, "ascii");
    hugeIhdr.writeUInt32BE(9000, 16);
    hugeIhdr.writeUInt32BE(9000, 20);
    const bombPng = `data:image/png;base64,${hugeIhdr.toString("base64")}`;
    expect(validatePngDataUri(bombPng).ok).toBe(false);

    for (const badPng of [
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PGh0bWw+",
      "javascript:alert(1)",
      "https://evil.example/a.png",
      "data:image/png;base64,not valid base64!!!",
      "data:image/png;base64,QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFB",
      bombPng,
    ]) {
      expect(
        validateMotionMessage(
          { origin: "null", source: win, data: { type: "captured", reqId: "cap-1", png: badPng } },
          win,
        ),
      ).toBeNull();
    }

    // Oversized PNG (> 4,000,000 chars) rejected
    const oversizedPng = `data:image/png;base64,${"A".repeat(MAX_MOTION_PNG_CHARS)}`;
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: { type: "captured", reqId: "cap-1", png: oversizedPng },
        },
        win,
      ),
    ).toBeNull();

    // Oversized error message (> 1024 chars) rejected
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: {
            type: "error",
            phase: "compile",
            message: "x".repeat(MAX_MOTION_ERROR_CHARS + 1),
          },
        },
        win,
      ),
    ).toBeNull();

    // Invalid phase / line / type rejected
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: { type: "error", phase: "network", message: "nope" },
        },
        win,
      ),
    ).toBeNull();
    expect(
      validateMotionMessage(
        {
          origin: "null",
          source: win,
          data: { type: "error", phase: "frame", message: "ok", line: -1 },
        },
        win,
      ),
    ).toBeNull();
    expect(
      validateMotionMessage(
        { origin: "null", source: win, data: { type: "exec", cmd: "ls" } },
        win,
      ),
    ).toBeNull();
  });

  it("enforces TOCTOU-safe bounded UTF-8 reads on motion path files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "screens-motion-path-"));
    try {
      const okPath = join(dir, "ok.js");
      await writeFile(okPath, SAMPLE_MOTION_CODE, "utf8");
      const ok = await readBoundedMotionFile(okPath);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.text).toBe(SAMPLE_MOTION_CODE);

      const bigPath = join(dir, "big.js");
      await writeFile(bigPath, "a".repeat(motionLimits.codeBytes + 1), "utf8");
      const big = await readBoundedMotionFile(bigPath);
      expect(big.ok).toBe(false);
      if (!big.ok) expect(big.reason).toContain("64 KB");

      const badUtf8Path = join(dir, "bad-utf8.js");
      await writeFile(badUtf8Path, Buffer.from([0xff, 0xfe, 0xfd, 0x80]));
      const badUtf8 = await readBoundedMotionFile(badUtf8Path);
      expect(badUtf8.ok).toBe(false);
      if (!badUtf8.ok) expect(badUtf8.reason).toContain("UTF-8");

      const binPath = join(dir, "bin.js");
      await writeFile(binPath, Buffer.from([0x61, 0x00, 0x62]));
      const bin = await readBoundedMotionFile(binPath);
      expect(bin.ok).toBe(false);
      if (!bin.ok) expect(bin.reason).toContain("binary");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 5. MotionPool LRU Eviction & Still Cache
// ──────────────────────────────────────────────────────────────────────────────

describe("MotionPool", () => {
  it("caps live sandboxes at 10 and evicts the least-recently-used slot", () => {
    expect(MAX_LIVE_MOTIONS).toBe(10);
    const pool = new MotionPool();
    const evicted: string[] = [];

    for (let i = 1; i <= 10; i++) {
      pool.acquire(`slot-${i}`, () => evicted.push(`slot-${i}`));
    }
    expect(pool.activeCount).toBe(10);
    expect(evicted).toEqual([]);

    // Touch slot-1 so slot-2 becomes the LRU entry
    pool.touch("slot-1");
    pool.acquire("slot-11", () => evicted.push("slot-11"));

    expect(pool.activeCount).toBe(10);
    expect(evicted).toEqual(["slot-2"]);
    expect(pool.isActive("slot-1")).toBe(true);
    expect(pool.isActive("slot-2")).toBe(false);
    expect(pool.isActive("slot-11")).toBe(true);

    pool.release("slot-1");
    expect(pool.activeCount).toBe(9);
    pool.dispose();
  });

  it("builds canonical still cache keys and evicts oldest stills at bounds", () => {
    const k1 = motionStillKey({
      codeHash: "abc123",
      width: 112,
      height: 64,
      mode: "dark",
      tokens: { "color.accent": "#818cf8", "color.warn": "#fbbf24" },
      params: { shape: "galaxy", voice: 0.2 },
      stillAt: 0,
    });
    const k2 = motionStillKey({
      codeHash: "abc123",
      width: 112,
      height: 64,
      mode: "dark",
      tokens: { "color.warn": "#fbbf24", "color.accent": "#818cf8" },
      params: { voice: 0.2, shape: "galaxy" },
      stillAt: 0,
    });
    const k3 = motionStillKey({
      codeHash: "abc123",
      width: 112,
      height: 64,
      dpr: 2,
      mode: "light",
      light: true,
      tokens: { "color.warn": "#fbbf24", "color.accent": "#818cf8" },
      params: { voice: 0.2, shape: "galaxy" },
      stillAt: 0,
    });
    const k4Dpr = motionStillKey({
      codeHash: "abc123",
      width: 112,
      height: 64,
      dpr: 1,
      mode: "dark",
      light: false,
      tokens: { "color.warn": "#fbbf24", "color.accent": "#818cf8" },
      params: { voice: 0.2, shape: "galaxy" },
      stillAt: 0,
    });
    const k5Light = motionStillKey({
      codeHash: "abc123",
      width: 112,
      height: 64,
      dpr: 2,
      mode: "dark",
      light: true,
      tokens: { "color.warn": "#fbbf24", "color.accent": "#818cf8" },
      params: { voice: 0.2, shape: "galaxy" },
      stillAt: 0,
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).not.toBe(k4Dpr);
    expect(k1).not.toBe(k5Light);

    const pool = new MotionPool({ maxStills: 2 });
    pool.setStill("a", VALID_PNG);
    pool.setStill("b", VALID_PNG);
    // Access "a" so "b" becomes LRU
    expect(pool.getStill("a")).toBe(VALID_PNG);
    pool.setStill("c", VALID_PNG);
    expect(pool.stillCount).toBe(2);
    expect(pool.getStill("b")).toBeUndefined();
    expect(pool.getStill("a")).toBe(VALID_PNG);
    expect(pool.getStill("c")).toBe(VALID_PNG);
    pool.dispose();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 6. MotionCanvas & settleMotions Runtime Behavior
// ──────────────────────────────────────────────────────────────────────────────

describe("MotionCanvas & settleMotions", () => {
  const motion: Motion = {
    name: "Pulse",
    code: SAMPLE_MOTION_CODE,
    fps: 30,
    stillAt: 0,
  };

  it("renders 0 iframes at rest and keeps the same iframe mounted on param updates", () => {
    const pool = new MotionPool();
    mountHost = document.createElement("div");
    document.body.appendChild(mountHost);
    const root = createRoot(mountHost);

    // Pre-seed still in pool so resting renders immediately with 0 iframes
    const restingKey = motionStillKey({
      codeHash: hashMotionCode(motion.code),
      width: 112,
      height: 64,
      dpr: 2,
      mode: "dark",
      light: false,
      tokens: { "color.accent": "#818cf8" },
      params: { shape: "galaxy" },
      stillAt: 0,
    });
    pool.setStill(restingKey, VALID_PNG);

    // Resting mode: 0 iframes, 1 still img with cached PNG
    act(() => {
      root.render(
        createElement(MotionCanvas, {
          layerId: "mark",
          motionId: "pulse",
          motion,
          width: 112,
          height: 64,
          mode: "dark",
          light: false,
          tokens: { "color.accent": "#818cf8" },
          params: { shape: "galaxy" },
          still: false,
          active: false,
          pool,
        }),
      );
    });
    expect(mountHost.querySelectorAll("iframe")).toHaveLength(0);
    expect(mountHost.querySelector<HTMLImageElement>("img[data-motion-still]")?.src).toBe(
      VALID_PNG,
    );

    // Active mode: mounts 1 null-origin iframe
    act(() => {
      root.render(
        createElement(MotionCanvas, {
          layerId: "mark",
          motionId: "pulse",
          motion,
          width: 112,
          height: 64,
          mode: "dark",
          light: false,
          tokens: { "color.accent": "#818cf8" },
          params: { shape: "galaxy" },
          still: false,
          active: true,
          pool,
        }),
      );
    });
    const iframe = mountHost.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe?.getAttribute("allowtransparency")).toBe("true");

    // Simulate sandbox posting "ready" with origin "null" and verify parent posts "init"
    const posted: unknown[] = [];
    const fakeWin = {
      postMessage: (msg: unknown) => posted.push(msg),
    } as unknown as Window;
    Object.defineProperty(iframe, "contentWindow", { value: fakeWin, configurable: true });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", { origin: "null", source: fakeWin, data: { type: "ready" } }),
      );
    });
    expect(posted).toHaveLength(1);
    expect((posted[0] as { type: string }).type).toBe("init");

    // Unsolicited `captured` message during live playback is ignored (never pollutes pool)
    const stillsBefore = pool.stillCount;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "null",
          source: fakeWin,
          data: { type: "captured", reqId: "unsolicited-1", png: VALID_PNG },
        }),
      );
    });
    expect(pool.stillCount).toBe(stillsBefore);

    // Change params/mode -> SAME iframe element stays mounted and receives "update"
    act(() => {
      root.render(
        createElement(MotionCanvas, {
          layerId: "mark",
          motionId: "pulse",
          motion,
          width: 112,
          height: 64,
          mode: "light",
          light: true,
          tokens: { "color.accent": "#4f46e5" },
          params: { shape: "blackHole" },
          still: false,
          active: true,
          pool,
        }),
      );
    });
    expect(mountHost.querySelector("iframe")).toBe(iframe);
    expect(posted.length).toBeGreaterThanOrEqual(2);
    expect(
      (posted.at(-1) as { type: string; state: { params: Record<string, unknown> } }).type,
    ).toBe("update");
    expect(
      (posted.at(-1) as { state: { params: Record<string, unknown> } }).state.params.shape,
    ).toBe("blackHole");

    // Spoofed error message (wrong source or wrong origin) is ignored; real error renders badge
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "null",
          source: {} as Window,
          data: { type: "error", phase: "frame", message: "spoofed-source" },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://evil.example",
          source: fakeWin,
          data: { type: "error", phase: "frame", message: "spoofed-origin" },
        }),
      );
    });
    expect(mountHost.querySelector("[data-motion-error]")).toBeNull();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "null",
          source: fakeWin,
          data: { type: "error", phase: "frame", message: "WebGL lost" },
        }),
      );
    });
    expect(mountHost.querySelector('[data-motion-error="frame"]')?.textContent).toContain(
      "WebGL lost",
    );

    // Second `load` event on iframe immediately tears it down (navigation guard)
    act(() => {
      iframe?.dispatchEvent(new Event("load"));
      iframe?.dispatchEvent(new Event("load"));
    });
    expect(mountHost.querySelector("iframe")).toBeNull();
    expect(mountHost.querySelector('[data-motion-error="frame"]')?.textContent).toContain(
      "navigation",
    );

    act(() => root.unmount());
    pool.dispose();
  });

  it("cold resting MotionCanvas auto-captures a 2x still and live MotionCanvas enforces ready deadline", async () => {
    const pool = new MotionPool();
    mountHost = document.createElement("div");
    document.body.appendChild(mountHost);
    const root = createRoot(mountHost);

    // Intercept off-screen capture iframe spawned by captureMotionStill
    const observer = new MutationObserver(() => {
      const iframe = document.body.querySelector<HTMLIFrameElement>(
        '[data-motion-capture-host] iframe[sandbox="allow-scripts"]',
      );
      if (!iframe || (iframe as { __hooked?: boolean }).__hooked) return;
      (iframe as { __hooked?: boolean }).__hooked = true;
      const fakeWin = {
        postMessage(msg: { type: string; reqId?: string }) {
          if (msg.type === "capture" && msg.reqId) {
            queueMicrotask(() => {
              window.dispatchEvent(
                new MessageEvent("message", {
                  origin: "null",
                  source: fakeWin as unknown as Window,
                  data: { type: "captured", reqId: msg.reqId, png: VALID_PNG },
                }),
              );
            });
          }
        },
      };
      Object.defineProperty(iframe, "contentWindow", { value: fakeWin, configurable: true });
      queueMicrotask(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "null",
            source: fakeWin as unknown as Window,
            data: { type: "ready" },
          }),
        );
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // 1. Cold resting MotionCanvas (empty pool) auto-captures and populates <img data-motion-still>
    act(() => {
      root.render(
        createElement(MotionCanvas, {
          layerId: "cold",
          motionId: "pulse",
          motion,
          width: 112,
          height: 64,
          mode: "dark",
          light: false,
          tokens: { "color.accent": "#818cf8" },
          params: { shape: "galaxy" },
          still: false,
          active: false,
          pool,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    observer.disconnect();
    expect(mountHost.querySelectorAll("iframe")).toHaveLength(0);
    expect(mountHost.querySelector<HTMLImageElement>("img[data-motion-still]")?.src).toBe(
      VALID_PNG,
    );
    expect(pool.stillCount).toBe(1);

    // 2. Live MotionCanvas whose iframe never sends `ready` tears down after readyTimeoutMs
    act(() => {
      root.render(
        createElement(MotionCanvas, {
          layerId: "hung",
          motionId: "pulse",
          motion,
          width: 112,
          height: 64,
          mode: "dark",
          light: false,
          tokens: { "color.accent": "#818cf8" },
          params: { shape: "galaxy" },
          still: false,
          active: true,
          readyTimeoutMs: 60,
          pool,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(mountHost.querySelector("iframe")).toBeNull();
    expect(mountHost.querySelector('[data-motion-error="init"]')?.textContent).toContain(
      "timed out",
    );

    act(() => root.unmount());
    pool.dispose();
  });

  it("settleMotions uses unzoomed data-motion-w/h, injects PNG, and fails on navigation or timeout", async () => {
    const doc = baseDoc({ motions: { pulse: motion } });
    const surface = document.createElement("div");
    const target = document.createElement("div");
    target.setAttribute("data-layer", "mark");
    target.setAttribute("data-motion-id", "pulse");
    target.setAttribute("data-motion-w", "112");
    target.setAttribute("data-motion-h", "64");
    target.setAttribute("data-motion-mode", "dark");
    target.setAttribute("data-motion-still-at", "1.25");
    // Even if getBoundingClientRect reports zoomed dimensions, data-motion-w/h wins!
    target.getBoundingClientRect = () => new DOMRect(0, 0, 56, 32);
    const img = document.createElement("img");
    img.setAttribute("data-motion-still", "");
    target.appendChild(img);
    surface.appendChild(target);
    document.body.appendChild(surface);

    // 1. Successful capture handshake via MutationObserver watching appended capture iframe
    const pool = new MotionPool();
    const observer = new MutationObserver(() => {
      const iframe = document.body.querySelector<HTMLIFrameElement>(
        '[data-motion-capture-host] iframe[sandbox="allow-scripts"]',
      );
      if (!iframe || (iframe as { __hooked?: boolean }).__hooked) return;
      (iframe as { __hooked?: boolean }).__hooked = true;
      const fakeWin = {
        postMessage(msg: {
          type: string;
          reqId?: string;
          state?: { width?: number; height?: number; dpr?: number; t?: number };
        }) {
          if (msg.type === "capture" && msg.reqId) {
            expect(msg.state?.width).toBe(112);
            expect(msg.state?.height).toBe(64);
            expect(msg.state?.dpr).toBe(2);
            expect(msg.state?.t).toBe(1.25);
            queueMicrotask(() => {
              window.dispatchEvent(
                new MessageEvent("message", {
                  origin: "null",
                  source: fakeWin as unknown as Window,
                  data: { type: "captured", reqId: msg.reqId, png: VALID_PNG },
                }),
              );
            });
          }
        },
      };
      Object.defineProperty(iframe, "contentWindow", { value: fakeWin, configurable: true });
      queueMicrotask(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "null",
            source: fakeWin as unknown as Window,
            data: { type: "ready" },
          }),
        );
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const errors = await settleMotions([surface], doc, { scale: 2, timeoutMs: 500, pool });
    observer.disconnect();

    expect(errors.size).toBe(0);
    expect(img.src).toBe(VALID_PNG);
    expect(pool.stillCount).toBe(1);
    expect(document.body.querySelector("[data-motion-capture-host] iframe")).toBeNull();

    // 2. Second load event on capture iframe terminates capture immediately
    const navObserver = new MutationObserver(() => {
      const iframe = document.body.querySelector<HTMLIFrameElement>(
        '[data-motion-capture-host] iframe[sandbox="allow-scripts"]',
      );
      if (!iframe || (iframe as { __navHooked?: boolean }).__navHooked) return;
      (iframe as { __navHooked?: boolean }).__navHooked = true;
      queueMicrotask(() => {
        iframe.dispatchEvent(new Event("load"));
        iframe.dispatchEvent(new Event("load"));
      });
    });
    navObserver.observe(document.body, { childList: true, subtree: true });
    const navRes = await captureMotionStill({
      motionId: "pulse",
      motion,
      width: 112,
      height: 64,
      dpr: 2,
      mode: "dark",
      light: false,
      tokens: {},
      params: {},
      timeoutMs: 500,
    });
    navObserver.disconnect();
    expect(navRes.ok).toBe(false);
    if (!navRes.ok) expect(navRes.error.message).toContain("navigation");

    // 3. Timeout path destroys capture iframe and reports error for layerId
    const timeoutErrors = await settleMotions([surface], doc, { scale: 2, timeoutMs: 60 });
    expect(timeoutErrors.get("mark")?.[0]).toContain("timed out");
    expect(document.body.querySelector("[data-motion-capture-host] iframe")).toBeNull();

    surface.remove();
    pool.dispose();
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 7. Ops, Answers, Partial Keep & 3-Way Merge
// ──────────────────────────────────────────────────────────────────────────────

describe("motion ops, answers, partial keep, and 3-way merge", () => {
  it("applies motion and remove_motion ops, guards in-use motions, and updates tokens on rename", () => {
    const start = baseDoc();
    const ops: Op[] = [
      {
        op: "motion",
        id: "nucleus",
        name: "Nucleus",
        code: SAMPLE_MOTION_CODE,
        fps: 30,
        stillAt: 0.5,
        tokens: ["color.accent"],
        params: {
          shape: { kind: "choice", options: ["galaxy", "blackHole"], default: "galaxy" },
        },
      },
      {
        op: "layer",
        screen: "home",
        node: {
          id: "mark",
          type: "canvas",
          motion: "nucleus",
          w: 112,
          h: 64,
          params: { shape: "galaxy" },
        },
      },
    ];
    const added = applyOps(start, ops);
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    // Outline, readMotion, and kit("motions")
    const out = outline(added.file, 2);
    expect((out as { motions?: Record<string, string> }).motions).toEqual({
      nucleus: "Nucleus: shape galaxy|blackHole",
    });
    const readRes = readMotion(added.file, 2, "nucleus");
    expect(readRes?.motion.code).toBe(SAMPLE_MOTION_CODE);
    expect(readRes?.motion.tokens).toEqual(["color.accent"]);
    const kitMotions = kitAnswer("motions") as { notes: string[]; ops: Record<string, string> };
    expect(kitMotions.ops.motion).toBeDefined();
    expect(kitMotions.ops.remove_motion).toBeDefined();

    // Refuses remove_motion while referenced
    const refused = applyOps(added.file, [{ op: "remove_motion", id: "nucleus" }]);
    expect(refused.ok).toBe(false);

    // Renaming a bound token updates motion.tokens
    const renamed = applyOps(added.file, [
      { op: "rename_token", from: "color.accent", to: "color.brand" },
    ]);
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.file.motions?.nucleus?.tokens).toEqual(["color.brand"]);
    }

    // Removing the canvas layer then removing the motion succeeds
    const removed = applyOps(added.file, [
      { op: "remove", screen: "home", layers: ["mark"] },
      { op: "remove_motion", id: "nucleus" },
    ]);
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.file.motions).toBeUndefined();
  });

  it("merges motions in 3-way mergeDocs and tracks motion:<id> in partial Keep", () => {
    const base = baseDoc({
      motions: {
        shared: { name: "Shared", code: SAMPLE_MOTION_CODE, fps: 30 },
      },
    });
    const ours = baseDoc({
      motions: {
        shared: { name: "Shared", code: SAMPLE_MOTION_CODE, fps: 60 },
        mine: { name: "Mine", code: SAMPLE_MOTION_CODE },
      },
    });
    const theirs = baseDoc({
      motions: {
        shared: { name: "Shared", code: SAMPLE_MOTION_CODE, fps: 30 },
        theirsOnly: { name: "Theirs", code: SAMPLE_MOTION_CODE },
      },
    });

    // Clean merge (only ours modified `shared` and added `mine`; theirs added `theirsOnly`)
    const clean = mergeDocs(base, ours, theirs);
    expect(clean.clashes).toEqual([]);
    expect(clean.doc.motions?.shared?.fps).toBe(60);
    expect(clean.doc.motions?.mine?.name).toBe("Mine");
    expect(clean.doc.motions?.theirsOnly?.name).toBe("Theirs");

    // Conflicting edits on `shared` report `motion:shared` clash
    const conflictingTheirs = baseDoc({
      motions: {
        shared: { name: "Shared", code: SAMPLE_MOTION_CODE, fps: 24 },
      },
    });
    const clashed = mergeDocs(base, ours, conflictingTheirs);
    expect(clashed.clashParts).toContain("motion:shared");
    expect(clashTitle("motion:shared", conflictingTheirs, ours)).toBe("Shared");

    // Partial Keep tracks motion:<id> and screen -> motion dependency
    const proposed = applyOps(base, [
      {
        op: "motion",
        id: "aura",
        name: "Aura",
        code: SAMPLE_MOTION_CODE,
        tokens: ["color.accent"],
      },
      {
        op: "layer",
        screen: "home",
        node: { id: "bg", type: "canvas", motion: "aura", w: 200, h: 200 },
      },
    ]);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;

    const parts = proposalParts(base, proposed.file);
    const motionPart = parts.find((p) => p.id === "motion:aura");
    const screenPart = parts.find((p) => p.id === "screen:home");
    expect(motionPart).toBeDefined();
    expect(screenPart?.needs).toContain("motion:aura");

    // Selective takeParts for motion:aura alone brings only the motion
    const onlyMotion = takeParts(base, proposed.file, new Set(["motion:aura"]));
    expect(onlyMotion.motions?.aura?.name).toBe("Aura");
    expect(onlyMotion.pages[0]?.screens[0]?.root.children).toEqual([]);

    // Fine-grained partial Keep: retargeting a canvas layer's `.motion` pulls the target motion along
    const withCanvas = applyOps(base, [
      {
        op: "layer",
        screen: "home",
        node: { id: "bg", type: "canvas", motion: "shared", w: 200, h: 200 },
      },
    ]);
    expect(withCanvas.ok).toBe(true);
    if (!withCanvas.ok) return;
    const retargeted = applyOps(withCanvas.file, [
      { op: "motion", id: "fresh", name: "Fresh", code: SAMPLE_MOTION_CODE },
      { op: "set", screen: "home", layers: ["bg"], fields: { motion: "fresh" } },
    ]);
    expect(retargeted.ok).toBe(true);
    if (!retargeted.ok) return;
    const retargetPlan = planKeep(withCanvas.file, retargeted.file, ["layer:home/bg.motion"]);
    expect(retargetPlan.keep.has("motion:fresh")).toBe(true);

    // Deleting a motion requires the screen change that dropped/retargeted its dependent canvas
    const deleted = applyOps(withCanvas.file, [
      { op: "remove", screen: "home", layers: ["bg"] },
      { op: "remove_motion", id: "shared" },
    ]);
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    const deleteParts = proposalParts(withCanvas.file, deleted.file);
    const removedMotionPart = deleteParts.find((p) => p.id === "motion:shared");
    expect(removedMotionPart?.change).toBe("removed");
    expect(removedMotionPart?.needs).toContain("screen:home");
  });
});
