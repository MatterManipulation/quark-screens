import { expect, test } from "vitest";
import { isIcon } from "../src/model/icons.js";
import { checkFile } from "../src/model/validate.js";
import sample from "../src/sample.json" with { type: "json" };

test("the bundled sample passes every check, its states and icons included", () => {
  const result = checkFile(sample, { icon: isIcon });
  expect(result.ok ? [] : result.problems).toEqual([]);
});

test("the bundled sample is Sprout: five phone screens from Welcome, light and dark", () => {
  const screens = sample.pages.flatMap((page) => page.screens.map((screen) => screen.name));
  expect(screens).toEqual(["Welcome", "Today", "Plant", "Add a plant", "Done"]);
  expect(sample.start).toEqual({ screen: "welcome" });
  expect(sample.tokens.modes).toEqual(["light", "dark"]);
});

test("every starter's tokens resolve in every mode", async () => {
  const { starterNames, starters } = await import("../src/model/starters.js");
  for (const name of starterNames) {
    const result = checkFile({
      format: 2,
      tokens: starters[name].tokens,
      links: [],
      pages: [
        {
          id: "main",
          name: "Main",
          screens: [
            { id: "s", name: "S", w: 390, h: 844, x: 0, y: 0, root: { id: "root", type: "frame" } },
          ],
        },
      ],
    });
    expect(result.ok ? [] : result.problems).toEqual([]);
  }
});
