// @vitest-environment jsdom
// Screens 0.4.1 Shelf polish: variant strips that never stack, height bands sorted then A–Z,
// lean hug-atom padding, one-at-a-time wide specimens with an `Idle · 3` switcher, wrapping
// natural-width rows, tall specimens scaled whole (never cropped), the gallery's view kept
// across Studio, an always-reachable glyph catalog, All-tab headings that add up to the
// sidebar's `Components · N`, collapsible motion `Params`, single tooltips and a still Glass press.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { blankFile } from "../src/model/starters.js";
import type { Component, DesignFile, Motion } from "../src/model/types.js";
import { ComponentsSheet, type SheetViewState } from "../ui/editor/components/ComponentsSheet.js";
import {
  compareSpecimens,
  componentGroups,
  specimenHeightBand,
  specimenLayout,
  specimenPad,
  totalComponentCount,
  variantLabel,
} from "../ui/editor/components/model.js";
import { SpecimenFit } from "../ui/editor/components/SpecimenFit.js";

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
  vi.restoreAllMocks();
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

const frame = () => act(async () => new Promise((resolve) => setTimeout(resolve, 40)));

const button: Component = {
  name: "Button",
  root: {
    id: "r",
    type: "frame",
    dir: "row",
    pad: [6, 12],
    children: [{ id: "t", type: "text", text: "Button", size: 13 }],
  },
  props: {
    kind: { kind: "variant", options: ["primary", "secondary", "ghost"], default: "primary" },
  },
};

const composer: Component = {
  name: "Chat Composer",
  root: { id: "r", type: "frame", w: "fill", maxW: 520, h: 88, children: [] },
  props: {
    state: { kind: "variant", options: ["idle", "typing", "sending"], default: "idle" },
  },
};

const palette: Component = {
  name: "Palette row",
  root: { id: "r", type: "frame", w: 24, h: 24, children: [] },
  props: {
    tone: {
      kind: "variant",
      options: ["red", "orange", "yellow", "green", "teal", "blue", "indigo", "violet"],
      default: "red",
    },
  },
};

const sidebar: Component = {
  name: "Settings sidebar",
  root: {
    id: "r",
    type: "frame",
    w: 220,
    h: "fill",
    children: [{ id: "lbl", type: "text", text: "General" }],
  },
};

const CODE = `export default function mount(canvas) {
  return { frame() {} };
}`;

const orb: Motion = {
  name: "Orb",
  code: CODE,
  params: {
    voice: { kind: "number", min: 0, max: 1, step: 0.1, default: 0.2 },
    calm: { kind: "toggle", default: false },
  },
};

function shelfDoc(extra: Partial<DesignFile> = {}): DesignFile {
  return {
    ...blankFile("neutral"),
    components: { sidebar, composer, palette, button },
    ...extra,
  };
}

function sheet(
  doc: DesignFile,
  more: Partial<Parameters<typeof ComponentsSheet>[0]> = {},
): ReactElement {
  return (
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
      {...more}
    />
  );
}

const tab = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (t) => t.textContent === label,
  );

