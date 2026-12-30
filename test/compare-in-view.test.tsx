// @vitest-environment jsdom
// Compare draws a pair once it nears the view: a change to a common component lists many
// screens, and drawing them all at once froze the window.
import { testWindowPort } from "@matter/testing";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Compare } from "../ui/editor/keep/Compare.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const screen = (id: string): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: "Studio desk" }] },
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

test("a long list draws a pair once it nears the view, and keeps it", async () => {
  const tell = new Map<Element, (isIntersecting: boolean) => void>();
  const roots: IntersectionObserverInit[] = [];
  class Watcher {
    constructor(
      readonly said: IntersectionObserverCallback,
      init: IntersectionObserverInit,
    ) {
      roots.push(init);
    }
    observe(el: Element) {
      tell.set(el, (isIntersecting) =>
        this.said(
          [{ isIntersecting }] as IntersectionObserverEntry[],
          this as unknown as IntersectionObserver,
        ),
      );
    }
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", Watcher);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const ids = ["a", "b", "c", "d"];
  const long: DesignFile = {
    format: 2,
    tokens: { modes: ["light"], set: {} },
    pages: [{ id: "p1", name: "Flows", screens: ids.map(screen) }],
  };
  const option = { doc: "", screens: ids, tokens: 0, parts: [] };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const run = testWindowPort();
  const show = (name: string) =>
    act(async () =>
      root.render(
        run.window(
          <Compare
            current={long}
            proposed={long}
            option={{ ...option, name }}
            mode="light"
            assetUrlOf={() => () => undefined}
            onGoTo={() => undefined}
          />,
        ).element,
      ),
    );
  /** Pictures drawn in each pair, of the rooms it keeps. */
  const drawn = () =>
    [...container.querySelectorAll(".screens-compare-pair")].map(
      (pair) =>
        `${pair.querySelectorAll(".screens-art").length}/${pair.querySelectorAll(".screens-fitted-art").length}`,
    );

  await show("A");
  expect(drawn()).toEqual(["2/2", "2/2", "0/2", "0/2"]);
  // Around the list's own scroller: a margin around the window doesn't reach into it.
  expect(roots[0]?.root).toBe(container.querySelector(".screens-compare"));
  expect(Number.parseInt(roots[0]?.rootMargin ?? "", 10)).toBeGreaterThan(0);

  const third = container.querySelectorAll(".screens-compare-pair")[2] as Element;
  await act(async () => tell.get(third)?.(true));
  expect(drawn()).toEqual(["2/2", "2/2", "2/2", "0/2"]);
  // Another option's pictures replace these at once, with no empty box between.
  await show("B");
  expect(drawn()).toEqual(["2/2", "2/2", "2/2", "0/2"]);
  // Far again it is only hidden, and back as it was.
  await act(async () => tell.get(third)?.(false));
  expect([third.hasAttribute("data-far"), drawn()[2]]).toEqual([true, "2/2"]);
  await act(async () => tell.get(third)?.(true));
  expect(third.hasAttribute("data-far")).toBe(false);
});
