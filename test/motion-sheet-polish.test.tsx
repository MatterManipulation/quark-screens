// @vitest-environment jsdom
// The Components Sheet on a motion-only file: All shows its motions without an empty
// components box, a motion card is not made to look pickable, and a file with one mode plays
// each stage's motion over that stage's own ground. And a capture decodes its PNG once, however
// often the motion posts it.
import { readFileSync } from "node:fs";
import { testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile, Motion } from "../src/model/types.js";
import { captureMotionStill } from "../ui/art/motion-capture.js";
import { ComponentsSheet } from "../ui/editor/components/ComponentsSheet.js";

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

const CODE = `export default function mount(canvas) {
  return { frame() {} };
}`;

const orb: Motion = { name: "Orb", code: CODE };

/** A motion-only file with one mode and a light ground. */
function motionOnly(): DesignFile {
  const base = blankFile("neutral");
  return {
    ...base,
    tokens: {
      modes: ["default"],
      set: { "color.ground": { type: "color", value: "#fafafa" } },
    },
    motions: { orb },
  };
}

const sheet = (doc: DesignFile) => (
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
  />
);

const byText = (root: ParentNode, text: string) =>
  [...root.querySelectorAll<HTMLElement>("button, label, [role=radio]")].find(
    (b) => b.textContent?.trim() === text,
  );

describe("Components Sheet on a motion-only file", () => {
  test("All shows the motions without an empty components box; Components still says it's empty", async () => {
    const container = await draw(sheet(motionOnly()));
    expect(container.querySelector('[data-motion-card="orb"]')).not.toBeNull();
    expect(container.textContent).not.toContain("No components yet");
    await act(async () => byText(container, "Components")?.click());
    expect(container.textContent).toContain("No components yet");
  });

  test("a motion card's name and stages are not pickable", async () => {
    const container = await draw(sheet(motionOnly()));
    const card = container.querySelector<HTMLElement>('[data-motion-card="orb"]');
    expect(card?.querySelector(".screens-comp-card-pick")?.hasAttribute("data-static")).toBe(true);
    expect(card?.querySelectorAll(".screens-motion-stage").length).toBe(2);
    const css = readFileSync("ui/editor/components/components-sheet.css", "utf8");
    expect(css).toMatch(
      /\.screens-comp-card-pick\[data-static\],\s*\.screens-specimen-stage\.screens-motion-stage \{\s*cursor: default;/,
    );
  });

  test("with one mode, the Dark stage's motion reads dark from the stage's ground", async () => {
    const container = await draw(sheet(motionOnly()));
    const light = (surface: string) =>
      container
        .querySelector(`.screens-motion-stage[data-surface="${surface}"] [data-motion-id]`)
        ?.getAttribute("data-motion-light");
    expect(light("light")).toBe("true");
    expect(light("dark")).toBe("false");
  });
});

const VALID_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("motion capture", () => {
  test("decodes a captured PNG once though the motion posts it again", async () => {
    // A real browser decodes each captured PNG: count the decodes.
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Chrome");
    let decodes = 0;
    class CountingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 1;
      naturalHeight = 1;
      set src(_value: string) {
        decodes += 1;
        setTimeout(() => this.onload?.(), 5);
      }
      decode() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal("Image", CountingImage);

    const observer = new MutationObserver(() => {
      const iframe = document.body.querySelector<HTMLIFrameElement>(
        "[data-motion-capture-host] iframe",
      );
      if (!iframe || (iframe as { __hooked?: boolean }).__hooked) return;
      (iframe as { __hooked?: boolean }).__hooked = true;
      const send = (data: unknown) =>
        window.dispatchEvent(
          new MessageEvent("message", { origin: "null", source: fakeWin as Window, data }),
        );
      const fakeWin = {
        postMessage(msg: { type: string; reqId?: string }) {
          if (msg.type !== "capture" || !msg.reqId) return;
          const reply = { type: "captured", reqId: msg.reqId, png: VALID_PNG };
          // The motion's code posts the same capture three times over.
          queueMicrotask(() => {
            send(reply);
            send(reply);
            send(reply);
          });
        },
      };
      Object.defineProperty(iframe, "contentWindow", { value: fakeWin, configurable: true });
      queueMicrotask(() => send({ type: "ready" }));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      const result = await captureMotionStill({
        motion: orb,
        motionId: "orb",
        width: 40,
        height: 40,
        mode: "light",
        light: true,
        tokens: {},
        params: {},
        timeoutMs: 2000,
      });
      expect(result.ok).toBe(true);
      expect(decodes).toBe(1);
    } finally {
      observer.disconnect();
      vi.unstubAllGlobals();
    }
  });
});
