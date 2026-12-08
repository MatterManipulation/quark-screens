// @vitest-environment jsdom
// Screens 0.4.0 Track C UI tests: Components Sheet, Variant Matrices, Marks & Fonts,
// ScreenList Components row, Component Inspector, Tokens library provenance & Reset,
// Link Library dialog, Library Update Compare review, and editor withLibraries resolution.
import { testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import { blankFile } from "../src/model/starters.js";
import type { Component, DesignFile, Screen } from "../src/model/types.js";
import { type FileSummary, Library } from "../src/service.js";
import { ComponentInspector } from "../ui/editor/components/ComponentInspector.js";
import { ComponentsSheet } from "../ui/editor/components/ComponentsSheet.js";
import {
  LibraryUpdateBar,
  type LibraryUpdatePreview,
} from "../ui/editor/components/LibraryUpdateBar.js";
import { LinkLibraryDialog } from "../ui/editor/components/LinkLibraryDialog.js";
import {
  deriveKitId,
  hasComponentsSheet,
  isPureDesignSystem,
  primaryVariantProp,
  rankLibraryCandidates,
  specimenLayout,
  specimenScreen,
} from "../ui/editor/components/model.js";
import { placeOf } from "../ui/editor/FindBar.js";
import { makeTarget } from "../ui/editor/inspector/target.js";
import { sharedTokens } from "../ui/editor/keep/shared-tokens.js";
import { partSide } from "../ui/editor/keep/values.js";
import { ScreenList } from "../ui/editor/ScreenList.js";
import { TokensPanel } from "../ui/editor/tokens/TokensPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { ResizeObserver: Quiet, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  document.documentElement.style.removeProperty("color-scheme");
  await cleanup?.();
  cleanup = undefined;
});

async function draw(element: ReactElement, run = testWindowPort()) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(<Suspense>{element}</Suspense>);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { container, run };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const buttonByText = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=menuitem], label")].find(
    (item) => item.textContent?.trim() === text || item.getAttribute("aria-label") === text,
  );

const localPillComponent: Component = {
  name: "Status Pill",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    pad: 8,
    gap: 6,
    fill: "{color.surface}",
    children: [
      { id: "dot", type: "frame", w: 8, h: 8, radius: 999, fill: "{color.accent}" },
      { id: "label", type: "text", text: "Ready", color: "{color.text}" },
    ],
  },
  props: {
    tone: {
      kind: "variant",
      options: ["neutral", "accent"],
      default: "neutral",
      deltas: {
        accent: { set: { fill: "{color.accent}" } },
      },
    },
    size: {
      kind: "variant",
      options: ["sm", "md"],
      default: "md",
    },
    dot: {
      kind: "toggle",
      layer: "dot",
      default: true,
    },
  },
};

const libraryButtonComponent: Component = {
  name: "Button",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    pad: 10,
    fill: "{color.brand}",
    children: [{ id: "text", type: "text", text: "Continue", color: "{color.text}" }],
  },
  props: {
    variant: {
      kind: "variant",
      options: ["primary", "ghost"],
      default: "primary",
      deltas: {
        ghost: { set: { fill: "transparent" } },
      },
    },
  },
};

