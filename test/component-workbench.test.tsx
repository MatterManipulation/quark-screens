// @vitest-environment jsdom
// The Component Workbench: specimens drawn at their true size (no 200 px floor, hug width),
// picking a component's own layers right on the specimen with breadcrumb and Escape, the State
// Dock (1–9, All states), Light/Dark Compare, Try with Reset, a fill component's host width,
// and Compare drawing a changed component Now beside Proposed in a file with no screens.
import { testClient, testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import { partsOf } from "../src/model/parts.js";
import { rootCss, screenCss } from "../src/model/style.js";
import { makeResolver } from "../src/model/tokens.js";
import type { Component, DesignFile, Screen } from "../src/model/types.js";
import { Library, Notes, type OptionWire } from "../src/service.js";
import { Art } from "../ui/art/Art.js";
import { ComponentWorkbench } from "../ui/editor/components/ComponentWorkbench.js";
import {
  escapeTarget,
  FILL_SPECIMEN_HEIGHT,
  isNestedInstance,
  layerPath,
  pickedLayer,
  SPECIMEN_PAD,
  widthKind,
  workbenchArtWidth,
  workbenchScreen,
} from "../ui/editor/components/workbench-model.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { makeComponentTarget } from "../ui/editor/inspector/target.js";
import { Compare } from "../ui/editor/keep/Compare.js";
import { changedVariant } from "../ui/editor/keep/ComponentPair.js";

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
  Element.prototype.scrollIntoView = () => {};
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
  const win = testWindowPort().window(element, { at: { view: "main", params: {} } });
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return container;
}

const button: Component = {
  name: "Button",
  root: {
    id: "btn",
    type: "frame",
    dir: "row",
    pad: 8,
    fill: "#2255ff",
    children: [
      { id: "label", type: "text", text: "Send" },
      { id: "glyph", type: "icon", icon: "arrow-up" },
    ],
  },
  props: {
    kind: {
      kind: "variant",
      options: ["primary", "secondary", "ghost"],
      default: "primary",
      deltas: { secondary: { set: { fill: "#00aa00" } }, ghost: { set: { fill: "#aa0000" } } },
    },
    label: { kind: "text", layer: "label", default: "Send" },
    showIcon: { kind: "toggle", layer: "glyph", default: true },
  },
};

const sections = ["general", "models", "agents", "keys", "voice", "privacy", "labs", "about"];
const composer: Component = {
  name: "Chat Composer",
  root: {
    id: "composer",
    type: "frame",
    w: "fill",
    pad: 12,
    children: [
      { id: "field", type: "text", text: "Ask anything" },
      {
        id: "actions",
        type: "frame",
        name: "Action row",
        dir: "row",
        children: [{ id: "send", type: "instance", of: "button" }],
      },
    ],
  },
  props: {
    section: { kind: "variant", options: sections, default: "general" },
  },
};

const system: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  pages: [{ id: "p1", name: "System", screens: [] }],
  components: { button, composer },
};

const noUrl = () => undefined;

const artBox = (host: ParentNode) => host.querySelector<HTMLElement>(".screens-art");
const drawn = (host: ParentNode, layer: string) =>
  host.querySelector<HTMLElement>(`[data-layer="${layer}"]`);
const buttonByText = (host: ParentNode, text: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === text,
  );
const radio = (host: ParentNode, text: string) =>
  [...host.querySelectorAll<HTMLLabelElement>(".screens-bench-seg label, .matter-segmented label")]
    .find((label) => label.textContent?.trim() === text)
    ?.querySelector("input");
