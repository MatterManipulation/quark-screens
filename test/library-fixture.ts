// An invented design system ("Studio kit") and a file that links it, for the library tests.
import { assetId } from "../src/assets.js";
import { type LibrarySnapshot, type LinkSource, snapshotLibrary } from "../src/model/libraries.js";
import type { Component, DesignFile } from "../src/model/types.js";
import { checked } from "./export-fixture.js";

/** A PNG header Screens reads the size from (w × h). */
export function png(w: number, h: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  bytes[40] = seed;
  return bytes;
}

export const mark = png(24, 24, 7);
export const markId = assetId(mark);

const chip: Component = {
  name: "Icon chip",
  root: {
    id: "root",
    type: "frame",
    pad: 4,
    radius: "{radius.button}",
    children: [{ id: "glyph", type: "icon", icon: "plus", size: 16, color: "{color.on-brand}" }],
  },
};

const button: Component = {
  name: "Button",
  root: {
    id: "root",
    type: "frame",
    dir: "row",
    gap: 8,
    pad: [0, 16],
    h: 44,
    fill: "{color.brand}",
    radius: "{radius.button}",
    children: [
      { id: "chip", type: "instance", of: "chip" },
      { id: "label", type: "text", text: "Go", color: "{color.on-brand}" },
    ],
  },
  props: {
    label: { kind: "text", layer: "label", default: "Go" },
    state: {
      kind: "variant",
      options: ["rest", "pressed"],
      default: "rest",
      deltas: { pressed: { set: { opacity: 0.8 } } },
    },
  },
};

const badge: Component = {
  name: "Badge",
  root: {
    id: "root",
    type: "frame",
    children: [{ id: "logo", type: "image", src: markId, w: 24, h: 24 }],
  },
};

/** The design system file: tokens, three components (button draws chip), one picture. */
export const studioKit = (): DesignFile =>
  checked({
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.brand": { type: "color", modes: { light: "#3355ff", dark: "#6688ff" } },
        "color.on-brand": { type: "color", value: "#ffffff" },
        "radius.button": { type: "dimension", value: 8 },
      },
    },
    assets: {
      [markId]: { name: "Mark.png", type: "image/png", w: 24, h: 24, bytes: 64, alias: "mark" },
    },
    components: { chip, button, badge },
    pages: [
      {
        id: "p1",
        name: "Sheet",
        screens: [
          {
            id: "sheet",
            name: "Sheet",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: { id: "root", type: "frame", children: [] },
          },
        ],
      },
    ],
  });

/** An app file before it links anything: its own text colour and ground. */
export const appFile = (): DesignFile =>
  checked({
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.text": { type: "color", modes: { light: "#111111", dark: "#eeeeee" } },
        "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#000000" } },
      },
    },
    pages: [
      {
        id: "p1",
        name: "Flows",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              fill: "{color.ground}",
              children: [{ id: "hello", type: "text", text: "Hi Mira", color: "{color.text}" }],
            },
          },
          {
            id: "settings",
            name: "Settings",
            w: 390,
            h: 844,
            x: 500,
            y: 0,
            root: { id: "root", type: "frame", children: [] },
          },
        ],
      },
    ],
  });

export const kitMeta = { file: "kit-file", title: "Studio kit", rev: 4, note: "Buttons" };

/** A snapshot that must have been taken. */
export function taken(source: LinkSource): LibrarySnapshot {
  if ("refused" in source) throw new Error(source.refused);
  return source;
}

/** The snapshot of Studio kit as `studio`. */
export const studioSnapshot = (doc = studioKit(), rev = 4) =>
  taken(snapshotLibrary(doc, { ...kitMeta, rev }, "studio"));

/** Home with a Save button and a brand-coloured line, through the linked kit. */
export const withButton = (doc: DesignFile): DesignFile => ({
  ...doc,
  pages: doc.pages.map((page) => ({
    ...page,
    screens: page.screens.map((screen) =>
      screen.id === "home"
        ? {
            ...screen,
            root: {
              ...screen.root,
              children: [
                ...(screen.root.children ?? []),
                {
                  id: "save",
                  type: "instance",
                  of: "studio.button",
                  props: { label: "Save", state: "pressed" },
                },
                { id: "accent", type: "text", text: "New", color: "{color.brand}" },
              ],
            },
          }
        : screen,
    ),
  })),
});