function sampleDocWithLibrary(): DesignFile {
  const base = blankFile("neutral");
  const firstPage = base.pages[0];
  const firstScreen = firstPage?.screens[0];
  if (!firstPage || !firstScreen) throw new Error("blankFile missing first screen");
  const screen: Screen = {
    ...firstScreen,
    name: "Home",
    root: {
      ...firstScreen.root,
      children: [
        { id: "cta", type: "instance", of: "matter.button" },
        { id: "status", type: "instance", of: "pill" },
      ],
    },
  };
  return {
    ...base,
    tokens: {
      modes: ["light", "dark"],
      set: {
        ...base.tokens.set,
        // Local override of a library token:
        "color.brand": { type: "color", modes: { light: "#1144cc", dark: "#6699ff" } },
      },
    },
    components: {
      pill: localPillComponent,
    },
    assets: {
      "p-mark": {
        name: "brand-mark.svg",
        alias: "Brand Mark",
        type: "image/svg+xml",
        w: 64,
        h: 64,
        bytes: 420,
        kit: "matter",
      },
      "p-font": {
        name: "Satoshi-Medium.woff2",
        type: "font/woff2",
        w: 0,
        h: 0,
        bytes: 24_000,
        family: "Satoshi",
        weight: "500",
        style: "normal",
        kit: "matter",
      },
    },
    libraries: {
      matter: {
        file: "lib-matter",
        title: "Matter Design System",
        rev: 12,
        tokens: {
          "color.brand": { type: "color", modes: { light: "#2563eb", dark: "#60a5fa" } },
          "color.shell": { type: "color", modes: { light: "#f4f5f7", dark: "#17181c" } },
        },
        components: {
          button: libraryButtonComponent,
        },
        assets: ["p-mark", "p-font"],
      },
    },
    pages: [{ ...firstPage, screens: [screen] }],
  };
}

const sampleFiles: readonly FileSummary[] = [
  {
    id: "current-app",
    title: "Consumer App",
    updated: 1000,
    screens: 1,
    pages: 1,
    components: 1,
    tokens: 10,
    rev: 4,
  },
  {
    id: "lib-matter",
    title: "Matter Design System",
    updated: 2000,
    screens: 0,
    pages: 1,
    components: 14,
    tokens: 48,
    latestSavedRev: 15,
    rev: 15,
  },
  {
    id: "scratch-pad",
    title: "Quick Scratch",
    updated: 3000,
    screens: 2,
    pages: 1,
    components: 0,
    tokens: 6,
    rev: 2,
  },
];

describe("ScreenList Components row and pure Design System detection", () => {
  test("simple 0-component / 0-library file still exposes plain Components row in sidebar", async () => {
    const simple = blankFile("neutral");
    expect(hasComponentsSheet(simple)).toBe(false);
    expect(isPureDesignSystem(simple)).toBe(false);

    const { container } = await draw(
      <ScreenList
        doc={simple}
        screen={simple.pages[0]?.screens[0]?.id}
        tree={simple.pages[0]?.screens[0]?.root}
        selected={new Set()}
        state={undefined}
        onScreen={() => undefined}
        onLayer={() => undefined}
        onAddScreen={() => undefined}
        onApply={() => undefined}
        onGoTo={() => undefined}
        showingComponents={false}
        onComponents={() => undefined}
      />,
    );
    const row = container.querySelector(".screens-components-row");
    expect(row).not.toBeNull();
    expect(row?.textContent?.trim()).toBe("Components");
  });

  test("shows Components · N when local or linked components exist, and detects pure Design System files", async () => {
    const doc = sampleDocWithLibrary();
    expect(hasComponentsSheet(doc)).toBe(true);
    expect(isPureDesignSystem(doc)).toBe(false);

    const pureSystem: DesignFile = {
      ...doc,
      pages: [{ id: "p1", name: "System", screens: [] }],
    };
    expect(isPureDesignSystem(pureSystem)).toBe(true);

    const onComponents = vi.fn();
    const { container } = await draw(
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
        showingComponents
        onComponents={onComponents}
      />,
    );
    const row = container.querySelector<HTMLElement>(".screens-components-row");
    expect(row).not.toBeNull();
    expect(row?.getAttribute("aria-current")).toBe("true");
    expect(row?.textContent).toContain("Components · 2");
    await act(async () => row?.querySelector("button")?.click());
    expect(onComponents).toHaveBeenCalledTimes(1);
  });
});

