// Inspect: each value with its token chain, its source and the CSS it draws.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { screenById } from "../src/model/edit.js";
import { partsOf } from "../src/model/parts.js";
import {
  className,
  cssText,
  layerSpec,
  specAnswer,
  specLine,
  tokensCss,
} from "../src/model/spec.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import { Design, Library } from "../src/service.js";

const file: DesignFile = {
  format: 2,
  breakpoints: { desk: 1024 },
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", modes: { light: "#1e1e2e", dark: "#cdd6f4" } },
      "color.text": { type: "color", value: "{color.ink}" },
      "color.accent": { type: "color", modes: { light: "#3759a8", dark: "#89b4fa" } },
      "color.danger": { type: "color", value: "#d20f39" },
      "space.m": { type: "dimension", value: 16 },
    },
  },
  components: {
    dock: {
      name: "Dock",
      root: {
        id: "root",
        type: "frame",
        dir: "row",
        children: [{ id: "label", type: "text", text: "Home" }],
      },
      props: { title: { kind: "text", layer: "label", default: "Home" } },
    },
  },
  pages: [
    {
      id: "p1",
      name: "Pairing",
      screens: [
        {
          id: "pair",
          name: "Pair",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          widths: [390, 1280],
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "headline", type: "text", text: "Pair Studio desk", size: 20 },
              {
                id: "card",
                type: "frame",
                fill: "{color.accent}",
                pad: "{space.m}",
                gap: 8,
                at: { desk: { gap: 24 } },
              },
              {
                id: "dock",
                type: "instance",
                of: "dock",
                props: { title: "Mira" },
                over: { label: { color: "{color.accent}" } },
              },
            ],
          },
          states: [
            {
              id: "failed",
              name: "Failed",
              delta: { edit: [{ id: "card", delta: { set: { fill: "{color.danger}" } } }] },
            },
          ],
        },
      ],
    },
  ],
};
const pair = screenById(file, "pair") as Screen;
const fieldIn = (spec: ReturnType<typeof layerSpec>, field: string) =>
  spec?.values.find((value) => value.field === field);

describe("layer spec", () => {
  test("words take the text colour through its alias chain, per mode", () => {
    const light = layerSpec(file, pair, { layer: "headline", mode: "light" });
    const color = fieldIn(light, "color");
    expect(color).toMatchObject({
      value: "{color.text}",
      chain: ["color.text", "color.ink"],
      resolved: "#1e1e2e",
      from: "words' default",
    });
    expect(color && specLine(color)).toBe("{color.text} → color.ink → #1e1e2e");
    const dark = layerSpec(file, pair, { layer: "headline", mode: "dark" });
    expect(fieldIn(dark, "color")?.resolved).toBe("#cdd6f4");
    expect(light?.tokens).toEqual(["color.text", "color.ink"]);
  });

  test("a value a state or a width changes says so", () => {
    const failed = layerSpec(file, pair, { layer: "card", mode: "light", state: "failed" });
    expect(fieldIn(failed, "fill")).toMatchObject({
      value: "{color.danger}",
      resolved: "#d20f39",
      from: "state Failed",
    });
    expect(fieldIn(failed, "gap")?.from).toBe("layer");
    expect(failed?.states).toEqual(["Failed"]);
    const wide = layerSpec(file, pair, { layer: "card", mode: "light", width: 1280 });
    expect(fieldIn(wide, "gap")).toMatchObject({ value: 24, from: "width desk" });
  });

  test("an instance shows its component and props; an inner layer its override and prop", () => {
    const dock = layerSpec(file, pair, { layer: "dock", mode: "light" });
    expect(dock?.component).toEqual({ id: "dock", name: "Dock" });
    expect(dock?.props).toEqual({ title: "Mira" });
    expect(fieldIn(dock, "dir")?.from).toBe("component Dock");
    const label = layerSpec(file, pair, { layer: "dock/label", mode: "light" });
    expect(fieldIn(label, "color")?.from).toBe("override");
    expect(fieldIn(label, "text")).toMatchObject({ value: "Mira", from: "prop title" });
    expect(layerSpec(file, pair, { layer: "nowhere", mode: "light" })).toBeUndefined();
  });

  test("Copy CSS is the resolved style as plain CSS; Copy tokens names each as a variable", () => {
    const card = layerSpec(file, pair, { layer: "card", mode: "dark" });
    if (!card) throw new Error("no card");
    const css = cssText(card.css, className(card.layer));
    expect(css).toMatch(/^\.card \{\n/);
    expect(css).toContain("  background: #89b4fa;");
    expect(css).toContain("  padding: 16px;");
    expect(css).toContain("  flex-direction: column;");
    const headline = layerSpec(file, pair, { layer: "headline", mode: "light" });
    expect(cssText(headline?.css ?? {}, "headline")).toContain("  font-size: 20px;");
    expect(className("dock/label")).toBe("dock-label");
    expect(tokensCss(file, ["color.text", "color.ink", "space.m"], "dark")).toBe(
      ":root {\n  --color-ink: #cdd6f4;\n  --color-text: var(--color-ink);\n  --space-m: 16px;\n}",
    );
  });

  test("the agent's spec is one line per value across modes, with its source", () => {
    const answer = specAnswer(file, pair, { layer: "card", state: "failed" });
    expect(answer).toMatchObject({
      layer: "card",
      type: "frame",
      states: ["Failed"],
      values: {
        fill: "{color.danger} → #d20f39 · state Failed",
        pad: "{space.m} → 16",
        gap: "8",
      },
    });
    const headline = specAnswer(file, pair, { layer: "headline" });
    expect((headline?.values as Record<string, string> | undefined)?.color).toBe(
      "{color.text} → color.ink → #1e1e2e light, #cdd6f4 dark · words' default",
    );
    expect(String(headline?.css)).toContain("font-size: 20px;");
  });
});

describe("read spec and Ready through the quark", () => {
  test(
    "the agent reads a layer's spec and sees a screen the person marked Ready",
    () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
            const made = (yield* quark.call(Design.create, { title: "Studio desk" })) as {
              file: string;
            };
            const opened = yield* quark.call(Library.wholeFile, { file: made.file });
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: opened.rev,
              patch: partsOf(file),
            });
            const saved = yield* quark.call(Library.wholeFile, { file: made.file });
            const ready: DesignFile = {
              ...file,
              pages: file.pages.map((page) => ({
                ...page,
                screens: page.screens.map((screen) => ({ ...screen, ready: true as const })),
              })),
            };
            yield* quark.call(Library.savePatch, {
              file: made.file,
              base: saved.rev,
              patch: partsOf(ready),
            });
            const parse = (value: unknown) =>
              (typeof value === "string" ? JSON.parse(value) : value) as Record<string, unknown>;
            const spec = parse(
              yield* quark.agent.call(Design.read, {
                file: made.file,
                screen: "pair",
                layer: "card",
                spec: true,
              }),
            );
            expect(spec).toMatchObject({ screen: "pair", ready: true, layer: "card" });
            expect((spec.values as Record<string, string>).fill).toBe(
              "{color.accent} → #3759a8 light, #89b4fa dark",
            );
            const tree = parse(
              yield* quark.agent.call(Design.read, { file: made.file, screen: "pair", depth: 1 }),
            );
            expect(tree.screen).toMatchObject({ id: "pair", ready: true });
            const gone = yield* Effect.flip(
              quark.agent.call(Design.read, {
                file: made.file,
                screen: "pair",
                layer: "nope",
                spec: true,
              }),
            );
            expect(gone).toMatchObject({ code: "SCREENS_LAYER_GONE" });
          }),
        ),
      ),
    90_000,
  );
});
