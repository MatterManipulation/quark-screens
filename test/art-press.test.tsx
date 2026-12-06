// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import type { DesignFile, Node } from "../src/model/types.js";
import { Art, type Play } from "../ui/art/Art.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    { id: "email", type: "field", placeholder: "Email" },
    { id: "bar", type: "progress", value: 40 },
    { id: "wait", type: "dots" },
    {
      id: "close",
      type: "frame",
      name: "Close panel",
      children: [{ id: "x", type: "icon", icon: "x" }],
    },
    { id: "gear", type: "icon", icon: "settings", name: "Gear" },
  ],
};
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [{ id: "s", name: "Studio desk", w: 390, h: 844, x: 0, y: 0, root }],
    },
  ],
};

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

function draw(play: Play) {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  act(() => {
    createRoot(target).render(
      <Art
        file={file}
        screen={file.pages[0]?.screens[0] as never}
        mode="light"
        assetUrl={() => undefined}
        play={play}
      />,
    );
  });
  return (id: string) => target.querySelector(`[data-layer="${id}"]`) as HTMLElement;
}

test("a press link on a field, a progress bar or dots can be pressed; a field still takes text", () => {
  const pressed: string[] = [];
  const typed: string[] = [];
  const layer = draw({
    pressable: new Set(["email", "bar", "wait"]),
    onPress: (id) => pressed.push(id),
    values: {},
    onType: (_id, _remember, value) => typed.push(value),
  });
  act(() => layer("bar").click());
  act(() => layer("wait").click());
  const field = layer("email") as HTMLInputElement;
  act(() => field.click());
  expect(pressed).toEqual(["bar", "wait"]);
  expect(field.tagName).toBe("INPUT");
  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  });
  expect(pressed).toEqual(["bar", "wait"]);
  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(pressed).toEqual(["bar", "wait", "email"]);
  expect(layer("bar").getAttribute("role")).toBe("button");
  expect(layer("wait").getAttribute("role")).toBe("button");
});

test("an icon-only hotspot is named by its link label, else its layer name", () => {
  const layer = draw({
    pressable: new Set(["close", "gear"]),
    labels: new Map([["close", "Close"]]),
    onPress: () => {},
    values: {},
    onType: () => {},
  });
  expect(layer("close").getAttribute("aria-label")).toBe("Close");
  expect(layer("gear").getAttribute("aria-label")).toBe("Gear");
});