const press = (key: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const click = (element: Element | null | undefined) =>
  act(async () => {
    element?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

describe("specimen sizing", () => {
  test("a hug specimen has no 200 px floor and a 0 width takes its content's width", () => {
    expect(screenCss(0, "hug", true)).toMatchObject({ width: "fit-content", minHeight: 0 });
    expect(screenCss(280, "hug", true)).toMatchObject({ width: "280px", minHeight: 0 });
    expect(screenCss(390, 844, true)).toMatchObject({ width: "390px", height: "844px" });
    const context = { resolve: makeResolver(system.tokens, "light"), parent: undefined };
    const node = { id: "root", type: "frame" } as const;
    expect(rootCss(node, context, "hug", 0, true).width).toBe("fit-content");
    expect(rootCss(node, context, "hug").width).toBe("100%");
  });

  test("normal screens keep their 200 px hug floor and their own width", () => {
    expect(screenCss(390, "hug")).toMatchObject({ width: "390px", minHeight: "200px" });
    expect(screenCss(390, 844)).toMatchObject({ width: "390px", height: "844px" });
  });

  test("Art specimen draws a hug Button at its own size; a normal screen is unchanged", async () => {
    const screen = workbenchScreen(system, "button", {});
    expect(screen.w).toBe(0);
    const page: Screen = { ...screen, id: "page", w: 390 };
    const host = await draw(
      <div>
        <div className="one">
          <Art file={system} screen={screen} mode="light" assetUrl={noUrl} specimen />
        </div>
        <div className="two">
          <Art file={system} screen={page} mode="light" assetUrl={noUrl} />
        </div>
      </div>,
    );
    const specimen = artBox(host.querySelector(".one") as Element);
    expect(specimen?.style.width).toBe("fit-content");
    expect(specimen?.style.minHeight).not.toBe("200px");
    expect(specimen?.dataset.specimen).toBe("true");
    expect(specimen?.querySelector<HTMLElement>("[data-root]")?.style.width).toBe("fit-content");
    const normal = artBox(host.querySelector(".two") as Element);
    expect(normal?.style.width).toBe("390px");
    expect(normal?.style.minHeight).toBe("200px");
    expect(normal?.querySelector<HTMLElement>("[data-root]")?.style.width).toBe("100%");
  });
});

describe("workbench model", () => {
  test("drawn layers map back to the component's own layers, stripping repeat suffixes", () => {
    expect(pickedLayer("specimen", "btn")).toEqual({ layer: "btn" });
    expect(pickedLayer("specimen/label", "btn")).toEqual({ layer: "label" });
    expect(pickedLayer("specimen/title#2", "card")).toEqual({ layer: "title" });
    expect(pickedLayer("specimen/row#2/title#3", "card")).toEqual({
      layer: "row",
      inner: "title",
    });
    expect(pickedLayer("specimen/send/label", "composer")).toEqual({
      layer: "send",
      inner: "label",
    });
    expect(pickedLayer("root", "btn")).toBeUndefined();
  });

  test("paths, Escape steps and nested instances follow the authored tree", () => {
    expect(layerPath(composer.root, "send").map((node) => node.id)).toEqual([
      "composer",
      "actions",
      "send",
    ]);
    expect(escapeTarget(composer.root, "send")).toBe("actions");
    expect(escapeTarget(composer.root, "actions")).toBe("composer");
    expect(escapeTarget(composer.root, "composer")).toBeUndefined();
    expect(isNestedInstance(composer.root, "send")).toBe(true);
    expect(isNestedInstance(composer.root, "field")).toBe(false);
  });

  test("hug, fill, fixed, fill-height and expanded variant sizing include shadow padding", () => {
    expect(widthKind(button)).toBe("hug");
    expect(widthKind(composer)).toBe("fill");
    const compScreen = workbenchScreen(system, "composer", {}, 760);
    // Base mobile width stays at 360 so passing artWidth=760 fires responsive `at` breakpoints.
    expect(compScreen.w).toBe(360);
    expect(workbenchArtWidth(system, "composer", {}, 760)).toBe(760);
    expect(compScreen.root.pad).toBe(SPECIMEN_PAD);
    expect(compScreen.root.scroll).toBe(false);
    expect(compScreen.insets).toEqual([0, 0]);

    const fixed = {
      ...system,
      components: {
        card: {
          name: "Card",
          root: { ...button.root, w: 240, h: "fill" as const },
          props: {
            size: {
              kind: "variant" as const,
              options: ["compact", "wide"],
              default: "compact",
              deltas: { wide: { set: { w: 420 } } },
            },
          },
        },
      },
    };
    expect(workbenchScreen(fixed, "card", {}).w).toBe(240 + SPECIMEN_PAD * 2);
    expect(workbenchScreen(fixed, "card", {}).h).toBe(FILL_SPECIMEN_HEIGHT);
    // Wider variant sizes from the expanded variant tree, never clipped to base width.
    expect(workbenchScreen(fixed, "card", { size: "wide" }).w).toBe(420 + SPECIMEN_PAD * 2);
  });

  test("fill-width host presets trigger responsive `at` breakpoint overrides", async () => {
    const responsive: DesignFile = {
      ...system,
      breakpoints: { tablet: 760, desktop: 1040 },
      components: {
        banner: {
          name: "Banner",
          root: {
            id: "banner",
            type: "frame",
            w: "fill",
            fill: "#111111",
            at: {
              tablet: { fill: "#228844" },
              desktop: { fill: "#aa44cc" },
            },
            children: [{ id: "copy", type: "text", text: "Hello" }],
          },
        },
      },
    };
    const host = await draw(
      <ComponentWorkbench
        doc={responsive}
        componentId="banner"
        assetUrl={noUrl}
        selectedLayer={undefined}
        onSelectLayer={() => undefined}
        onBack={() => undefined}
      />,
    );
    // Opens at 760 -> tablet breakpoint active
    expect(drawn(host, "specimen")?.style.background).toMatch(/228844|34, 136, 68/);
    // Switch to 360 -> base mobile fill
    await click(buttonByText(host, "360"));
    expect(drawn(host, "specimen")?.style.background).toMatch(/111111|17, 17, 17/);
    // Switch to 1040 -> desktop breakpoint active
    await click(buttonByText(host, "1040"));
    expect(drawn(host, "specimen")?.style.background).toMatch(/aa44cc|170, 68, 204/);
  });
});

function Harness({
  componentId,
  onBack,
  onSelect,
  onModeChange,
  initial,
}: {
  readonly componentId: string;
  readonly onBack: () => void;
  readonly onSelect?: (layer: string | undefined) => void;
  readonly onModeChange?: (mode: "edit" | "try") => void;
  readonly initial?: string;
}) {
  const [layer, setLayer] = useState<string | undefined>(initial);
  return (
    <ComponentWorkbench
      doc={system}
      componentId={componentId}
      assetUrl={noUrl}
      selectedLayer={layer}
      onSelectLayer={(next) => {
        onSelect?.(next);
        setLayer(next);
      }}
      onBack={onBack}
      onModeChange={onModeChange}
    />
  );
}

describe("ComponentWorkbench", () => {
  test("clicking an inner layer picks the component's own layer; breadcrumb, empty stage and Escape work", async () => {
    const onBack = vi.fn();
    const onSelect = vi.fn();
    const host = await draw(<Harness componentId="button" onBack={onBack} onSelect={onSelect} />);
    expect(host.querySelector("h2")?.textContent).toBe("Button");
    // Usage badge lives in the Inspector, not the Studio header.
    expect(host.querySelector(".screens-bench-head")?.textContent).not.toContain(
      "Not on any screen yet",
    );

    // Not inert: the specimen can be picked.
    expect(artBox(host)?.hasAttribute("inert")).toBe(false);
    await click(drawn(host, "specimen/label"));
    expect(onSelect).toHaveBeenLastCalledWith("label");
    const crumbs = host.querySelector(".screens-bench-crumbs");
    expect(crumbs?.textContent).toContain("Button");
    expect(crumbs?.querySelector("[aria-current]")?.textContent).toBe("Send");
    expect(host.querySelector('.screens-bench-mark[data-kind="selected"]')).not.toBeNull();

    // Clicking empty dot-grid stage clears inner layer selection, while dock clicks keep it.
    await click(host.querySelector(".screens-bench-dock"));
    expect(onSelect).toHaveBeenLastCalledWith("label");
    await click(host.querySelector(".screens-bench-stage"));
    expect(onSelect).toHaveBeenLastCalledWith(undefined);
    expect(host.querySelector(".screens-bench-crumbs")).toBeNull();

    // Re-pick and test Escape stepping out.
    await click(drawn(host, "specimen/label"));
    await press("Escape");
    expect(onSelect).toHaveBeenLastCalledWith("btn");
    expect(host.querySelector(".screens-bench-crumbs")).toBeNull();
    expect(onBack).not.toHaveBeenCalled();
    await press("Escape");
    expect(onBack).toHaveBeenCalledTimes(1);

    // The specimen's own root picks the component's root.
    await click(drawn(host, "specimen"));
    expect(onSelect).toHaveBeenLastCalledWith("btn");
  });

  test("a layer inside a nested instance picks that instance, labelled as nested", async () => {
    const onSelect = vi.fn();
    const host = await draw(
      <Harness componentId="composer" onBack={() => undefined} onSelect={onSelect} />,
    );
    await click(drawn(host, "specimen/send/label"));
    expect(onSelect).toHaveBeenLastCalledWith("send");
    const crumbs = host.querySelector(".screens-bench-crumbs");
    expect([...(crumbs?.querySelectorAll("button") ?? [])].map((item) => item.textContent)).toEqual(
      ["Chat Composer", "Action row", "Button"],
    );
    expect(crumbs?.textContent).toContain("Nested instance in Chat Composer");
    // Clicking an ancestor in the breadcrumb picks it.
    const actions = [...(crumbs?.querySelectorAll("button") ?? [])].find(
      (item) => item.textContent === "Action row",
    );
    await click(actions);
    expect(onSelect).toHaveBeenLastCalledWith("actions");
  });

  test("the State Dock switches variants with 1–9 and lays every state out with A", async () => {
    const host = await draw(<Harness componentId="button" onBack={() => undefined} />);
    const root = () => drawn(host, "specimen");
    expect(root()?.style.background || root()?.style.backgroundColor).toMatch(/2255ff|34, 85, 255/);
    await press("2");
    expect(root()?.style.background || root()?.style.backgroundColor).toMatch(/00aa00|0, 170, 0/);
    expect(buttonByText(host, "2Secondary")?.getAttribute("aria-pressed")).toBe("true");
    await click(buttonByText(host, "3Ghost"));
    expect(root()?.style.background || root()?.style.backgroundColor).toMatch(/aa0000|170, 0, 0/);

    await press("a");
    const plates = host.querySelectorAll(".screens-bench-plate");
    expect(plates).toHaveLength(3);
    expect(
      [...host.querySelectorAll(".screens-bench-caption")].map((item) => item.textContent),
    ).toEqual(["Primary", "Secondary", "Ghost"]);
    await press("a");
    expect(host.querySelectorAll(".screens-bench-plate")).toHaveLength(1);

    // Secondary toggles sit in the dock with clean variantLabel formatting.
    expect(drawn(host, "specimen/glyph")).not.toBeNull();
    await click(buttonByText(host, "Show icon"));
    expect(drawn(host, "specimen/glyph")).toBeNull();
  });

  test("more than six options show as a menu", async () => {
    const host = await draw(<Harness componentId="composer" onBack={() => undefined} />);
    const dock = host.querySelector(".screens-bench-dock");
    expect(dock?.querySelector(".screens-bench-segments")).toBeNull();
    expect(dock?.textContent).toContain("General");
  });

  test("Compare draws Light and Dark plates side by side when not in All states, stacking for All states", async () => {
    const host = await draw(<Harness componentId="button" onBack={() => undefined} />);
    expect(host.querySelectorAll(".screens-bench-plate")).toHaveLength(1);
    // Uses crisp SVG icon instead of Unicode ◫
    expect(host.querySelector(".screens-bench-head")?.textContent).not.toContain("◫");
    await act(async () => radio(host, "Compare")?.click());
    const platesEl = host.querySelector<HTMLElement>(".screens-bench-plates");
    expect(platesEl?.dataset.layout).toBe("side-by-side");
    const surfaces = [...host.querySelectorAll<HTMLElement>(".screens-bench-plate")].map(
      (plate) => plate.dataset.surface,
    );
    expect(surfaces).toEqual(["light", "dark"]);
    expect(
      [...host.querySelectorAll(".screens-bench-caption")].map((item) => item.textContent),
    ).toEqual(["Light", "Dark"]);
    // All states stacks Light above Dark so variant columns align.
    await press("a");
    expect(platesEl?.dataset.layout).toBe("stack");
    await act(async () => buttonByText(host, "Glass")?.click());
    expect(host.querySelector(".screens-bench-stage")?.getAttribute("data-backdrop")).toBe("glass");
  });

  test("Try exits All states, notifies onModeChange, changes props live and Reset brings defaults back", async () => {
    const onModeChange = vi.fn();
    const host = await draw(
      <Harness componentId="button" onBack={() => undefined} onModeChange={onModeChange} />,
    );
    // Enter All states first, then switch to Try: must collapse to 1 live interactive specimen.
    await press("a");
    expect(host.querySelectorAll(".screens-bench-plate")).toHaveLength(3);
    await act(async () => radio(host, "Try")?.click());
    expect(onModeChange).toHaveBeenLastCalledWith("try");
    expect(host.querySelectorAll(".screens-bench-plate")).toHaveLength(1);
    expect(host.querySelector(".screens-bench-dock")).toBeNull();
    const strip = host.querySelector(".screens-bench-try") as HTMLElement;
    expect(strip).not.toBeNull();
    // No picking in Try.
    await click(drawn(host, "specimen/label"));
    expect(host.querySelector(".screens-bench-crumbs")).toBeNull();

    const input = strip.querySelector<HTMLInputElement>("input:not([type])") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Go");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(drawn(host, "specimen/label")?.textContent).toBe("Go");
    await act(async () => strip.querySelector<HTMLButtonElement>('[role="switch"]')?.click());
    expect(drawn(host, "specimen/glyph")).toBeNull();
    // Switching primary variant inside Try updates the single specimen immediately.
    await click(buttonByText(strip, "Secondary"));
    expect(drawn(host, "specimen")?.style.background).toMatch(/00aa00|0, 170, 0/);

    // The dock's keys stay with the dock: in Try they change nothing.
    await press("3");
    await press("a");
    expect(host.querySelectorAll(".screens-bench-plate")).toHaveLength(1);
    expect(drawn(host, "specimen")?.style.background).toMatch(/00aa00|0, 170, 0/);

    await act(async () => buttonByText(strip, "Reset")?.click());
    expect(drawn(host, "specimen/label")?.textContent).toBe("Send");
    expect(drawn(host, "specimen/glyph")).not.toBeNull();
    expect(drawn(host, "specimen")?.style.background).toMatch(/2255ff|34, 85, 255/);
  });

  test("a fill component is tried at a host width: presets, drag and keys", async () => {
    const host = await draw(<Harness componentId="composer" onBack={() => undefined} />);
    const width = () => artBox(host)?.style.width;
    expect(width()).toBe("760px");
    expect(host.querySelector(".screens-bench-widths output")?.textContent).toBe("760px");

    await act(async () => buttonByText(host, "360")?.click());
    expect(width()).toBe("360px");

    const handle = host.querySelector(".screens-bench-width-handle") as HTMLElement;
    await act(async () => {
      handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100 }));
      handle.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 300 }));
      handle.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 300 }));
    });
    expect(width()).toBe("560px");
    await act(async () => {
      handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(width()).toBe("550px");
  });

  test("a fill component with its own max width opens at that width", async () => {
    const narrow: DesignFile = {
      ...system,
      components: {
        ...system.components,
        composer: { ...composer, root: { ...composer.root, maxW: 520 } },
      },
    };
    const host = await draw(
      <ComponentWorkbench
        doc={narrow}
        componentId="composer"
        assetUrl={noUrl}
        selectedLayer={undefined}
        onSelectLayer={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(artBox(host)?.style.width).toBe("520px");
  });

  test("opens in Matter's own appearance", async () => {
    document.documentElement.style.setProperty("color-scheme", "dark");
    try {
      const host = await draw(<Harness componentId="button" onBack={() => undefined} />);
      expect(host.querySelector<HTMLElement>(".screens-bench-plate")?.dataset.surface).toBe("dark");
    } finally {
      document.documentElement.style.removeProperty("color-scheme");
    }
  });

  test("a hug component shows no host width controls", async () => {
    const host = await draw(<Harness componentId="button" onBack={() => undefined} />);
    expect(host.querySelector(".screens-bench-widths")).toBeNull();
    expect(host.querySelector(".screens-bench-width-handle")).toBeNull();
  });
});

