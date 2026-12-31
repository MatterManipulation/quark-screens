// @vitest-environment jsdom
// Compare draws what Keep would make, and each side finds its pictures in the document it
// draws: a screen the agent added with a new picture shows that picture, not a blank.
import { testWindowPort } from "@matter/testing";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf } from "../src/model/parts.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import type { OptionWire } from "../src/service.js";
import { Compare } from "../ui/editor/keep/Compare.js";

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

const home: Screen = {
  id: "home",
  name: "Home",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: "Studio desk" }] },
};
const plants: Screen = {
  id: "plants",
  name: "Plants",
  w: 390,
  h: 844,
  x: 500,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    children: [{ id: "hero", type: "image", src: "fern", w: 200, h: 120 }],
  },
};
const now: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [{ id: "p1", name: "Flows", screens: [home] }],
};
const merged: DesignFile = {
  ...now,
  assets: { fern: { name: "Fern", type: "image/png", w: 200, h: 120, bytes: 10 } },
  pages: [{ id: "p1", name: "Flows", screens: [home, plants] }],
};
const option: OptionWire = {
  name: "",
  patch: partsOf(merged),
  screens: ["plants"],
  tokens: 0,
  parts: [{ id: "screen:plants", kind: "screen", name: "Plants", change: "added", needs: [] }],
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

test("the proposed side finds a new picture in the document it draws", async () => {
  const run = testWindowPort();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Compare
      current={now}
      proposed={merged}
      option={option}
      mode="light"
      assetUrlOf={(doc) => (id) => (doc.assets?.[id] ? `/assets/${id}.png` : undefined)}
      onGoTo={() => undefined}
    />,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const pictures = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));
  expect(pictures).toContain("/assets/fern.png");
});
