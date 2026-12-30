// A card at rest gets a still: one screen's part of the design. It draws the same as the whole
// design does, and no save takes it for one.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { allScreens } from "../src/model/edit.js";
import {
  type FieldKind,
  type FieldSpec,
  fields,
  type NodeType,
  nodeTypes,
} from "../src/model/fields.js";
import { assetUrlIn } from "../src/model/files.js";
import { isIcon } from "../src/model/icons.js";
import { applyLibraryLink } from "../src/model/libraries.js";
import { type Parts, partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import { type Drawn, drawnFrom, stillOf } from "../src/model/still.js";
import type { Component, DesignFile, Screen, Token, TokenType } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { Art } from "../ui/art/Art.js";
import { checked, sprout, studio } from "./export-fixture.js";
import { appFile, studioSnapshot, withButton } from "./library-fixture.js";

const drawn = (doc: DesignFile, screen?: string): Drawn => readParts(stillOf(doc, screen).drawn);
const shown = (still: Drawn) => still.pages[0]?.screens[0] as Screen;
const html = (file: Drawn, screen: Screen, state?: string, mode = "light", width = screen.w) =>
  renderToStaticMarkup(
    createElement(Art, {
      file,
      screen,
      state,
      mode,
      width,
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
const alone = (name: string, layer: object) =>
  ({ name, root: { id: "root", type: "frame", children: [layer] } }) as Component;
const inner = (id: string, of: string, more: object = {}) => ({
  id,
  type: "instance" as const,
  of,
  ...more,
});
/** What each kind of layer needs to draw. A new kind has to be added here to compile. */
const layers: Record<NodeType, object> = {
  frame: { w: 40, h: 40 },
  text: { text: "Words" },
  icon: { icon: "plus" },
  image: { src: "p-default", w: 8, h: 8 },
  vector: { svg: '<path d="M0 0h8v8z"/>', viewBox: "0 0 8 8" },
  field: { placeholder: "Name" },
  progress: { value: "0.5" },
  dots: {},
  chart: { chart: "bar", series: [1, 2] },
  switch: { value: "true" },
  slider: { value: "0.5" },
  segmented: { labels: ["A", "B"], value: "A" },
  canvas: { motion: "idle", w: 8, h: 8 },
  instance: { of: "dot" },
};
/** A value for each kind of field, told from the plain look. A new kind has to be added here too. */
const values: Record<FieldKind, (spec: FieldSpec) => unknown> = {
  text: () => "1",
  bool: () => true,
  number: ({ min = 0, max = 2 }) => (min + max) / 2,
  dim: () => "{space.s}",
  size: () => "{space.s}",
  pad: () => ["{space.s}", 2],
  margin: () => "{space.s}",
  radius: () => "{space.s}",
  color: () => "{color.ink}",
  paint: () => ["linear-gradient(#fff, #000)", "{color.ink}"],
  shadow: () => "{shadow.card}",
  font: () => "{type.body}",
  family: () => "{family.own}",
  weight: () => "{weight.bold}",
  enum: ({ values }) => values?.at(-1),
  icon: () => "minus",
  asset: () => ({ light: "p-light", dark: "p-dark" }),
  svg: () => '<circle cx="4" cy="4" r="4"/>',
  viewBox: () => "0 0 4 4",
  safe: () => true,
  scroll: () => "end",
  at: () => ({ tablet: { opacity: 0.4 } }),
  runs: () => ["Wor", { text: "ds", fill: "{color.ink}", chip: "{color.ink}" }],
  series: () => [{ values: [3, 1], color: "{color.ink}" }],
  labels: () => ["C", "D"],
  motion: () => "pulse",
  params: () => ({ speed: 3 }),
};
/** The fields that name another part of the design, which their kind doesn't say. */
const named: Partial<Record<string, object>> = {
  of: { of: "ring" },
  repeat: { repeat: "plants", children: [{ id: "row", type: "text", text: "{data.name}" }] },
};
/** A screen for each field, with every kind of layer that takes it. */
const fieldScreens = Object.entries<FieldSpec>(fields).map(([name, spec]) =>
  screen(
    `field-${name}`,
    (spec.types ?? nodeTypes).map((type) => ({
      id: type,
      type,
      ...layers[type],
      ...(named[name] ?? {
        [name]: type === "canvas" && name === "motion" ? "rain" : values[spec.kind](spec),
      }),
    })),
  ),
);
const token = (type: TokenType, value: Token["value"]): Token => ({ type, value });
/** Every part a design may have: a new one has to be added here to compile. */
const every: Required<DesignFile> = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", modes: { light: "#123456", dark: "#abcdef" } },
      "space.s": token("dimension", 6),
      "shadow.card": token("shadow", "0 1px 2px #000"),
      "family.own": token("fontFamily", "Own"),
      "weight.bold": token("fontWeight", 700),
      "type.body": token("typography", { family: "{family.own}", size: 15 }),
    },
  },
  links: [{ from: { screen: "modes", layer: "pic" }, to: { screen: "over" } }],
  start: { screen: "modes" },
  brief: { goals: ["Draw everything"], decisions: [] },
  journeys: [{ id: "j", name: "Open", from: { screen: "modes" }, steps: [{ press: "pic" }] }],
  checks: [{ id: "c", says: "It shows", scope: { screen: "modes" }, expect: { reachable: true } }],
  libraries: {
    kit: {
      file: "kit-file",
      title: "Kit",
      rev: 1,
      tokens: { "color.kit": token("color", "#ff8800") },
      components: {
        tag: alone("Tag", { id: "k", type: "canvas", motion: "kit.glow", fill: "{color.kit}" }),
      },
      motions: { glow: motion("Glow") },
    },
  },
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
        screen("linked", [inner("a", "kit.tag")]),
        screen("wider", [
          { id: "pic", type: "image", w: 8, h: 8, at: { tablet: { src: "p-override" } } },
        ]),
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
    { id: "p2", name: "More", screens: [screen("wide", [], { w: 768 }), ...fieldScreens] },
  ],
};
const varied = checked(every);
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
  ["a file with every field of every layer, and each part named every way", () => varied],
])("a still draws every screen, state and mode of %s as the whole design does", (_, file) => {
  const doc = file();
  for (const whole of allScreens(doc)) {
    const still = drawn(doc, whole.id);
    expect(shown(still)).toEqual(whole);
    for (const state of [undefined, ...(whole.states ?? []).map((item) => item.id)])
      for (const mode of doc.tokens.modes)
        for (const width of [whole.w, 768])
          expect(html(still, shown(still), state, mode, width)).toBe(
            html(doc, whole, state, mode, width),
          );
  }
});

test("drawing reads nothing of a design that a still leaves out", () => {
  const read = new Set<string | symbol>();
  const watched = new Proxy(varied, {
    get: (doc, part, self) => {
      read.add(part);
      return Reflect.get(doc, part, self);
    },
  });
  for (const whole of allScreens(varied)) html(watched, whole);
  expect([...read].sort()).toEqual(["pages", ...drawnFrom].sort());
  // A library's parts travel among the still's own.
  const given = Object.keys(drawn(varied));
  expect(given.sort()).toEqual([...read].filter((part) => part !== "libraries").sort());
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
