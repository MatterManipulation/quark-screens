// A look's words when nothing was compared: cases by name, what they share once, problems with
// the cases that have them.
import { Call } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { lookWords } from "../src/look.js";
import { blankFile } from "../src/model/starters.js";
import type { DesignFile } from "../src/model/types.js";
import type { Core } from "../src/tools/core.js";
import { feedbackDescribe } from "../src/tools/feedback.js";
import { designLook } from "../src/tools/look.js";

const at = { screen: "a", mode: "light", size: "390×844", fonts: ["Inter"] };
const cut = "t: text is cut off";

describe("a look in words", () => {
  test("shared size and fonts once, each problem once with its cases", () => {
    const cases = [
      { ...at, problems: [cut] },
      { ...at, mode: "dark", problems: [cut, "u: contrast 2:1 (needs 4.5:1)"] },
      { ...at, state: "busy", fonts: ["Inter", "Roboto"] },
    ];
    expect(lookWords({ cases })).toEqual({
      cases: ["a light", "a dark", "a:busy light"],
      size: "390×844",
      fonts: ["Inter", "Roboto"],
      problems: [`${cut} (a light, a dark)`, "u: contrast 2:1 (needs 4.5:1) (a dark)"],
    });
  });

  test("a problem keeps its width where several are drawn, and every line of its words", () => {
    const wide = { ...at, size: "1280×844", problems: ["init failed\nat line 3"] };
    expect(lookWords({ cases: [at, wide] }).problems).toEqual([
      "init failed\nat line 3 (a light 1280×844)",
    ]);
  });

  test("sizes that differ stay with their cases, and nothing measured says so", () => {
    const words = lookWords({ cases: [at, { ...at, size: "1280×844" }] });
    expect(words).toMatchObject({
      cases: ["a light 390×844", "a light 1280×844"],
      problems: "none measured",
    });
    expect(words).not.toHaveProperty("size");
  });

  const tool = (doc: DesignFile, input: object = {}) => {
    const report = { cases: [{ ...at, screen: "screen-1" }] };
    const { look } = designLook({
      db: { assetsDir: "/tmp/none" },
      pictures: { draw: () => Effect.succeed({ png: new Uint8Array([137, 80, 78, 71]), report }) },
      resolve: () => Effect.succeed({ row: { id: "desk", rev: 1 } }),
      optionView: () => Effect.succeed({ doc }),
    } as unknown as Core);
    const call = { attach: () => Effect.void, agent: undefined };
    return Effect.runPromise(
      Effect.provideService(
        look({ file: "desk", ...input } as never) as Effect.Effect<unknown, unknown, Call>,
        Call,
        call as never,
      ),
    );
  };

  test("the tool answers in those words, and names pinned pictures only when there are any", async () => {
    const doc = blankFile("neutral");
    expect(await tool(doc)).toEqual({
      rev: 1,
      cases: ["screen-1 light"],
      size: "390×844",
      fonts: ["Inter"],
      problems: "none measured",
    });
    const [page] = doc.pages;
    const screens = page?.screens.map((screen) => ({ ...screen, ref: "p-1" })) ?? [];
    const pinned = { ...doc, pages: [{ ...page, screens }] } as unknown as DesignFile;
    expect(await tool(pinned)).toMatchObject({
      compared: expect.stringContaining("against: true"),
    });
    expect(await tool(pinned, { against: true })).toMatchObject({
      cases: [{ screen: "screen-1", mode: "light" }],
    });
  });
});

test("a call that resolves several notes says which", async () => {
  const library = new Map([["desk", { row: { id: "desk", title: "Desk" } }]]);
  const line = async (input: object) =>
    String(
      await Effect.runPromise(
        feedbackDescribe({ library } as unknown as Core)({ file: "desk", ...input } as never),
      ),
    );
  expect(await line({ resolve: [1, 2] })).toContain("Resolve notes 1, 2 on Desk");
  expect(await line({ resolve: 3 })).toContain("Resolve note 3 on Desk");
  expect(await line({ reopen: 4 })).toContain("Reopen note 4 on Desk");
});
