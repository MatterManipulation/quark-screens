// Compare's checklist and the clash choice, without a window: what each side shows, and
// which unchecked parts come along with the chosen ones.
import { describe, expect, test } from "vitest";
import { linkKey } from "../src/model/merge.js";
import type { DesignFile } from "../src/model/types.js";
import type { PartWire } from "../src/service.js";
import { broughtBy, partSide, splitPart } from "../ui/editor/keep/values.js";

const doc: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", modes: { light: "#1e1e2e", dark: "#cdd6f4" } },
      "color.text": { type: "color", value: "{color.ink}" },
      "space.m": { type: "dimension", value: 16 },
    },
  },
  components: { dock: { name: "Dock", root: { id: "root", type: "frame" } } },
  links: [{ from: { screen: "home", layer: "go" }, to: { screen: "home" } }],
  pages: [
    {
      id: "p1",
      name: "Pairing",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame" },
        },
      ],
    },
  ],
};

const part = (id: string, name: string, needs: string[] = []): PartWire => ({
  id,
  kind: splitPart(id).kind === "token" ? "token" : "screen",
  name,
  change: "changed",
  needs,
});

describe("a part's side", () => {
  test("a colour token shows its swatch, its mode and hex, and alias", () => {
    expect(partSide(doc, "token:color.text", "dark")).toEqual({
      kind: "color",
      paint: "#cdd6f4",
      words: "dark CDD6F4",
      via: "ink",
    });
    expect(partSide(doc, "token:space.m", "light")).toEqual({ kind: "words", words: "16 px" });
    expect(partSide(doc, "token:color.gone", "light")).toEqual({
      kind: "none",
      words: "Not there",
    });
  });

  test("screens and components draw small; links say where they go", () => {
    expect(partSide(doc, "screen:home", "light")).toMatchObject({ kind: "screen" });
    const dock = partSide(doc, "component:dock", "light");
    expect(dock.kind === "screen" && dock.screen.root.children?.[0]).toMatchObject({
      type: "instance",
      of: "dock",
    });
    const link = doc.links?.[0];
    if (!link) throw new Error("no link");
    expect(partSide(doc, `link:${linkKey(link)}`, "light")).toEqual({
      kind: "words",
      words: "Goes to Home",
    });
  });
});

describe("comes with", () => {
  test("an unchecked part a chosen one needs names what brings it, through needs of needs", () => {
    const parts = [
      part("screen:failed", "Pairing failed", ["token:color.retry"]),
      part("token:color.retry", "color.retry", ["token:color.green"]),
      part("token:color.green", "color.green"),
      part("token:color.spare", "color.spare"),
    ];
    const brought = broughtBy(parts, new Set(["screen:failed"]));
    expect([...brought.entries()]).toEqual([
      ["token:color.retry", ["Pairing failed"]],
      ["token:color.green", ["Pairing failed"]],
    ]);
    expect(broughtBy(parts, new Set(parts.map((p) => p.id))).size).toBe(0);
  });
});