const css = readFileSync(join(process.cwd(), "ui/editor/components/components-sheet.css"), "utf8");
/** The declarations of the first rule whose selector list is exactly `selector`. */
function ruleBody(selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("Shelf layout model", () => {
  test("hug atoms get a lean pad; shadowed, fixed or fill-height specimens keep room", () => {
    expect(specimenPad(button)).toBe(4);
    expect(specimenPad(palette)).toBe(8);
    expect(specimenPad(sidebar)).toBe(8);
    expect(specimenPad({ ...button, root: { ...button.root, shadow: "sm" } } as Component)).toBe(8);
  });

  test("Button ×3 stands side by side in one strip on one row", () => {
    const layout = specimenLayout(button);
    expect(layout).toMatchObject({ band: "short", variantCount: 3, sideBySide: true });
    expect(layout.cardW).toBeLessThan(360);
  });

  test("a wide or >6-variant component shows one default at 1:1 instead of a stacked wall", () => {
    const wide = specimenLayout(composer);
    expect(wide.sideBySide).toBe(false);
    expect(wide.cellW).toBe(520);
    expect(wide.cardW).toBe(520 + 32);
    const many = specimenLayout(palette);
    expect(many.variantCount).toBe(8);
    expect(many.sideBySide).toBe(false);
  });

  test("height bands sort short → medium → tall, then A–Z", () => {
    expect(specimenHeightBand(button)).toBe("short");
    expect(specimenHeightBand(composer)).toBe("medium");
    expect(specimenHeightBand(sidebar)).toBe("tall");
    expect(compareSpecimens(palette, button)).toBeGreaterThan(0);
    expect(compareSpecimens(sidebar, composer)).toBeGreaterThan(0);
    const order = componentGroups(shelfDoc())[0]?.items.map((item) => item.id);
    expect(order).toEqual(["button", "palette", "composer", "sidebar"]);
  });
});

describe("Shelf plates", () => {
  test("cards carry their band, strip/single layout and natural --card-w in reading order", async () => {
    const container = await draw(sheet(shelfDoc()));
    const cards = [...container.querySelectorAll<HTMLElement>(".screens-comp-card")];
    expect(cards.map((c) => c.getAttribute("data-component"))).toEqual([
      "button",
      "palette",
      "composer",
      "sidebar",
    ]);

    const btn = cards[0];
    expect(btn?.getAttribute("data-layout")).toBe("strip");
    expect(btn?.style.getPropertyValue("--card-w")).toBe(`${specimenLayout(button).cardW}px`);
    expect(btn?.querySelectorAll(".screens-specimen-cell")).toHaveLength(3);

    // The Chat Composer shows its default alone, with an `Idle · 3` switcher.
    const comp = cards[2];
    expect(comp?.getAttribute("data-layout")).toBe("single");
    expect(comp?.getAttribute("data-band")).toBe("medium");
    expect(comp?.querySelectorAll(".screens-specimen-cell")).toHaveLength(1);
    expect(comp?.querySelector(".screens-variant-switcher")?.textContent?.trim()).toBe(
      `${variantLabel("idle")} · 3`,
    );
    expect(comp?.querySelector(".screens-variant-switcher")?.textContent?.trim()).toBe("Idle · 3");

    // The Palette row (8 variants) also shows one at a time.
    expect(cards[1]?.getAttribute("data-layout")).toBe("single");
    expect(cards[1]?.querySelector(".screens-variant-switcher")?.textContent?.trim()).toBe(
      "Red · 8",
    );
  });

  test("a tall specimen scales down whole to its height budget instead of being cropped", async () => {
    const tall = 1040;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("screens-specimen-art-inner") ? tall : 0;
    });
    const container = await draw(
      <SpecimenFit width={236} maxHeight={520}>
        <div />
      </SpecimenFit>,
    );
    const box = container.querySelector<HTMLElement>(".screens-specimen-art");
    const inner = container.querySelector<HTMLElement>(".screens-specimen-art-inner");
    expect(box?.getAttribute("data-fit")).toBe("scaled");
    expect(box?.style.height).toBe("520px");
    expect(box?.style.width).toBe("118px");
    expect(inner?.style.transform).toBe("scale(0.5)");

    // Within budget: true 1:1, no scaling at all.
    await cleanup?.();
    cleanup = undefined;
    const fits = await draw(
      <SpecimenFit width={236} maxHeight={2000}>
        <div />
      </SpecimenFit>,
    );
    expect(fits.querySelector(".screens-specimen-art")?.getAttribute("data-fit")).toBeNull();
  });
});