describe("Compare draws changed components", () => {
  test("Now beside Proposed, at 1:1, in a Design System file with no screens", async () => {
    const proposed: DesignFile = {
      ...system,
      components: {
        ...system.components,
        button: {
          ...button,
          props: { ...button.props, label: { kind: "text", layer: "label", default: "Go" } },
        },
      },
    };
    const option: OptionWire = {
      name: "",
      patch: partsOf(proposed),
      screens: [],
      tokens: 0,
      parts: [
        { id: "component:button", kind: "component", name: "Button", change: "changed", needs: [] },
      ],
    };
    const host = await draw(
      <Compare
        current={system}
        proposed={proposed}
        option={option}
        mode="light"
        assetUrlOf={() => noUrl}
        onGoTo={() => undefined}
      />,
    );
    expect(host.textContent).not.toContain("No screens or items changed");
    const specimens = host.querySelectorAll(".screens-compare-specimen");
    expect(specimens).toHaveLength(2);
    const [now, next] = [...specimens];
    expect(now?.querySelector("[data-specimen]")).not.toBeNull();
    expect(drawn(now as Element, "specimen/label")?.textContent).toBe("Send");
    expect(drawn(next as Element, "specimen/label")?.textContent).toBe("Go");
    // Drawn, not listed again as a row.
    expect(host.querySelector('.screens-keep-row[data-kind="component"]')).toBeNull();
  });

  test("a new component shows New in this change on the Now side", async () => {
    const proposed: DesignFile = {
      ...system,
      components: { ...system.components, chip: { name: "Chip", root: button.root } },
    };
    const option: OptionWire = {
      name: "",
      patch: partsOf(proposed),
      screens: [],
      tokens: 0,
      parts: [
        { id: "component:chip", kind: "component", name: "Chip", change: "added", needs: [] },
      ],
    };
    const host = await draw(
      <Compare
        current={system}
        proposed={proposed}
        option={option}
        mode="light"
        assetUrlOf={() => noUrl}
        onGoTo={() => undefined}
      />,
    );
    expect(host.querySelector(".screens-compare-specimens")?.textContent).toContain(
      "New in this change",
    );
    expect(host.querySelectorAll(".screens-compare-specimen")).toHaveLength(1);
  });

  test("variant-only component proposals auto-show the changed non-default variant with stageVars", async () => {
    const buttonKind = button.props?.kind;
    if (buttonKind?.kind !== "variant") throw new Error("expected variant prop");
    const proposed: DesignFile = {
      ...system,
      components: {
        ...system.components,
        button: {
          ...button,
          props: {
            ...button.props,
            kind: {
              ...buttonKind,
              deltas: {
                ...buttonKind.deltas,
                secondary: { set: { fill: "#ff00aa" } },
              },
            },
          },
        },
      },
    };
    expect(changedVariant(system.components?.button, proposed.components?.button)).toEqual({
      prop: "kind",
      value: "secondary",
    });
    const option: OptionWire = {
      name: "",
      patch: partsOf(proposed),
      screens: [],
      tokens: 0,
      parts: [
        { id: "component:button", kind: "component", name: "Button", change: "changed", needs: [] },
      ],
    };
    const host = await draw(
      <Compare
        current={system}
        proposed={proposed}
        option={option}
        mode="dark"
        assetUrlOf={() => noUrl}
        onGoTo={() => undefined}
      />,
    );
    expect(host.querySelector(".screens-keep-tag")?.textContent).toBe("Secondary");
    const [now, next] = [...host.querySelectorAll<HTMLElement>(".screens-compare-specimen")];
    expect(now?.style.getPropertyValue("--sheet-ground")).not.toBe("");
    expect(drawn(now as Element, "specimen")?.style.background).toMatch(/00aa00|0, 170, 0/);
    expect(drawn(next as Element, "specimen")?.style.background).toMatch(/ff00aa|255, 0, 170/);
  });
});

