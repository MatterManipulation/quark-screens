// @vitest-environment jsdom
// Art draws the screens beneath first (bottom first), out of reach: nothing beneath can be
// found by layer ID, picked or pressed, so the board, Try it, look and the card agree.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Art } from "../ui/art/Art.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const screen = (id: string, words: string, extra: Partial<Screen> = {}): Screen => ({
  id,
  name: words,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    children: [{ id: "title", type: "text", text: words }],
  },
  ...extra,
});

const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [
        screen("settings", "Settings for Mira"),
        screen("menu", "Menu", { under: { screen: "settings" } }),
        screen("sheet", "Window sheet", { under: { screen: "menu" } }),
      ],
    },
  ],
};

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

function draw(id: string, pressable: readonly string[] = []) {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  const shown = file.pages[0]?.screens.find((item) => item.id === id) as Screen;
  const pressed: string[] = [];
  act(() => {
    createRoot(target).render(
      <Art
        file={file}
        screen={shown}
        mode="light"
        assetUrl={() => undefined}
        play={{
          pressable: new Set(pressable),
          onPress: (layer) => pressed.push(layer),
          values: {},
          onType: () => {},
        }}
      />,
    );
  });
  return { target, pressed };
}

test("a sheet draws the whole chain beneath it, bottom first, then itself", () => {
  const { target } = draw("sheet");
  const under = target.querySelector(".screens-under");
  expect(under?.textContent).toBe("Settings for MiraMenu");
  // The sheet's own layers come after (over) what is beneath.
  expect(target.querySelector(".screens-art")?.textContent).toBe(
    "Settings for MiraMenuWindow sheet",
  );
  expect(under?.hasAttribute("inert")).toBe(true);
  expect(under?.getAttribute("aria-hidden")).toBe("true");
});

test("layers beneath carry no layer IDs and can't be pressed", () => {
  // `title` is a layer of every screen here; only the sheet's own is found.
  const { target } = draw("sheet", ["title"]);
  const found = target.querySelectorAll('[data-layer="title"]');
  expect(found).toHaveLength(1);
  expect(found[0]?.textContent).toBe("Window sheet");
  expect(target.querySelectorAll("[data-pressable]")).toHaveLength(1);
});

test("a screen with nothing beneath draws as before", () => {
  const { target } = draw("settings");
  expect(target.querySelector(".screens-under")).toBeNull();
});

test("a screen beneath is drawn through the same path: its width changes apply too", () => {
  const wide: DesignFile = {
    ...file,
    breakpoints: { tablet: 768 },
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          screen("settings", "Settings for Mira", {
            root: {
              id: "root",
              type: "frame",
              children: [
                {
                  id: "title",
                  type: "text",
                  text: "Settings",
                  at: { tablet: { text: "Settings, wide" } },
                },
              ],
            },
          }),
          screen("sheet", "Window sheet", { under: { screen: "settings" } }),
        ],
      },
    ],
  } as DesignFile;
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  const sheet = wide.pages[0]?.screens[1] as Screen;
  act(() => {
    createRoot(target).render(
      <Art file={wide} screen={sheet} mode="light" width={800} assetUrl={() => undefined} />,
    );
  });
  expect(target.querySelector(".screens-under")?.textContent).toBe("Settings, wide");
});
