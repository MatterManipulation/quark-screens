import { describe, expect, test } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import { tokenUses, tokenValue } from "../src/model/tokens.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { layerUses } from "../ui/editor/tokens/model.js";

// Every place a token can be named: Default, a state's changes, a component's root, its
// variant changes, an instance's own fields and overrides, other tokens, shadows, gradients.
const studio = (): DesignFile => ({
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", modes: { light: "#1c1b18", dark: "#ecebe6" } },
      "color.paper": { type: "color", modes: { light: "#ffffff", dark: "#151513" } },
      "color.quiet": { type: "color", value: "{color.ink}" },
      "font.sans": { type: "fontFamily", value: "Inter" },
      "type.body": {
        type: "typography",
        value: { family: "{font.sans}", size: 15, weight: 400, leading: 1.5 },
      },
      "shadow.card": { type: "shadow", value: "0 2 8 0 {color.ink}" },
    },
  },
  components: {
    chip: {
      name: "Chip",
      root: {
        id: "root",
        type: "frame",
        fill: "{color.ink}",
        children: [{ id: "label", type: "text", text: "Mira", color: "{color.paper}" }],
      },
      props: {
        tone: {
          kind: "variant",
          options: ["rest", "loud"],
          default: "rest",
          deltas: { loud: { edit: [{ id: "label", delta: { set: { color: "{color.ink}" } } }] } },
        },
      },
    },
  },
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
            fill: "linear-gradient(180deg, {color.ink}, {color.paper})",
            shadow: "{shadow.card}",
            children: [
              // Words name a token as any field does: drawing resolves it.
              { id: "title", type: "text", text: "Say {color.ink}", color: "{color.ink}" },
              {
                id: "tag",
                type: "instance",
                of: "chip",
                stroke: "{color.ink}",
                props: { tone: "loud" },
                over: { label: { color: "{color.ink}" } },
              },
            ],
          },
          states: [
            {
              id: "quiet",
              name: "Quiet",
              delta: { edit: [{ id: "title", delta: { set: { color: "{color.ink}" } } }] },
            },
          ],
        },
      ],
    },
  ],
});

const rename = (doc: DesignFile, from: string, to: string) =>
  applyOps(doc, [{ op: "rename_token", from, to } as Op]);

describe("rename_token", () => {
  test("rewrites every reference", () => {
    const result = rename(studio(), "color.ink", "color.text");
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join("; "));
    expect(JSON.stringify(result.file)).not.toContain("color.ink");
    expect(Object.keys(result.file.tokens.set)[0]).toBe("color.text");
    expect(result.file.tokens.set["color.quiet"]?.value).toBe("{color.text}");
    expect(result.file.tokens.set["shadow.card"]?.value).toBe("0 2 8 0 {color.text}");
    const root = result.file.pages[0]?.screens[0]?.root;
    expect(root?.fill).toBe("linear-gradient(180deg, {color.text}, {color.paper})");
    expect(root?.children?.[0]).toMatchObject({ text: "Say {color.text}", color: "{color.text}" });
    expect(root?.children?.[1]).toMatchObject({
      stroke: "{color.text}",
      over: { label: { color: "{color.text}" } },
    });
    const chip = result.file.components?.chip;
    expect(chip?.root.fill).toBe("{color.text}");
    const tone = chip?.props?.tone;
    expect(tone?.kind === "variant" && tone.deltas?.loud).toEqual({
      edit: [{ id: "label", delta: { set: { color: "{color.text}" } } }],
    });
    expect(tokenValue(result.file.tokens, "color.quiet", "dark")).toBe("#ecebe6");
  });

  test("tells which screens and states changed", () => {
    const result = rename(studio(), "color.ink", "color.text");
    if (!result.ok) throw new Error("refused");
    expect(result.touched).toEqual(
      expect.arrayContaining([{ screen: "desk" }, { screen: "desk", state: "quiet" }]),
    );
  });

  test("renames inside a type style", () => {
    const result = rename(studio(), "font.sans", "font.body");
    if (!result.ok) throw new Error("refused");
    expect(result.file.tokens.set["type.body"]?.value).toMatchObject({ family: "{font.body}" });
  });

  test("leaves no use behind, across expanded instances too", () => {
    const result = rename(studio(), "color.ink", "color.text");
    if (!result.ok) throw new Error("refused");
    expect(layerUses(result.file).get("color.ink")).toBeUndefined();
    const roots = result.file.pages[0]?.screens.map((s) => ({ screen: s.id, root: s.root })) ?? [];
    expect(tokenUses(roots).has("color.ink")).toBe(false);
  });

  test("refuses a name that is taken, a missing token, and a bad name", () => {
    expect(rename(studio(), "color.ink", "color.paper").ok).toBe(false);
    expect(rename(studio(), "color.nope", "color.text").ok).toBe(false);
    expect(rename(studio(), "color.ink", "Color Ink").ok).toBe(false);
  });

  test("all or nothing: a later failing op keeps the file as it was", () => {
    const doc = studio();
    const result = applyOps(doc, [
      { op: "rename_token", from: "color.ink", to: "color.text" } as Op,
      { op: "remove", screen: "desk", layers: ["nobody"] },
    ]);
    expect(result.ok).toBe(false);
    expect(doc.tokens.set["color.ink"]).toBeDefined();
  });

  test("an op with a missing part is refused by its shape", () => {
    const result = applyOps(studio(), [{ op: "rename_token", from: "color.ink" } as unknown as Op]);
    expect(result.ok).toBe(false);
  });
});

describe("the token panel's use count", () => {
  test("counts a token an instance's override or a variant alone uses", () => {
    const doc = studio();
    const set = (fill: string): DesignFile => ({
      ...doc,
      components: {
        chip: {
          name: "Chip",
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "label", type: "text", text: "Tomas" }],
          },
          props: {
            tone: {
              kind: "variant",
              options: ["rest", "loud"],
              default: "rest",
              deltas: { loud: { set: { fill } } },
            },
          },
        },
      },
    });
    // color.quiet is used by no layer, until a variant sets it: on the component, and on
    // the screen's instance, which shows that variant.
    expect(layerUses(doc).get("color.quiet")).toBeUndefined();
    expect(layerUses(set("{color.quiet}")).get("color.quiet")).toBe(2);
    // The instance's override is counted on the layer it draws (at rest, its label is paper).
    const ink = (file: DesignFile) => layerUses(file).get("color.ink") ?? 0;
    const withTag = (over: NonNullable<Node["over"]>): DesignFile => {
      const bare = studio();
      return {
        ...bare,
        pages: bare.pages.map((page) => ({
          ...page,
          screens: page.screens.map((screen) => ({
            ...screen,
            root: {
              ...screen.root,
              children: screen.root.children?.map((child) =>
                child.id === "tag" ? { ...child, props: {}, over } : child,
              ),
            },
          })),
        })),
      };
    };
    expect(ink(withTag({ label: { color: "{color.ink}" } }))).toBe(ink(withTag({})) + 1);
  });
});