describe("variant editing in makeComponentTarget", () => {
  const withLoading: Component = {
    ...button,
    props: {
      ...button.props,
      kind: {
        kind: "variant",
        options: ["primary", "disabled", "loading"],
        default: "primary",
        deltas: {
          disabled: { set: { fill: "#777777" } },
          loading: {
            add: [{ id: "spinner", type: "icon", icon: "loader", color: "#ffffff" }],
          },
        },
      },
    },
  };
  const docWithLoading: DesignFile = {
    ...system,
    components: { button: withLoading },
  };

  test("editing a non-default variant writes prop.deltas[value] without touching component.root", () => {
    let current = docWithLoading;
    const opsLog: Op[][] = [];
    const apply = (ops: readonly Op[]) => {
      opsLog.push([...ops]);
      const res = applyOps(current, ops);
      if (!res.ok) return res.problems[0]?.message;
      current = res.file;
      return undefined;
    };

    const target = makeComponentTarget({
      doc: current,
      mode: "light",
      componentId: "button",
      component: withLoading,
      ids: ["btn"],
      activeVariant: { prop: "kind", value: "disabled" },
      apply,
    });
    expect(target?.get("fill")).toBe("#777777");
    target?.set({ fill: "#999999" }, "Change fill");
    expect(opsLog[0]?.[0]?.op).toBe("component");
    expect(current.components?.button?.root.fill).toBe("#2255ff");
    const kind = current.components?.button?.props?.kind;
    expect(kind?.kind === "variant" && kind.deltas?.disabled?.set?.fill).toBe("#999999");

    // Setting back to base root value removes deltas.disabled cleanly.
    const nextComp = current.components?.button;
    if (!nextComp) throw new Error("missing button");
    const target2 = makeComponentTarget({
      doc: current,
      mode: "light",
      componentId: "button",
      component: nextComp,
      ids: ["btn"],
      activeVariant: { prop: "kind", value: "disabled" },
      apply,
    });
    target2?.set({ fill: "#2255ff" }, "Reset fill");
    const kind2 = current.components?.button?.props?.kind;
    expect(kind2?.kind === "variant" && kind2.deltas?.disabled).toBeUndefined();
  });

  test("clicking and editing a variant-added layer resolves and updates the variant delta", () => {
    let current = docWithLoading;
    const apply = (ops: readonly Op[]) => {
      const res = applyOps(current, ops);
      if (!res.ok) throw new Error(res.problems[0]?.message);
      current = res.file;
      return undefined;
    };

    const target = makeComponentTarget({
      doc: current,
      mode: "light",
      componentId: "button",
      component: withLoading,
      ids: ["spinner"],
      activeVariant: { prop: "kind", value: "loading" },
      apply,
    });
    expect(target).toBeDefined();
    expect(target?.get("color")).toBe("#ffffff");
    target?.set({ color: "#ffaa00" }, "Change spinner color");
    const kind = current.components?.button?.props?.kind;
    expect(kind?.kind === "variant" && kind.deltas?.loading?.add?.[0]?.color).toBe("#ffaa00");
    expect(current.components?.button?.root.children?.some((c) => c.id === "spinner")).toBe(false);
  });

  test("viewing the default variant keeps existing op: set behavior", () => {
    const opsLog: Op[][] = [];
    const target = makeComponentTarget({
      doc: docWithLoading,
      mode: "light",
      componentId: "button",
      component: withLoading,
      ids: ["btn"],
      activeVariant: { prop: "kind", value: "primary" },
      apply: (ops) => {
        opsLog.push([...ops]);
        return undefined;
      },
    });
    target?.set({ fill: "#123456" }, "Change fill");
    expect(opsLog[0]?.[0]).toEqual({
      op: "set",
      component: "button",
      layers: ["btn"],
      fields: { fill: "#123456" },
    });
  });
});