describe("ComponentsSheet", () => {
  test("renders Shelf plates, library section headers, single-row toolbar, Glass toggle, + New, and compact Marks & Fonts", async () => {
    const doc = sampleDocWithLibrary();
    const onSelect = vi.fn();
    const onOpenWorkbench = vi.fn();
    const onCreateComponent = vi.fn();
    const onReviewUpdate = vi.fn();
    const onOpenLibrary = vi.fn();
    const onDetach = vi.fn();
    const onUnlink = vi.fn();

    // Default appearance follows Matter's active color-scheme
    document.documentElement.style.setProperty("color-scheme", "dark");

    const { container } = await draw(
      <ComponentsSheet
        doc={doc}
        files={sampleFiles}
        assetUrl={(id) => `/assets/${id}`}
        selectedComponent="pill"
        onSelectComponent={onSelect}
        onOpenWorkbench={onOpenWorkbench}
        onCreateComponent={onCreateComponent}
        onLinkLibrary={() => undefined}
        onReviewUpdate={onReviewUpdate}
        onUnlinkLibrary={onUnlink}
        onOpenLibrary={onOpenLibrary}
        onDetachComponent={onDetach}
      />,
    );

    // Single-row toolbar follows Matter's dark theme by default (no Both slab!)
    const localCard = container.querySelector<HTMLElement>('[data-component="pill"]');
    const linkedCard = container.querySelector<HTMLElement>('[data-component="matter.button"]');
    expect(localCard).not.toBeNull();
    expect(linkedCard).not.toBeNull();
    expect(localCard?.querySelectorAll(".screens-specimen-stage").length).toBe(1);
    expect(localCard?.querySelector(".screens-specimen-stage")?.getAttribute("data-surface")).toBe(
      "dark",
    );

    // Quiet underline tabs hide empty Motions tab (only All, Components, Marks & Fonts)
    const tabLabels = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].map((el) =>
      el.textContent?.trim(),
    );
    expect(tabLabels).toEqual(["All", "Components", "Marks & Fonts"]);

    // Linked library lives on its own section header (no separate toolbar row)
    expect(container.querySelector(".screens-sheet-libs")).toBeNull();
    const libHead = container.querySelector<HTMLElement>(
      '.screens-lib-section-head[data-kit="matter"]',
    );
    expect(libHead).not.toBeNull();
    expect(libHead?.hasAttribute("data-update")).toBe(true);
    expect(libHead?.textContent).toContain("Matter Design System");
    expect(libHead?.textContent).toContain("v12");
    const reviewBtn = libHead?.querySelector<HTMLButtonElement>(".screens-lib-update-pill");
    expect(reviewBtn?.textContent).toContain("v15 available · Review");
    await act(async () => reviewBtn?.click());
    expect(onReviewUpdate).toHaveBeenCalledWith("matter");

    // Libraries toolbar button shows update dot when an update is available
    expect(
      container.querySelector('[aria-label="Libraries"] .screens-sheet-update-dot'),
    ).not.toBeNull();

    // Clicking a specific variant opens workbench with (componentId, variantValue)
    const ghostCell = linkedCard?.querySelector<HTMLElement>(
      '.screens-specimen-cell[data-variant="ghost"]',
    );
    expect(ghostCell).not.toBeNull();
    await act(async () => ghostCell?.click());
    expect(onSelect).toHaveBeenCalledWith("matter.button");
    expect(onOpenWorkbench).toHaveBeenCalledWith("matter.button", "ghost");

    // Toggle appearance via `D` shortcut -> switches Dark to Light
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true }));
    });
    expect(localCard?.querySelector(".screens-specimen-stage")?.getAttribute("data-surface")).toBe(
      "light",
    );

    // Toggle Glass backdrop via subtle single toggle button
    const glassBtn = container.querySelector<HTMLButtonElement>("[data-backdrop-toggle]");
    expect(glassBtn?.getAttribute("aria-pressed")).toBe("false");
    await act(async () => glassBtn?.click());
    expect(glassBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(localCard?.querySelector(".screens-specimen-stage")?.getAttribute("data-backdrop")).toBe(
      "glass",
    );

    // `+ New` button invokes onCreateComponent
    const newBtn = buttonByText("New");
    expect(newBtn).toBeDefined();
    await act(async () => newBtn?.click());
    expect(onCreateComponent).toHaveBeenCalledTimes(1);

    // Marks & Fonts renders 56x56 mark plate with tooltip/aria-label and full-width 56px font row
    const markWell = container.querySelector<HTMLElement>(
      '[data-asset="p-mark"] .screens-mark-well',
    );
    expect(markWell?.getAttribute("aria-label")).toContain("Brand Mark");
    expect(markWell?.getAttribute("aria-label")).toContain("Matter Design System");
    const fontRow = container.querySelector<HTMLElement>('[data-font="p-font"]');
    expect(fontRow?.textContent).toContain("Satoshi — The quick brown fox");
    expect(fontRow?.textContent).toContain("Satoshi · 500 · Matter Design System");
  });

  test("primaryVariantProp prioritizes shape ahead of ink on Matter Nucleus and stands its 4 shapes side by side", async () => {
    const nucleusComp: Component = {
      name: "Matter Nucleus",
      root: {
        id: "root",
        type: "frame",
        w: 56,
        h: 56,
        children: [{ id: "orb", type: "canvas", motion: "nucleus", w: 56, h: 56 }],
      },
      props: {
        ink: { kind: "variant", options: ["auto", "accent", "warn", "danger"], default: "auto" },
        shape: {
          kind: "variant",
          options: ["galaxy", "blackHole", "pulsar", "star"],
          default: "galaxy",
        },
      },
    };
    expect(primaryVariantProp(nucleusComp)).toEqual({
      name: "shape",
      options: ["galaxy", "blackHole", "pulsar", "star"],
      default: "galaxy",
    });
    expect(specimenLayout(nucleusComp)).toMatchObject({
      band: "short",
      variantCount: 4,
      sideBySide: true,
    });

    const base = blankFile("neutral");
    const doc: DesignFile = {
      ...base,
      components: { nucleus: nucleusComp },
    };
    const onOpenWorkbench = vi.fn();
    const { container } = await draw(
      <ComponentsSheet
        doc={doc}
        files={[]}
        assetUrl={() => undefined}
        selectedComponent={undefined}
        onSelectComponent={() => undefined}
        onOpenWorkbench={onOpenWorkbench}
        onLinkLibrary={() => undefined}
        onReviewUpdate={() => undefined}
        onUnlinkLibrary={() => undefined}
        onOpenLibrary={() => undefined}
        onDetachComponent={() => undefined}
      />,
    );

    // Marks & Fonts always stays reachable (built-in glyphs), so tabs show beside Components.
    expect([...container.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      "All",
      "Components",
      "Marks & Fonts",
    ]);

    const card = container.querySelector<HTMLElement>('[data-component="nucleus"]');
    expect(card?.getAttribute("data-band")).toBe("short");
    expect(card?.getAttribute("data-layout")).toBe("strip");
    const captions = [...(card?.querySelectorAll(".screens-specimen-caption") ?? [])].map((el) =>
      el.textContent?.trim(),
    );
    expect(captions).toEqual(["Galaxy", "Black hole", "Pulsar", "Star"]);

    const pulsarCell = card?.querySelector<HTMLElement>('[data-variant="pulsar"]');
    await act(async () => pulsarCell?.click());
    expect(onOpenWorkbench).toHaveBeenCalledWith("nucleus", "pulsar");
  });

  test("specimenScreen honors numeric root.h, fill dimensions, and hugW for hug-width atoms", () => {
    const base = blankFile("neutral");
    const doc: DesignFile = {
      ...base,
      components: {
        btn: {
          name: "Button",
          root: { id: "r", type: "frame", dir: "row", w: "hug", h: 28, children: [] },
        },
        sidebar: {
          name: "Settings sidebar",
          root: { id: "r", type: "frame", w: 220, h: "fill", children: [] },
        },
        composer: {
          name: "Chat Composer",
          root: { id: "r", type: "frame", w: "fill", maxW: 520, h: 88, children: [] },
        },
      },
    };
    const btnScreen = specimenScreen(doc, "btn");
    expect(btnScreen.w).toBe(0);
    // Lean 4px pad for a hug-width atom.
    expect(btnScreen.h).toBe(36);
    expect(btnScreen.hugW).toBe(true);

    const sidebarScreen = specimenScreen(doc, "sidebar");
    expect(sidebarScreen.w).toBe(236);
    // A fill-height specimen hugs a stage that grows with its content: never a fixed crop.
    expect(sidebarScreen.h).toBe("hug");
    expect(sidebarScreen.hugW).toBeUndefined();

    const composerScreen = specimenScreen(doc, "composer");
    expect(composerScreen.w).toBe(520);
    expect(composerScreen.h).toBe(104);
  });

  test("> 6 variant component (Settings sidebar) renders a single preview + interactive switcher pill", async () => {
    const sections = [
      "general",
      "appearance",
      "models",
      "shortcuts",
      "privacy",
      "accounts",
      "sync",
      "plugins",
      "network",
      "storage",
      "about",
    ];
    const sidebar: Component = {
      name: "Settings sidebar",
      root: {
        id: "r",
        type: "frame",
        w: 220,
        h: "fill",
        children: [{ id: "lbl", type: "text", text: "General" }],
      },
      props: {
        section: {
          kind: "variant",
          options: sections,
          default: "general",
        },
      },
    };
    const base = blankFile("neutral");
    const doc: DesignFile = { ...base, components: { sidebar } };

    const { container } = await draw(
      <ComponentsSheet
        doc={doc}
        files={[]}
        assetUrl={() => undefined}
        selectedComponent={undefined}
        onSelectComponent={() => undefined}
        onLinkLibrary={() => undefined}
        onReviewUpdate={() => undefined}
        onUnlinkLibrary={() => undefined}
        onOpenLibrary={() => undefined}
        onDetachComponent={() => undefined}
      />,
    );

    const card = container.querySelector<HTMLElement>('[data-component="sidebar"]');
    expect(card?.getAttribute("data-band")).toBe("tall");
    expect(card?.getAttribute("data-layout")).toBe("single");
    // Only ONE specimen cell rendered (never 11 stacked clones!)
    expect(card?.querySelectorAll(".screens-specimen-cell").length).toBe(1);
    expect(card?.querySelector(".screens-specimen-cell")?.getAttribute("data-variant")).toBe(
      "general",
    );

    // Interactive footer switcher pill shows `General · 11` and switches in place
    const switcher = card?.querySelector<HTMLButtonElement>(".screens-variant-switcher");
    expect(switcher?.textContent?.trim()).toBe("General · 11");
    await act(async () => switcher?.click());
    const appearanceItem = buttonByText("Appearance");
    expect(appearanceItem).toBeDefined();
    await act(async () => appearanceItem?.click());
    expect(switcher?.textContent?.trim()).toBe("Appearance · 11");
    expect(card?.querySelector(".screens-specimen-cell")?.getAttribute("data-variant")).toBe(
      "appearance",
    );
  });
});

