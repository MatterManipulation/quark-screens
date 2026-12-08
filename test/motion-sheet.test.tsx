// @vitest-environment jsdom
// Screens 0.4.1 Components Sheet motions: the Motions section with local and linked motions
// live and their params, number prop sliders on component cards, live canvas layers inside
// variant cards, the sidebar's Components · N for motion-only files, and the Tokens panel's
// per-mode lookup through ownValue.
import { testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import { blankFile } from "../src/model/starters.js";
import { ownValue } from "../src/model/tokens.js";
import type { Component, DesignFile, Motion, Token } from "../src/model/types.js";
import { ComponentsSheet } from "../ui/editor/components/ComponentsSheet.js";
import {
  copyMotionOp,
  hasComponentsSheet,
  isPureDesignSystem,
  motionGroups,
  secondaryInteractiveProps,
  totalComponentCount,
} from "../ui/editor/components/model.js";
import { ScreenList } from "../ui/editor/ScreenList.js";
import { ownIn } from "../ui/editor/tokens/model.js";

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
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  // No reduced motion: live cards start their worker.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function draw(element: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = testWindowPort().window(<Suspense>{element}</Suspense>);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return container;
}

const CODE = `export default function mount(canvas) {
  const ctx = canvas.getContext("2d");
  return { frame(state) { if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height); } };
}`;

const orb: Motion = {
  name: "Orb",
  code: CODE,
  tokens: ["color.accent"],
  params: {
    voice: { kind: "number", min: 0, max: 1, step: 0.1, default: 0.2 },
    calm: { kind: "toggle", default: false },
  },
};

const nucleus: Motion = {
  name: "Nucleus",
  code: CODE,
  params: {
    shape: {
      kind: "choice",
      options: ["galaxy", "blackHole", "pulsar", "star"],
      default: "galaxy",
    },
  },
};

const orbCard: Component = {
  name: "Orb Card",
  root: {
    id: "root",
    type: "frame",
    pad: 8,
    children: [{ id: "orb", type: "canvas", motion: "orb", w: 120, h: 80 }],
  },
  props: {
    look: {
      kind: "variant",
      options: ["soft", "loud"],
      default: "soft",
    },
    voice: { kind: "number", layer: "orb", min: 0, max: 1, step: 0.1, default: 0.2 },
  },
};

function motionDoc(): DesignFile {
  const base = blankFile("neutral");
  return {
    ...base,
    tokens: { ...base.tokens, modes: ["light", "dark"] },
    motions: { orb },
    components: { "orb-card": orbCard },
    libraries: {
      matter: {
        file: "lib-matter",
        title: "Matter Design System",
        rev: 3,
        motions: { nucleus },
      },
    },
  };
}

const files = [
  {
    id: "lib-matter",
    title: "Matter Design System",
    updated: 1,
    screens: 0,
    pages: 1,
    components: 0,
    tokens: 0,
    rev: 3,
  },
];

function sheet(doc: DesignFile, onApply?: (ops: readonly Op[], label: string) => undefined) {
  return (
    <ComponentsSheet
      doc={doc}
      files={files}
      assetUrl={() => undefined}
      selectedComponent={undefined}
      onSelectComponent={() => undefined}
      onLinkLibrary={() => undefined}
      onReviewUpdate={() => undefined}
      onUnlinkLibrary={() => undefined}
      onOpenLibrary={() => undefined}
      onDetachComponent={() => undefined}
      {...(onApply && { onApply })}
    />
  );
}

const byText = (root: ParentNode, text: string) =>
  [
    ...root.querySelectorAll<HTMLElement>(
      "button, label, [role=radio], [role=tab], [role=menuitem]",
    ),
  ].find((b) => b.textContent?.trim() === text);

