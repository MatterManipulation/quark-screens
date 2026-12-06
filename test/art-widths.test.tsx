// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { applyOps } from "../src/model/edit.js";
import { replaceOne } from "../src/model/replace.js";
import { safePadding } from "../src/model/style.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { classify, findUses } from "../src/model/uses.js";
import { boardWidth, widthFrames } from "../src/model/widths.js";
import { Art } from "../ui/art/Art.js";
import { placeOf, stepped } from "../ui/editor/FindBar.js";
import { widthOptions } from "../ui/play/Player.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const root: Node = {
  id: "root",
  type: "frame",
  safe: true,
  pad: 24,
  children: [
    {
      id: "row",
      type: "frame",
      gap: 8,
      at: { desk: { dir: "row", gap: 32 } },
      children: [{ id: "title", type: "text", text: "Sign in, Mira" }],
    },
    { id: "email", type: "field", placeholder: "Email" },
  ],
};
const screen: Screen = {
  id: "home",
  name: "Home",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
  widths: [390, 768, 1280],
  states: [{ id: "typing", name: "Typing", delta: {}, keyboard: "email" }],
};
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  breakpoints: { tablet: 768, desk: 1280 },
  pages: [{ id: "p", name: "Main", screens: [screen] }],
};

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

function draw(props: { width?: number; state?: string; typing?: string; mode?: string }) {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  act(() => {
    createRoot(target).render(
      <Art
        file={file}
        screen={screen}
        mode={props.mode ?? "light"}
        state={props.state}
        width={props.width}
        typing={props.typing}
        assetUrl={() => undefined}
        still
      />,
    );
  });
  return target;
}

const layer = (el: HTMLElement, id: string) =>
  el.querySelector<HTMLElement>(`[data-layer="${id}"]`) as HTMLElement;

describe("Art across widths, safe areas and the keyboard", () => {
  test("draws a width's changes only from its breakpoint up", () => {
    expect(layer(draw({}), "row").style.flexDirection).toBe("column");
    expect(layer(draw({ width: 768 }), "row").style.flexDirection).toBe("column");
    const desk = draw({ width: 1280 });
    expect(layer(desk, "row").style.flexDirection).toBe("row");
    expect(layer(desk, "row").style.gap).toBe("32px");
    expect((desk.querySelector(".screens-art") as HTMLElement).style.width).toBe("1280px");
  });

  test("a safe frame pads by a phone's insets, and not when drawn wide", () => {
    expect(layer(draw({}), "root").style.padding).toBe("71px 24px 58px");
    expect(layer(draw({ width: 1280 }), "root").style.padding).toBe("24px");
  });

  test("a keyboard state shrinks the room, draws the keys and puts a caret in its field", () => {
    const typing = draw({ state: "typing" });
    expect(typing.querySelector("[data-keyboard]")).not.toBeNull();
    expect(layer(typing, "root").style.height).toBe("calc(100% - 294px)");
    // The keyboard covers the home indicator: the bottom inset no longer pads.
    expect(layer(typing, "root").style.padding).toBe("71px 24px 24px");
    expect(layer(typing, "email").querySelectorAll("span").length).toBe(2);
    expect(draw({}).querySelector("[data-keyboard]")).toBeNull();
    expect(draw({ state: "typing", width: 1280 }).querySelector("[data-keyboard]")).toBeNull();
  });

  test("typing in Try it brings the keyboard up on a phone", () => {
    expect(draw({ typing: "email" }).querySelector("[data-keyboard]")).not.toBeNull();
  });
});

describe("style and board helpers", () => {
  test("safe padding adds only the sides it names", () => {
    const insets = { top: 47, bottom: 34 };
    expect(safePadding([8, 16], "top", insets)).toBe("55px 16px 8px 16px");
    expect(safePadding(undefined, "bottom", insets)).toBe("0 0 34px 0");
    expect(safePadding(12, true, { top: 0, bottom: 0 })).toBe("12px");
    expect(safePadding("2em", "top", insets)).toBe("calc(2em + 47px) 2em 2em 2em");
  });

  test("other widths sit right of the screen; new screens go past them", () => {
    expect(widthFrames(screen)).toEqual([
      { width: 768, x: 470 },
      { width: 1280, x: 1318 },
    ]);
    expect(boardWidth(screen)).toBe(2598);
    const result = applyOps(file, [{ op: "screen", id: "next" }]);
    if (!result.ok) throw new Error("refused");
    const added = result.file.pages[0]?.screens[1];
    expect(added?.x).toBe(2598 + 120);
  });
});

test("Try it names widths by breakpoint only when every width has one", () => {
  expect(widthOptions(file, [390, 768, 1280]).map((o) => o.label)).toEqual(["390", "768", "1280"]);
  const named = { ...file, breakpoints: { phone: 390, tablet: 768, desk: 1280 } };
  expect(widthOptions(named, [390, 768, 1280]).map((o) => o.label)).toEqual([
    "Phone",
    "Tablet",
    "Desk",
  ]);
});

describe("find bar helpers", () => {
  const doc: DesignFile = {
    ...file,
    pages: [
      {
        id: "p",
        name: "Main",
        screens: [
          {
            ...screen,
            states: [
              {
                id: "failed",
                name: "Failed",
                delta: {
                  edit: [
                    {
                      id: "row",
                      delta: {
                        edit: [{ id: "title", delta: { set: { text: "Sign in failed" } } }],
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };

  test("names where a use is and steps around both ways", () => {
    const uses = findUses(doc, classify(doc, "sign in"));
    expect(uses.map((use) => placeOf(doc, use))).toEqual(["Home", "Home · Failed"]);
    expect(stepped(0, 2, 1)).toBe(1);
    expect(stepped(1, 2, 1)).toBe(0);
    expect(stepped(0, 2, -1)).toBe(1);
    expect(stepped(0, 0, 1)).toBe(0);
  });

  test("Replace changes only the use shown, in its own state, as one set", () => {
    const uses = findUses(doc, classify(doc, "sign in"));
    const op = replaceOne(doc, uses[1] as never, "sign in", "Log in");
    expect(op).toEqual({
      op: "set",
      screen: "home",
      state: "failed",
      layers: ["title"],
      fields: { text: "Log in failed" },
    });
    const at = findUses(doc, classify(doc, "{color.x}"));
    expect(at).toEqual([]);
  });

  test("Replace on a width change writes at that breakpoint", () => {
    const tokens: DesignFile = {
      ...doc,
      tokens: {
        modes: ["light"],
        set: {
          "color.a": { type: "color", value: "#111111" },
          "color.b": { type: "color", value: "#222222" },
        },
      },
      pages: [
        {
          id: "p",
          name: "Main",
          screens: [
            {
              ...screen,
              states: [],
              root: { ...root, at: { desk: { fill: "{color.a}" } } },
            },
          ],
        },
      ],
    };
    const [use] = findUses(tokens, classify(tokens, "{color.a}"));
    expect(use?.field).toBe("at.desk.fill");
    const op = replaceOne(tokens, use as never, "{color.a}", "{color.b}");
    expect(op).toEqual({
      op: "set",
      screen: "home",
      at: "desk",
      layers: ["root"],
      fields: { fill: "{color.b}" },
    });
    const result = applyOps(tokens, [op as never]);
    expect(result.ok && result.file.pages[0]?.screens[0]?.root.at).toEqual({
      desk: { fill: "{color.b}" },
    });
  });
});