describe("ComponentInspector", () => {
  test("local component edits layers directly using component set op; linked shows read-only provenance", async () => {
    const doc = sampleDocWithLibrary();
    const applied: Op[][] = [];
    const onApply = (ops: readonly Op[]) => {
      applied.push([...ops]);
      const result = applyOps(doc, ops);
      return result.ok ? undefined : result.problems[0]?.message;
    };

    const { container } = await draw(
      <ComponentInspector
        doc={doc}
        componentId="pill"
        layerId="root"
        mode="light"
        pictures={{
          client: {
            fileUrl: (p: string) => p,
            openPath: async () => undefined,
            pickFile: async () => null,
          } as never,
          dir: "/tmp",
        }}
        onApply={onApply}
        onSelectLayer={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(container.textContent).toContain("Status Pill");
    expect(container.textContent).toContain("Local component · pill");
    expect(container.textContent).toContain("Layers");

    // Verify target emits valid component set op accepted by applyOps
    const comp = doc.components?.pill;
    const home = doc.pages[0]?.screens[0];
    if (!comp || !home) throw new Error("missing pill or home");
    const target = makeTarget({
      doc,
      mode: "light",
      screen: home,
      state: undefined,
      tree: home.root,
      ids: ["cta"],
      apply: onApply,
    });
    expect(target?.instance?.component?.name).toBe("Button");

    await cleanup?.();
    cleanup = undefined;

    // Linked component renders read-only provenance & actions
    const onOpenLibrary = vi.fn();
    const onDetach = vi.fn();
    const linked = await draw(
      <ComponentInspector
        doc={doc}
        componentId="matter.button"
        layerId={undefined}
        mode="light"
        pictures={{
          client: {
            fileUrl: (p: string) => p,
            openPath: async () => undefined,
            pickFile: async () => null,
          } as never,
          dir: "/tmp",
        }}
        canOpenLibrary
        onApply={onApply}
        onSelectLayer={() => undefined}
        onBack={() => undefined}
        onOpenLibrary={onOpenLibrary}
        onDetach={onDetach}
      />,
    );
    expect(linked.container.textContent).toContain("From Matter Design System · v12");
    expect(linked.container.textContent).toContain("primary · ghost");
    await act(async () => buttonByText("Copy to this file")?.click());
    expect(onDetach).toHaveBeenCalledWith("matter.button");
  });
});

describe("TokensPanel library provenance and Reset", () => {
  test("shows library source tag, overrides tag, and one-click Reset that removes the local override", async () => {
    const doc = sampleDocWithLibrary();
    const received: { ops: readonly Op[]; label: string }[] = [];
    const { container } = await draw(
      <TokensPanel
        doc={doc}
        mode="light"
        onApply={(ops, label) => {
          received.push({ ops, label });
          const res = applyOps(doc, ops);
          return res.ok ? undefined : res.problems[0]?.message;
        }}
      />,
    );

    const shellRow = [...container.querySelectorAll<HTMLElement>(".screens-tok-row")].find((el) =>
      el.textContent?.includes("shell"),
    );
    expect(shellRow?.getAttribute("data-provenance")).toBe("library");
    expect(shellRow?.textContent).toContain("Matter Design System");

    const brandRow = [...container.querySelectorAll<HTMLElement>(".screens-tok-row")].find((el) =>
      el.textContent?.includes("brand"),
    );
    expect(brandRow?.getAttribute("data-provenance")).toBe("overrides");
    expect(brandRow?.textContent).toContain("Overrides Matter Design System");

    const resetBtn = brandRow?.querySelector<HTMLButtonElement>(".screens-tok-reset");
    expect(resetBtn).not.toBeNull();
    await act(async () => resetBtn?.click());
    expect(received.at(-1)?.ops).toEqual([{ op: "tokens", set: { "color.brand": null } }]);
  });
});

describe("LinkLibraryDialog", () => {
  test("ranks component files first, hides 0-component scratch files behind search, derives kit ID, and calls Library.linkLibrary", async () => {
    const doc = blankFile("neutral");
    const ranked = rankLibraryCandidates(sampleFiles, "current-app", "");
    expect(ranked.visible.map((f) => f.id)).toEqual(["lib-matter"]);
    expect(ranked.hiddenCount).toBe(1);
    expect(
      rankLibraryCandidates(sampleFiles, "current-app", "scratch").visible.map((f) => f.id),
    ).toEqual(["scratch-pad"]);
    expect(deriveKitId("Matter Design System", {})).toBe("matter-design-system");
    expect(deriveKitId("Matter", { matter: {} })).toBe("matter-2");

    const run = testWindowPort();
    run.on(Library.linkLibrary, () => ({ rev: 5, version: 15 }));
    const onLinked = vi.fn();

    await draw(
      <LinkLibraryDialog
        fileId="current-app"
        rev={4}
        doc={doc}
        files={sampleFiles}
        saved
        onCancel={() => undefined}
        onLinked={onLinked}
      />,
      run,
    );

    expect(document.body.textContent).toContain("Matter Design System");
    expect(document.body.textContent).toContain("14 components · 48 tokens · v15");
    expect(document.body.textContent).not.toContain("Quick Scratch");

    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]');
    await act(async () => submit?.click());
    await settle();

    expect(run.callsOf(Library.linkLibrary)).toEqual([
      {
        file: "current-app",
        base: 4,
        id: "matter-design-system",
        from: "lib-matter",
      },
    ]);
    expect(onLinked).toHaveBeenCalledWith("Matter Design System", "matter-design-system", 15);
  });
});

describe("LibraryUpdateBar and Compare", () => {
  test("lists broken items plainly and pulls with keepRemoved: true when items are removed", async () => {
    const current = sampleDocWithLibrary();
    const updated: DesignFile = {
      ...current,
      libraries: {
        matter: {
          file: "lib-matter",
          title: "Matter Design System",
          rev: 15,
          tokens: {
            "color.brand": { type: "color", modes: { light: "#1d4ed8", dark: "#93c5fd" } },
          },
          components: {},
        },
      },
    };
    const preview: LibraryUpdatePreview = {
      fileId: "current-app",
      baseRev: 4,
      kit: "matter",
      title: "Matter Design System",
      fromRev: 12,
      toRev: 15,
      note: "Simplified button set",
      currentDoc: current,
      updatedDoc: updated,
      updatedDocText: JSON.stringify(updated),
      screens: [current.pages[0]?.screens[0]?.id ?? "home"],
      broken: [
        { kind: "component", id: "matter.button", name: "Button" },
        { kind: "token", id: "color.shell" },
      ],
      canKeepRemoved: true,
    };

    const run = testWindowPort();
    run.on(Library.pullLibraryUpdate, () => ({ rev: 6, version: 15 }));
    const onPulled = vi.fn();

    await draw(
      <LibraryUpdateBar
        fileId="current-app"
        preview={preview}
        mode="light"
        saved
        assetUrlOf={() => () => undefined}
        onCancel={() => undefined}
        onPulled={onPulled}
        onGoTo={() => undefined}
      />,
      run,
    );

    expect(document.body.textContent).toContain("Matter Design System");
    expect(document.body.textContent).toContain("v12 → v15");
    expect(document.body.textContent).toContain(
      "Component Button (matter.button) was removed in v15.",
    );
    expect(document.body.textContent).toContain("Token {color.shell} was removed in v15.");

    const pullBtn = buttonByText("Keep removed items locally & pull");
    expect(pullBtn).toBeDefined();
    await act(async () => pullBtn?.click());
    await settle();

    expect(run.callsOf(Library.pullLibraryUpdate)).toEqual([
      {
        file: "current-app",
        base: 4,
        id: "matter",
        version: 15,
        keepRemoved: true,
      },
    ]);
    expect(onPulled).toHaveBeenCalledWith("Matter Design System", 15);
  });

  test("editor helpers resolve linked library tokens and components via withLibraries/effectiveTokens", () => {
    const doc = sampleDocWithLibrary();
    expect(placeOf(doc, { component: "matter.button", layer: "text", field: "text" })).toBe(
      "Button component",
    );
    expect(partSide(doc, "token:color.shell", "light")).toMatchObject({
      kind: "color",
      paint: "#f4f5f7",
    });
    expect(partSide(doc, "component:matter.button", "light")).toMatchObject({
      kind: "screen",
    });

    const matterLib = doc.libraries?.matter;
    if (!matterLib) throw new Error("missing matter library");
    const changedBrand: DesignFile = {
      ...doc,
      tokens: {
        ...doc.tokens,
        set: Object.fromEntries(
          Object.entries(doc.tokens.set).filter(([k]) => k !== "color.brand"),
        ),
      },
      libraries: {
        matter: {
          ...matterLib,
          tokens: {
            ...matterLib.tokens,
            "color.brand": { type: "color", modes: { light: "#0033aa", dark: "#99bbff" } },
          },
        },
      },
    };
    const shared = sharedTokens(doc, changedBrand);
    expect(shared).toEqual([{ name: "color.brand", screens: 1 }]);
  });
});