describe("Components Sheet: Motions section", () => {
  test("section tabs include Motions, and show clean live motion plates with fps captions and library menu", async () => {
    const doc = motionDoc();
    const applied: { ops: readonly Op[]; label: string }[] = [];
    const container = await draw(
      sheet(doc, (ops, label) => {
        applied.push({ ops, label });
        return undefined;
      }),
    );
    expect(byText(container, "Motions")).toBeDefined();
    await act(async () => byText(container, "Motions")?.click());
    // Only the Motions section: no component cards.
    expect(container.querySelector("[data-component]")).toBeNull();
    const local = container.querySelector<HTMLElement>('[data-motion-card="orb"]');
    const linked = container.querySelector<HTMLElement>('[data-motion-card="matter.nucleus"]');
    expect(local?.getAttribute("data-source")).toBe("local");
    expect(linked?.getAttribute("data-source")).toBe("library");
    // Single active appearance by default (follows Matter theme), playing live with quiet fps caption
    expect(local?.querySelectorAll(".screens-specimen-stage").length).toBe(1);
    expect(local?.querySelectorAll("canvas[data-motion-live]").length).toBe(1);
    expect(local?.textContent).toContain("Orb");
    expect(local?.textContent).toContain("60 fps");
    // No messy param chip rows cluttering gallery motion plates
    expect(local?.querySelector(".screens-comp-chips")).toBeNull();

    // Linked motion actions live quietly in its `⋯` menu: Open in its library, Copy to this file.
    const menuBtn = linked?.querySelector<HTMLButtonElement>(
      'button[aria-label="Actions for Nucleus"]',
    );
    expect(menuBtn).not.toBeNull();
    await act(async () => menuBtn?.click());
    expect(byText(document, "Open in Matter Design System")).toBeDefined();
    await act(async () => byText(document, "Copy to this file")?.click());
    expect(applied).toHaveLength(1);
    const op = applied[0]?.ops[0];
    expect(op).toMatchObject({ op: "motion", id: "nucleus", name: "Nucleus", code: CODE });
    const copied = applyOps(doc, applied[0]?.ops ?? []);
    expect(copied.ok && copied.file.motions?.nucleus?.name).toBe("Nucleus");
  });

  test("motion groups search and copy under a free ID", () => {
    const doc = motionDoc();
    expect(motionGroups(doc).map((g) => g.key)).toEqual(["local", "lib:matter"]);
    expect(motionGroups(doc, "nucleus").flatMap((g) => g.items.map((i) => i.id))).toEqual([
      "matter.nucleus",
    ]);
    const taken = { ...doc, motions: { ...doc.motions, nucleus: orb } };
    const item = motionGroups(taken)[1]?.items[0];
    expect(item && copyMotionOp(taken, item)).toMatchObject({ op: "motion", id: "nucleus-2" });
  });
});

describe("Component cards: motion-backed hero plates and live canvas layers", () => {
  test("a motion-backed component renders live hero variants and exposes secondary number props for Studio", async () => {
    const { libraries: _none, ...doc } = motionDoc();
    expect(secondaryInteractiveProps(orbCard)).toEqual([
      { kind: "number", name: "voice", min: 0, max: 1, step: 0.1, default: 0.2 },
    ]);
    const container = await draw(sheet(doc));
    const card = container.querySelector<HTMLElement>('[data-component="orb-card"]');
    // Two small variants stand side by side in one strip, never stacked.
    expect(card?.getAttribute("data-layout")).toBe("strip");
    // Two variants (soft, loud) in single active appearance: two live canvas hosts.
    const hosts = () => [...(card?.querySelectorAll<HTMLElement>("[data-motion-id]") ?? [])];
    expect(hosts()).toHaveLength(2);
    expect(card?.querySelectorAll("canvas[data-motion-live]").length).toBe(2);
    for (const host of hosts())
      expect(JSON.parse(host.getAttribute("data-motion-params") ?? "{}")).toEqual({
        voice: 0.2,
        calm: false,
      });
  });
});

describe("Sidebar Components row counts motions", () => {
  test("a file with one motion and no components shows Components · 1", async () => {
    const base = blankFile("neutral");
    const doc: DesignFile = { ...base, motions: { orb } };
    expect(hasComponentsSheet(doc)).toBe(true);
    expect(totalComponentCount(doc)).toBe(1);
    expect(isPureDesignSystem({ ...doc, pages: [{ id: "p", name: "P", screens: [] }] })).toBe(true);
    const container = await draw(
      <ScreenList
        doc={doc}
        screen={undefined}
        tree={undefined}
        selected={new Set()}
        state={undefined}
        onScreen={() => undefined}
        onLayer={() => undefined}
        onAddScreen={() => undefined}
        onApply={() => undefined}
        onGoTo={() => undefined}
        showingComponents={false}
        onComponents={vi.fn()}
      />,
    );
    expect(container.querySelector(".screens-components-row")?.textContent).toContain(
      "Components · 1",
    );
    // Components and motions, local and linked, all count.
    expect(totalComponentCount(motionDoc())).toBe(3);
  });
});

describe("Tokens panel reads a mode's own value through ownValue", () => {
  test("a token whose modes the file doesn't have falls back to its own first mode", () => {
    const tokens = { modes: ["light", "dark"], set: {} };
    const token: Token = { type: "color", modes: { day: "#ffffff", night: "#000000" } };
    expect(ownIn(tokens, token, "dark")).toBe("#ffffff");
    expect(ownIn(tokens, token, "dark")).toBe(ownValue(tokens, token, "dark"));
    const own: Token = { type: "color", modes: { light: "#eeeeee", dark: "#111111" } };
    expect(ownIn(tokens, own, "dark")).toBe("#111111");
  });
});
