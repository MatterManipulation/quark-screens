import { describe, expect, it } from "vitest";
import { sniff } from "../src/assets.js";
import { fileName } from "../src/export/names.js";
import { plainBytes, stillPlan, withExtension } from "../src/export/still.js";
import type { Screen } from "../src/model/types.js";
import { insideRows, stillSize } from "../ui/editor/export/inside.js";
import { versionChoices } from "../ui/editor/versions/words.js";
import { sprout } from "./export-fixture.js";

describe("stills", () => {
  it("plans one case of one screen, named for the save", () => {
    const plan = stillPlan(sprout(), "Sprout", {
      screen: "today",
      state: "failed",
      mode: "dark",
      scale: 2,
      format: "webp",
    });
    if (plan.gone !== undefined) throw new Error("gone");
    expect(plan.case).toEqual({ screen: "today", state: "failed", mode: "dark" });
    expect(plan.name).toBe("Sprout · Today · Failed · dark@2x.webp");
    expect(plan.file.pages[0]?.screens.map((screen) => screen.id)).toEqual(["today"]);
    const start = stillPlan(sprout(), "Sprout", { scale: 1 });
    expect(start.gone === undefined && start.name).toBe("Sprout · Welcome.png");
  });

  it("names a screen or state that isn't there", () => {
    expect(stillPlan(sprout(), "Sprout", { screen: "garden" })).toEqual({
      gone: "screen",
      name: "garden",
    });
    expect(stillPlan(sprout(), "Sprout", { screen: "today", state: "flooded" })).toEqual({
      gone: "state",
      name: "flooded",
    });
    expect(stillPlan(sprout(), "Sprout", { state: "all" }).gone).toBe("state");
  });

  it("reads a PNG's and a WebP's size from the file", () => {
    const png = Buffer.alloc(33);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.write("IHDR", 12, "latin1");
    png.writeUInt32BE(780, 16);
    png.writeUInt32BE(1688, 20);
    expect(sniff(png)).toMatchObject({ type: "image/png", w: 780, h: 1688 });
    const webp = Buffer.alloc(30);
    webp.write("RIFF", 0, "latin1");
    webp.write("WEBPVP8L", 8, "latin1");
    webp[20] = 0x2f;
    // 14-bit width and height minus one, packed little-endian after the signature byte.
    webp.writeUInt32LE((390 - 1) | ((844 - 1) << 14), 21);
    expect(sniff(webp)).toMatchObject({ type: "image/webp", w: 390, h: 844 });
  });

  it("says sizes plainly and keeps the format's extension", () => {
    expect(plainBytes(900)).toBe("900 bytes");
    expect(plainBytes(412 * 1024)).toBe("412 KB");
    expect(plainBytes(1.6 * 1024 * 1024)).toBe("1.6 MB");
    expect(withExtension("/home/mira/Welcome", "webp")).toBe("/home/mira/Welcome.webp");
    expect(withExtension("/home/mira/Welcome.PNG", "png")).toBe("/home/mira/Welcome.PNG");
    expect(fileName("Plants: a/b <draft>")).toBe("Plants a b draft");
  });
});

describe("Export panel", () => {
  it("says what a packet holds and how big a still is", () => {
    const rows = insideRows(sprout()).map((row) => row.name);
    expect(rows).toEqual(["README.md", "app/", "tokens/", "assets/", "spec.json"]);
    expect(insideRows(sprout())[2]?.holds).toBe("Tokens for CSS, Android and iOS, light and dark");
    expect(stillSize({ w: 390, h: 844 }, 2)).toBe("780 × 1688 px");
    // A picture pinned only as a reference isn't in the packet; one a layer draws is.
    const asset = { name: "Mira.png", type: "image/png", w: 4, h: 4, bytes: 9 } as const;
    const pinned = { ...sprout(), assets: { "p-1": asset } };
    expect(insideRows(pinned)[3]?.holds).toBe("Fonts");
    const drawn = {
      ...pinned,
      pages: [
        {
          id: "x",
          name: "X",
          screens: [
            {
              ...(sprout().pages[0]?.screens[0] as Screen),
              root: { id: "r", type: "image", src: "p-1" },
            },
          ],
        },
      ],
    };
    expect(insideRows(drawn as never)[3]?.holds).toBe("Pictures and fonts");
    expect(stillSize({ w: 1440, h: "hug" }, 1)).toBe("1440 px wide");
  });

  it("offers the current file first, then each saved Version once, in Versions' words", () => {
    const at = Date.UTC(2026, 11, 5);
    expect(
      versionChoices(7, [
        { rev: 7, at, kind: "person", by: { name: "You" }, note: "Saved version" },
        { rev: 5, at, kind: "keep", by: { name: "Fixer agent" }, note: "Retry goes home" },
        { rev: 4, at, kind: "person", by: { name: "You" }, note: "Before the fix" },
      ]),
    ).toEqual([
      { value: "7", label: "Version 7 · As it is now" },
      {
        value: "5",
        label: "Version 5 · Kept, Fixer agent's change",
        description: "Retry goes home",
      },
      { value: "4", label: "Version 4 · Before the fix" },
    ]);
  });
});
