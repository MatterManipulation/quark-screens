import { describe, expect, it } from "vitest";
import { journeyTest } from "../src/model/journey-tests.js";
import type { Journey } from "../src/model/types.js";
import { Design } from "../src/service.js";
import { sprout } from "./export-fixture.js";

describe("journeys as tests", () => {
  it("presses a field with Enter, as a form sends, and anything else with a click", () => {
    const journey: Journey = {
      id: "add-a-plant",
      name: "Add a plant",
      from: { screen: "add" },
      steps: [
        { type: "Mira's fern", into: "name" },
        { press: "name" },
        { expect: { screen: "add", state: "typed" } },
        { press: "save" },
        { expect: { screen: "done", state: "added" } },
      ],
    };
    const text = journeyTest(sprout(), journey);
    expect(text).toContain('getByTestId("name").press("Enter");');
    expect(text).not.toContain('getByTestId("name").click();');
    expect(text).toContain('[data-state=\\"typed\\"]").getByTestId("save").click();');
  });
});

describe("the export tool", () => {
  it("needs the person's allowed action, and still confirms each export", () => {
    type Spec = { readonly permission?: string; readonly tool?: { readonly asks?: boolean } };
    const member = (Design as unknown as Record<string, { readonly spec?: Spec }>).export;
    expect(member?.spec?.permission).toBe("export");
    expect(member?.spec?.tool?.asks).toBe(true);
  });
});

describe("the packet's readme for an implementer", () => {
  it("ways from many states of one screen read as one line", async () => {
    const { groupedWays } = await import("../src/export/readme.js");
    const ways = ["Welcome · Default", "Welcome · probing", "Welcome · checking"].map(
      (from) => `${from} → Welcome · pair-return`,
    );
    expect(groupedWays([...ways, "Scanner · Default → Reaching · Default"])).toEqual([
      "from any of 3 Welcome states → Welcome · pair-return",
      "Scanner · Default → Reaching · Default",
    ]);
  });
});

describe("design pictures", () => {
  it("pictures every screen's Default in each mode before any state", async () => {
    const { designCases } = await import("../src/export/packet.js");
    const doc = sprout();
    const cases = designCases(doc);
    const modes = doc.tokens.modes.length;
    const firstStates = cases.findIndex((item) => item.state !== undefined);
    expect(firstStates === -1 ? cases.length : firstStates).toBe(
      Math.min(cases.length, modes * doc.pages.flatMap((page) => page.screens).length),
    );
    expect(designCases(doc, 2)).toHaveLength(Math.min(2, cases.length));
  });

  it("pictures a screen fixed to one mode once per state, in that mode", async () => {
    const { designCases } = await import("../src/export/packet.js");
    const doc = sprout();
    const [page, ...rest] = doc.pages;
    if (!page) throw new Error("no page");
    const [screen, ...others] = page.screens;
    if (!screen) throw new Error("no screen");
    const fixed = {
      ...doc,
      pages: [{ ...page, screens: [{ ...screen, mode: "dark" }, ...others] }, ...rest],
    };
    const mine = designCases(fixed, 1000).filter((item) => item.screen === screen.id);
    expect(new Set(mine.map((item) => item.mode))).toEqual(new Set(["dark"]));
    expect(mine).toHaveLength(1 + (screen.states?.length ?? 0));
  });
});

describe("names in generated comments", () => {
  it("keeps a pasted name on one line and can't end the comment", async () => {
    const { commentText } = await import("../src/export/names.js");
    expect(commentText("Mira's\nplants */ alert(1)")).toBe("Mira's plants * / alert(1)");
  });
});
