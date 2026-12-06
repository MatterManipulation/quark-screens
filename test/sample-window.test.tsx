// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Art } from "../ui/art/Art.js";
import { pickOps, sampleRows } from "../ui/editor/inspector/samples.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const start: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  data: {
    plants: {
      none: [],
      one: [{ name: "Fern" }],
      many: [{ name: "Fern" }, { name: "Basil" }, { name: "Mint" }],
    },
  },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: [
        {
          id: "desk",
          name: "Studio desk",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          data: { plants: "many" },
          states: [{ id: "quiet", name: "Quiet", delta: {} }],
          root: {
            id: "root",
            type: "frame",
            children: [
              {
                id: "list",
                type: "frame",
                repeat: "plants",
                children: [{ id: "row", type: "text", text: "{data.name}" }],
              },
            ],
          },
        },
      ],
    },
  ],
  links: [{ from: { screen: "desk", layer: "row" }, to: null }],
};

const desk = (file: DesignFile) => screenById(file, "desk") as Screen;
function edited(file: DesignFile, ops: readonly Op[]): DesignFile {
  const result = applyOps(file, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
}

describe("the screen panel's sample data rows", () => {
  test("one row per data set the screen repeats, showing its pick with row counts", () => {
    const [row] = sampleRows(start, desk(start));
    expect(row).toMatchObject({ set: "plants", label: "Plants", value: "many", own: false });
    expect(row?.options.map((o) => o.description)).toEqual(["No rows", "1 row", "3 rows"]);
  });

  test("in Default a pick changes the screen's; in a state it is the state's own", () => {
    const one = edited(start, pickOps(start, desk(start), undefined, "plants", "one"));
    expect(desk(one).data).toEqual({ plants: "one" });
    const quiet = edited(start, pickOps(start, desk(start), "quiet", "plants", "none"));
    expect(desk(quiet).data).toEqual({ plants: "many" });
    expect(sampleRows(quiet, desk(quiet), "quiet")[0]).toMatchObject({ value: "none", own: true });
  });

  test("picking the screen's own sample in a state clears the state's pick", () => {
    const quiet = edited(start, pickOps(start, desk(start), "quiet", "plants", "none"));
    const back = edited(quiet, pickOps(quiet, desk(quiet), "quiet", "plants", "many"));
    expect(desk(back).states?.[0]?.data).toBeUndefined();
  });

  test("a screen with no repeat has no rows", () => {
    const plain = { ...desk(start), root: { id: "root", type: "frame" as const } };
    expect(sampleRows(start, plain)).toEqual([]);
  });
});

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

test("the artwork draws a row per sample row, each pressing as the repeated layer", () => {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  const pressed: string[] = [];
  act(() => {
    createRoot(target).render(
      <Art
        file={start}
        screen={desk(start)}
        mode="light"
        assetUrl={() => undefined}
        play={{
          pressable: new Set(["row"]),
          onPress: (id) => pressed.push(id),
          values: {},
          onType: () => undefined,
        }}
      />,
    );
  });
  const rows = [...target.querySelectorAll<HTMLElement>("[data-layer^='row']")];
  expect(rows.map((row) => [row.dataset.layer, row.textContent])).toEqual([
    ["row", "Fern"],
    ["row#2", "Basil"],
    ["row#3", "Mint"],
  ]);
  act(() => rows[2]?.click());
  expect(pressed).toEqual(["row"]);
});
