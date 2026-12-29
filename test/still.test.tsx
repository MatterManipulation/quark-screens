// A card at rest gets a still: one screen's part of the design. It draws the same as the whole
// design does, and no save takes it for one.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { allScreens } from "../src/model/edit.js";
import { assetUrlIn } from "../src/model/files.js";
import { isIcon } from "../src/model/icons.js";
import { applyLibraryLink } from "../src/model/libraries.js";
import { type Parts, partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import { type Drawn, stillOf } from "../src/model/still.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Art } from "../ui/art/Art.js";
import { checked, sprout, studio } from "./export-fixture.js";
import { appFile, studioSnapshot, withButton } from "./library-fixture.js";

const drawn = (doc: DesignFile, screen?: string): Drawn => readParts(stillOf(doc, screen).drawn);
const shown = (still: Drawn) => still.pages[0]?.screens[0] as Screen;
const html = (file: Drawn, screen: Screen, state: string | undefined, mode: string) =>
  renderToStaticMarkup(
    createElement(Art, {
      file,
      screen,
      state,
      mode,
      assetUrl: assetUrlIn(file, "/assets", (path) => path),
      still: true,
    }),
  );

/** A file whose screens each use something in a way of their own. */
const pictures = Object.fromEntries(
  ["light", "dark", "default", "override", "unused"].map((name) => [
    `p-${name}`,
    { name, type: "image/png" as const, w: 8, h: 8, bytes: 64 },
  ]),
);
const motion = (name: string) => ({ name, code: "export default () => {}" });
const screen = (id: string, children: unknown[], more: object = {}) =>
  ({
    id,
    name: id,
    w: 390,
    h: 844,
    x: 0,
    y: 0,
    root: { id: "root", type: "frame", children },
    ...more,
  }) as Screen;
/** A component of one layer. */
const alone = (name: string, layer: object) => ({
  name,
  root: { id: "root", type: "frame", children: [layer] },
});
const inner = (id: string, of: string, more: object = {}) => ({
  id,
  type: "instance",
  of,
  ...more,
});
const varied = checked({
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  breakpoints: { tablet: 768 },
  data: { plants: { few: [{ name: "Fern" }, { name: "Moss" }], one: [{ name: "Ivy" }] } },
  assets: {
    ...pictures,
    "f-own": { name: "Own", type: "font/woff2", w: 0, h: 0, bytes: 64, family: "Own" },
  },
  motions: { swirl: motion("Swirl"), rain: motion("Rain"), idle: motion("Idle") },
  components: {
    dot: alone("Dot", { id: "d", type: "image", src: "p-default", w: 8, h: 8 }),
    ring: alone("Ring", { id: "r", type: "canvas", motion: "swirl", w: 8, h: 8 }),
    card: {
      name: "Card",
      root: { id: "c", type: "frame", children: [inner("in", "dot")] },
      props: {
        // A property may have any name, those of an instance's own fields too.
        over: {
          kind: "variant",
          options: ["plain", "ringed"],
          default: "plain",
          deltas: { ringed: { add: [inner("more", "ring")] } },
        },
      },
    },
    spare: alone("Spare", { id: "s", type: "text", text: "Spare" }),
  },
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        screen("nested", [inner("a", "card", { props: { over: "ringed" } })]),
        screen("modes", [
          { id: "pic", type: "image", src: { light: "p-light", dark: "p-dark" }, w: 8, h: 8 },
        ]),
        screen("over", [inner("a", "dot", { over: { d: { src: "p-override" } } })]),
        screen("rows", [
          {
            id: "list",
            type: "frame",
            repeat: "plants",
            children: [{ id: "n", type: "text", text: "{data.name}" }],
          },
        ]),
        screen("sheet", [{ id: "t", type: "text", text: "Sheet" }], {
          under: { screen: "nested" },
          states: [
            { id: "swapped", name: "Swapped", delta: { add: [inner("b", "ring")] } },
            { id: "lifted", name: "Lifted", delta: {}, under: { screen: "modes" } },
          ],
        }),
      ],
    },
    { id: "p2", name: "More", screens: [screen("wide", [], { w: 768 })] },
  ],
});
const linked = () => {
  const { library, assets } = studioSnapshot();
  const result = applyLibraryLink(withButton(appFile()), "studio", library, assets);
  if (!result.ok) throw new Error(result.problem);
  return result.doc;
};

test.each([
  ["the sample", sprout],
  ["a file with sample rows", studio],
  ["a file with a linked library", linked],
  ["a file that uses parts every way it can", () => varied],
])("a still draws every screen, state and mode of %s as the whole design does", (_, file) => {
  const doc = file();
  for (const whole of allScreens(doc)) {
    const still = drawn(doc, whole.id);
    expect(shown(still)).toEqual(whole);
    for (const state of [undefined, ...(whole.states ?? []).map((item) => item.id)])
      for (const mode of doc.tokens.modes)
        expect(html(still, shown(still), state, mode)).toBe(html(doc, whole, state, mode));
  }
});

test("a still holds only what its screen uses, and every font", () => {
  const nested = drawn(varied, "nested");
  expect(nested.pages.flatMap((page) => page.screens.map(({ id }) => id))).toEqual(["nested"]);
  expect(Object.keys(nested.components ?? {})).toEqual(["dot", "ring", "card"]);
  expect(Object.keys(nested.motions ?? {})).toEqual(["swirl"]);
  expect(Object.keys(nested.assets ?? {})).toEqual(["p-default", "f-own"]);
  const beneath = drawn(varied, "sheet").pages[0]?.screens.map(({ id }) => id);
  expect(beneath).toEqual(["sheet", "nested", "modes"]);
  expect(Object.keys(drawn(linked(), "home").components ?? {})).toEqual([
    "studio.chip",
    "studio.button",
  ]);
});

test("a still of a screen the file doesn't have is its first screen's", () => {
  expect(shown(drawn(varied, "gone")).id).toBe("nested");
  expect(shown(drawn(varied)).id).toBe("nested");
  expect(drawn({ ...varied, pages: [] }).pages[0]?.screens).toEqual([]);
});

test("a still saved as if it were the design is refused", () => {
  const doc = sprout();
  const refused = (patch: Parts) => {
    const checked = checkFile(withPatch(doc, patch), { icon: isIcon });
    return checked.ok ? [] : checked.problems.map(({ message }) => message);
  };
  expect(refused(partsOf(doc))).toEqual([]);
  const still = stillOf(doc, "today").drawn;
  const none = ["Give a Screens file with format 2."];
  expect(refused(still)).toEqual(none);
  expect(refused(patchOf(doc, readParts(still)))).toEqual(none);
});
