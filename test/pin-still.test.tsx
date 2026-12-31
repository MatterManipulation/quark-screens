// @vitest-environment jsdom
// A note on a still, as a chat card draws one: a click points at the layer under it, and on the
// screen's ground at a spot, though the picture itself is inert.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Fitted } from "../ui/art/Fitted.js";
import { type Draft, PinLayer } from "../ui/editor/comments/PinLayer.js";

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
  Object.assign(Element.prototype, { setPointerCapture() {}, releasePointerCapture() {} });
  Object.assign(document, { elementsFromPoint: () => [] });
});

const screen = (id: string, more: Partial<Screen> = {}): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: "Hi" }] },
  ...more,
});
const sheet = screen("sheet", { under: { screen: "home" } });
const file: DesignFile = {
  format: 2,
  pages: [{ id: "p1", name: "Flows", screens: [screen("home"), sheet] }],
  tokens: { modes: ["light"], set: {} },
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

/** Clicks the still where the layers `under` picks are drawn, topmost first. */
async function clicked(under: string): Promise<Draft> {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onDraft = vi.fn<(draft: Draft) => void>();
  await act(async () =>
    root.render(
      <>
        <Fitted file={file} screen={sheet} mode="light" assetUrl={() => undefined} />
        <PinLayer
          notes={[]}
          commenting
          size={{ w: 390, h: 844 }}
          onOpen={() => {}}
          onDraft={onDraft}
        />
      </>,
    ),
  );
  // As a browser answers: nothing inert is ever under the pointer.
  const spy = vi
    .spyOn(document, "elementsFromPoint")
    .mockImplementation(() =>
      [...host.querySelectorAll(under)].filter((el) => !el.closest("[inert]")),
    );
  cleanup = async () => {
    spy.mockRestore();
    await act(async () => root.unmount());
  };
  const pins = host.querySelector(".screens-pins");
  for (const type of ["pointerdown", "pointerup"])
    await act(async () => {
      pins?.dispatchEvent(
        new MouseEvent(type, { bubbles: true, clientX: 20, clientY: 30, button: 0 }),
      );
    });
  expect(host.querySelector(".screens-art")?.hasAttribute("inert")).toBe(true);
  expect(onDraft).toHaveBeenCalledOnce();
  return onDraft.mock.calls[0]?.[0] as Draft;
}

test("a click on a layer names it", async () => {
  expect(await clicked('[data-layer="t"]')).toMatchObject({ layer: "t", name: "Hi" });
});

test("a click on the ground of a screen over another is a spot, not its root", async () => {
  expect((await clicked("[data-root]")).layer).toBeUndefined();
});