describe("Shelf CSS", () => {
  test("rows wrap natural-width cards at one height, never dense-packed", () => {
    const grid = ruleBody(".screens-comp-grid");
    expect(grid).toContain("display: flex;");
    expect(grid).toContain("flex-wrap: wrap;");
    expect(grid).toContain("align-items: stretch;");
    expect(grid).toContain("gap: 16px;");
    expect(css).not.toContain("grid-auto-flow");
    expect(ruleBody(".screens-comp-card")).toContain("flex: 1 1 var(--card-w");
  });

  test("variants sit in one row that never wraps, and no plate has a 300px crop", () => {
    const pane = ruleBody(".screens-specimen-pane");
    expect(pane).toContain("flex-direction: row;");
    expect(pane).toContain("flex-wrap: nowrap;");
    expect(css).not.toMatch(/max-height:\s*300px/);
  });

  test("pressing a plate on Glass never scales it", () => {
    for (const match of css.matchAll(/([^{}]+)\{[^}]*transform:\s*scale\(/g)) {
      const selectors = (match[1] ?? "").split(",").map((s) => s.trim());
      for (const selector of selectors) {
        if (selector.includes(".screens-specimen-plate"))
          expect(selector).toContain(':not([data-backdrop="glass"])');
      }
    }
    expect(
      ruleBody(
        '.screens-specimen-stage[data-backdrop="glass"] .screens-specimen-cell[data-interactive]:hover,\n.screens-specimen-stage[data-backdrop="glass"] .screens-specimen-cell[data-interactive]:active',
      ),
    ).toContain("transform: none;");
  });
});

describe("Gallery view state", () => {
  test("restores tab, search, appearance, Glass and scroll, and reports each change", async () => {
    const scrolls = new WeakMap<Element, number>();
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
      return scrolls.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
      this: Element,
      value: number,
    ) {
      scrolls.set(this, value);
    });
    const seen: SheetViewState[] = [];
    const container = await draw(
      sheet(shelfDoc(), {
        viewState: {
          tab: "components",
          query: "button",
          appearance: "dark",
          backdrop: "glass",
          scrollTop: 240,
        },
        onViewStateChange: (next) => seen.push(next),
      }),
    );
    const section = container.querySelector<HTMLElement>(".screens-sheet");
    expect(section?.getAttribute("data-appearance")).toBe("dark");
    expect(section?.getAttribute("data-backdrop")).toBe("glass");
    expect(tab(container, "Components")?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector<HTMLInputElement>(".screens-sheet input")?.value).toBe("button");
    const body = container.querySelector<HTMLElement>(".screens-sheet-body");
    expect(body?.scrollTop).toBe(240);
    // Restoring is not a change.
    expect(seen).toHaveLength(0);

    await act(async () => tab(container, "All")?.click());
    expect(seen.at(-1)).toEqual({
      tab: "all",
      query: "button",
      appearance: "dark",
      backdrop: "glass",
      scrollTop: 240,
    });

    if (body) body.scrollTop = 600;
    await act(async () => body?.dispatchEvent(new Event("scroll")));
    await frame();
    expect(seen.at(-1)?.scrollTop).toBe(600);
  });

  test("without a saved view it opens on All with Matter's appearance and no override reported", async () => {
    const seen: SheetViewState[] = [];
    const container = await draw(sheet(shelfDoc(), { onViewStateChange: (n) => seen.push(n) }));
    expect(tab(container, "All")?.getAttribute("aria-selected")).toBe("true");
    const glass = container.querySelector<HTMLButtonElement>("[data-backdrop-toggle]");
    await act(async () => glass?.click());
    expect(seen.at(-1)).toEqual({ tab: "all", query: "", backdrop: "glass", scrollTop: 0 });
    expect(seen.at(-1)).not.toHaveProperty("appearance");
  });
});

describe("Gallery sections", () => {
  test("Marks & Fonts stays reachable with no custom assets and opens the built-in glyphs", async () => {
    const container = await draw(sheet(shelfDoc()));
    expect([...container.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      "All",
      "Components",
      "Marks & Fonts",
    ]);
    await act(async () => tab(container, "Marks & Fonts")?.click());
    const catalog = container.querySelector<HTMLDetailsElement>(".screens-marks-ref");
    expect(catalog?.open).toBe(true);
    const wells = container.querySelectorAll(".screens-marks-ref .screens-mark-well");
    expect(wells.length).toBeGreaterThan(0);
    // One tooltip each: the Tooltip, never a second native `title`.
    expect(container.querySelectorAll(".screens-mark-well[title]")).toHaveLength(0);
    expect(wells[0]?.getAttribute("aria-label")).toContain("·");
  });

  test("All-tab headings name each section and add up to the sidebar's Components · N", async () => {
    const doc = shelfDoc({ motions: { orb } });
    const container = await draw(sheet(doc));
    const heads = [...container.querySelectorAll<HTMLElement>(".screens-sheet-section-head")].map(
      (head) => ({
        title: head.querySelector(".screens-sheet-section-title")?.textContent,
        count: Number(head.querySelector(".screens-sheet-section-meta")?.textContent ?? 0),
      }),
    );
    expect(heads).toEqual([
      { title: "Local components", count: 4 },
      { title: "Motions", count: 1 },
    ]);
    expect(heads.reduce((sum, head) => sum + head.count, 0)).toBe(totalComponentCount(doc));
  });

  test("a components-only file still heads its local set on All", async () => {
    const container = await draw(sheet(shelfDoc()));
    expect(container.querySelector(".screens-sheet-section-title")?.textContent).toBe(
      "Local components",
    );
    await act(async () => tab(container, "Components")?.click());
    expect(container.querySelector(".screens-sheet-section-head")).toBeNull();
  });

  test("a motion's Params fold open beneath its plate and closed again", async () => {
    const container = await draw(sheet(shelfDoc({ motions: { orb } })));
    await act(async () => tab(container, "Motions")?.click());
    const card = container.querySelector<HTMLElement>('[data-motion-card="orb"]');
    const toggle = card?.querySelector<HTMLButtonElement>(".screens-motion-params-toggle");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(card?.querySelector(".screens-comp-chips")).toBeNull();

    await act(async () => toggle?.click());
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    const panel = card?.querySelector<HTMLElement>(".screens-motion-params");
    expect(panel?.id).toBe(toggle?.getAttribute("aria-controls"));
    expect(panel?.querySelector('[aria-label="Parameters for Orb"]')).not.toBeNull();

    await act(async () => toggle?.click());
    expect(card?.querySelector(".screens-motion-params")).toBeNull();
  });
});