describe("the gallery opens the Workbench beside the Inspector", () => {
  const nucleus: Component = {
    name: "Matter Nucleus",
    root: { id: "core", type: "frame", w: 96, h: 96, radius: 48, fill: "#111111", children: [] },
    props: {
      state: {
        kind: "variant",
        options: ["galaxy", "black-hole", "pulsar", "star"],
        default: "galaxy",
        deltas: {
          "black-hole": { set: { fill: "#000000" } },
          pulsar: { set: { fill: "#7aa2f7" } },
          star: { set: { fill: "#ffcc00" } },
        },
      },
    },
  };
  const card: Component = {
    name: "Card",
    root: {
      id: "card",
      type: "frame",
      pad: 12,
      children: [
        {
          id: "row",
          type: "frame",
          name: "Title row",
          dir: "row",
          children: [{ id: "title", type: "text", text: "Hello" }],
        },
      ],
    },
  };
  const designSystem: DesignFile = {
    ...system,
    components: { ...system.components, nucleus, card },
  };

  async function openEditor() {
    const run = testWindowPort();
    const saves: unknown[] = [];
    run.set(Library.files, {
      files: [
        {
          id: "ds",
          title: "Matter Design System",
          updated: 1000,
          screens: 0,
          pages: 1,
          components: 4,
          tokens: 0,
          rev: 1,
        },
      ],
      assets: "/assets",
      trash: [],
    });
    run.set(
      Library.fileParts,
      {
        id: "ds",
        title: "Matter Design System",
        rev: 1,
        doc: partsOf(designSystem),
        touched: false,
        proposals: [],
      },
      { file: "ds" },
    );
    run.set(Notes.file, { notes: "[]", review: null }, { file: "ds" });
    run.on(Library.savePatch, (input) => {
      saves.push(input);
      return { rev: 2 };
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const win = run.window(
      <Suspense>
        <EditorPlace params={{ at: "ds" }} client={testClient()} />
      </Suspense>,
      { at: { view: "main", params: {} } },
    );
    await act(async () => root.render(win.element));
    cleanup = async () => {
      await act(async () => root.unmount());
      container.remove();
    };
    return { host: container, saves };
  }

  const inspector = (host: ParentNode) => host.querySelector(".screens-inspector");
  const bench = (host: ParentNode) => host.querySelector<HTMLElement>(".screens-bench");

  test("the gallery takes the whole stage; a plate opens the Workbench and the Inspector", async () => {
    const { host } = await openEditor();
    expect(host.querySelector(".screens-sheet")).not.toBeNull();
    expect(inspector(host)).toBeNull();

    await click(host.querySelector('[data-component="card"] .screens-comp-caption-name'));
    expect(host.querySelector(".screens-sheet")).toBeNull();
    expect(bench(host)?.dataset.component).toBe("card");
    expect(inspector(host)?.textContent).toContain("Local component · card");

    // ‹ Components goes back to the full-width gallery.
    await click(host.querySelector('[aria-label="Back to Components"]'));
    expect(bench(host)).toBeNull();
    expect(host.querySelector(".screens-sheet")).not.toBeNull();
    expect(inspector(host)).toBeNull();
  });

  test("clicking Pulsar on Matter Nucleus opens the Workbench on Pulsar with variantLabel formatting and Variant pill", async () => {
    const { host } = await openEditor();
    await click(host.querySelector('[aria-label="Matter Nucleus: Pulsar"]'));
    expect(bench(host)?.dataset.component).toBe("nucleus");
    expect(buttonByText(host, "3Pulsar")?.getAttribute("aria-pressed")).toBe("true");
    // variantLabel turns black-hole into "Black hole".
    expect(buttonByText(host, "2Black hole")).not.toBeUndefined();
    // ComponentInspector shows the active non-default variant pill and omits redundant close X in Studio.
    expect(inspector(host)?.querySelector(".screens-comp-variant-pill")?.textContent).toContain(
      "Variant · Pulsar",
    );
    expect(inspector(host)?.querySelector('[aria-label="Close component inspector"]')).toBeNull();
    const core = drawn(host, "specimen");
    expect(core?.style.background || core?.style.backgroundColor).toMatch(/7aa2f7|122, 162, 247/);

    // Switching to Try hides the ComponentInspector so TryStrip is the only right panel.
    await act(async () => radio(host, "Try")?.click());
    expect(inspector(host)).toBeNull();
    expect(host.querySelector(".screens-bench-try")).not.toBeNull();
    await act(async () => radio(host, "Edit")?.click());
    expect(inspector(host)).not.toBeNull();

    // Clicking Components in the sidebar returns from Studio to the Gallery.
    await click(host.querySelector(".screens-components-row button"));
    expect(bench(host)).toBeNull();
    expect(host.querySelector(".screens-sheet")).not.toBeNull();
  });

  test("+ New makes a starter component and opens it in the Workbench", async () => {
    const { host } = await openEditor();
    await click(buttonByText(host, "New"));
    expect(bench(host)?.dataset.component).toBe("component-1");
    expect(bench(host)?.querySelector(".screens-bench-name")?.textContent).toBe(
      "Untitled component",
    );
    expect(drawn(host, "specimen/label")?.textContent).toBe("Component");
    expect(inspector(host)?.textContent).toContain("Local component · component-1");
    expect(host.querySelector(".screens-notice")).toBeNull();
  });

  test("Escape steps out layer by layer, with the Inspector in step, before the gallery", async () => {
    const { host } = await openEditor();
    await click(host.querySelector('[data-component="card"] .screens-comp-caption-name'));
    const current = () =>
      inspector(host)?.querySelector('.screens-comp-layer-btn[aria-current="true"]')?.textContent;

    // Picked on the specimen: the Inspector follows.
    await click(drawn(host, "specimen/title"));
    expect(current()).toBe("Hello");
    expect(host.querySelector(".screens-bench-crumbs [aria-current]")?.textContent).toBe("Hello");

    // Picked in the Inspector: the Workbench follows.
    const rowButton = [...host.querySelectorAll(".screens-comp-layer-btn")].find(
      (item) => item.textContent === "Title row",
    );
    await click(rowButton);
    expect(host.querySelector(".screens-bench-crumbs [aria-current]")?.textContent).toBe(
      "Title row",
    );
    await click(drawn(host, "specimen/title"));

    await press("Escape");
    expect(current()).toBe("Title row");
    expect(bench(host)).not.toBeNull();
    await press("Escape");
    expect(current()).toBe("Card");
    expect(bench(host)).not.toBeNull();
    await press("Escape");
    expect(bench(host)).toBeNull();
    expect(host.querySelector(".screens-sheet")).not.toBeNull();
  });
});
