// A small invented file for the export tests: a repeat over sample rows, a field, a pressed
// card, working dots, a token that differs by mode in size, and a state that reorders.

import { isIcon } from "../src/model/icons.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import sample from "../src/sample.json" with { type: "json" };

export function checked(raw: unknown): DesignFile {
  const result = checkFile(raw, { icon: isIcon });
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
  return result.value;
}

export const sprout = (): DesignFile => checked(sample);

export const studio = (): DesignFile =>
  checked({
    format: 2,
    tokens: {
      modes: ["light", "dark"],
      set: {
        "color.text": { type: "color", modes: { light: "#1d1d1b", dark: "#eeeeea" } },
        "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#121212" } },
        "color.accent": { type: "color", value: "{color.text}" },
        "space.md": { type: "dimension", value: 16 },
        "space.gap": { type: "dimension", modes: { light: 8, dark: 12 } },
        "type.body": {
          type: "typography",
          value: { family: "Inter", size: 15, weight: 400, leading: 1.4 },
        },
        "shadow.card": { type: "shadow", value: "0 2 8 0 rgba(0,0,0,0.2)" },
      },
    },
    start: { screen: "desk" },
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [
          {
            id: "desk",
            name: "Studio desk",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              fill: "{color.ground}",
              pad: "{space.md}",
              gap: "{space.gap}",
              children: [
                { id: "title", type: "text", text: "Plants", font: "{type.body}" },
                {
                  id: "rows",
                  type: "frame",
                  repeat: "plants",
                  children: [
                    {
                      id: "row",
                      type: "frame",
                      dir: "row",
                      shadow: "{shadow.card}",
                      children: [{ id: "row-name", type: "text", text: "Water {data.name}" }],
                    },
                  ],
                },
                { id: "name", type: "field", placeholder: "Name", remember: "plant" },
                {
                  id: "save",
                  type: "frame",
                  fill: "{color.accent}",
                  children: [{ id: "save-text", type: "text", text: "Save" }],
                },
                { id: "busy", type: "dots", hidden: true },
              ],
            },
            data: { plants: "many" },
            states: [
              {
                id: "saving",
                name: "Saving",
                delta: {
                  order: ["save", "title", "rows", "name", "busy"],
                  edit: [
                    { id: "save-text", delta: { set: { text: "Saving…" } } },
                    { id: "busy", delta: { set: { hidden: false } } },
                    { id: "save", delta: { set: { fill: null, stroke: "{color.text}" } } },
                  ],
                },
                data: { plants: "none" },
              },
            ],
          },
        ],
      },
    ],
    links: [
      { from: { screen: "desk", layer: "save" }, to: { screen: "desk", state: "saving" } },
      { from: { screen: "desk", layer: "row" }, label: "Open the plant", to: null },
      {
        from: { screen: "desk", state: "saving" },
        on: "event",
        event: "Saved",
        to: { screen: "desk" },
      },
    ],
    data: { plants: { many: [{ name: "Fern" }, { name: "Mira's ivy" }], none: [] } },
  });
