import { describe, expect, test } from "vitest";
import { freeName, freshCopies, screenLayerIds } from "../src/model/duplicate.js";
import { applyOps, type Op, screenById } from "../src/model/edit.js";
import { findNode, findParent, stateTree } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import {
  copyLayers,
  copyStyle,
  pasteOps,
  pastePlace,
  pasteStyleOps,
  textPasteOps,
} from "../ui/editor/clipboard/clip.js";
import { insertOps, insertPlace, newLayer, unwrapOps, wrapOps } from "../ui/editor/layer-acts.js";

const card = (id: string, words: string): Node => ({
  id,
  type: "frame",
  fill: "{color.card}",
  pad: 16,
  children: [{ id: `${id}-title`, type: "text", text: words, color: "{color.text}" }],
});

const file = (): DesignFile => ({
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ink": { type: "color", modes: { light: "#111111", dark: "#eeeeee" } },
      "color.text": { type: "color", value: "{color.ink}" },
      "color.card": { type: "color", modes: { light: "#ffffff", dark: "#222222" } },
    },
  },
  pages: [
    {
      id: "p1",
      name: "Desk",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 1440,
          h: "hug",
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "hero", type: "text", text: "Fix it yourself." },
              {
                id: "cards",
                type: "frame",
                dir: "row",
                gap: 24,
                children: [card("card", "Repairs"), card("card-2", "Classes")],
              },
            ],
          },
          states: [{ id: "busy", name: "Busy", delta: { add: [] } }],
        },
        {
          id: "visit",
          name: "Visit",
          w: 1440,
          h: "hug",
          x: 1600,
          y: 0,
          root: { id: "root", type: "frame", children: [] },
        },
      ],
    },
  ],
});

const apply = (doc: DesignFile, ops: readonly Op[]) => {
  const result = applyOps(doc, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
};
const screenOf = (doc: DesignFile, id: string) => screenById(doc, id) as Screen;
const idsOf = (node: Node | undefined) => (node?.children ?? []).map((child) => child.id);

describe("fresh IDs", () => {
  test("copies take their stem's next free ID, unique in the screen and one another", () => {
    const doc = file();
    const taken = screenLayerIds(screenOf(doc, "home"));
    const [copy] = freshCopies([card("card", "Parts")], taken);
    expect(copy?.id).toBe("card-3");
    expect(copy?.children?.[0]?.id).toBe("card-title-2");
    const two = freshCopies([card("card", "A"), card("card", "B")], taken);
    expect(two.map((node) => node.id)).toEqual(["card-3", "card-4"]);
  });

  test("a named layer's copy takes the next free count of its name", () => {
    const taken = new Set(["card"]);
    const [copy] = freshCopies(
      [{ id: "card", type: "frame", name: "Frame 2", children: [] }],
      taken,
      new Set(["Frame", "Frame 2", "Frame 3"]),
    );
    expect(copy?.name).toBe("Frame 4");
    const [plain] = freshCopies([{ id: "card", type: "frame", name: "Card", children: [] }], taken);
    expect(plain?.name).toBe("Card");
  });

  test("names count up, unique in the screen", () => {
    const tree: Node = {
      id: "root",
      type: "frame",
      children: [{ id: "a", type: "frame", name: "Frame", children: [] }],
    };
    expect(freeName(tree, "Frame")).toBe("Frame 2");
    expect(freeName(tree, "Row")).toBe("Row");
  });
});

describe("duplicate op", () => {
  test("puts each copy right after its layer, with fresh IDs the answer names", () => {
    const result = apply(file(), [{ op: "duplicate", screen: "home", layers: ["card", "card-2"] }]);
    const cards = findNode(screenOf(result.file, "home").root, "cards");
    expect(idsOf(cards)).toEqual(["card", "card-3", "card-2", "card-4"]);
    expect(result.notes.at(-1)).toBe("Copied card as card-3, card-2 as card-4.");
  });

  test("after places every copy after one layer, in order", () => {
    const result = apply(file(), [
      { op: "duplicate", screen: "home", layers: ["hero", "card"], after: "cards" },
    ]);
    expect(idsOf(screenOf(result.file, "home").root)).toEqual([
      "hero",
      "cards",
      "hero-2",
      "card-3",
    ]);
  });

  test("a layer inside another picked one is copied once, with it", () => {
    const result = apply(file(), [{ op: "duplicate", screen: "home", layers: ["cards", "card"] }]);
    expect(idsOf(screenOf(result.file, "home").root)).toEqual(["hero", "cards", "cards-2"]);
  });

  test("a copy in a state stays in that state", () => {
    const result = apply(file(), [
      { op: "duplicate", screen: "home", state: "busy", layers: ["hero"] },
    ]);
    const screen = screenOf(result.file, "home");
    expect(findNode(screen.root, "hero-2")).toBeUndefined();
    expect(findNode(stateTree(screen, "busy"), "hero-2")?.text).toBe("Fix it yourself.");
  });

  test("the root can't be copied and an unknown layer is named", () => {
    const root = applyOps(file(), [{ op: "duplicate", screen: "home", layers: ["root"] }]);
    expect(root.ok).toBe(false);
    const gone = applyOps(file(), [{ op: "duplicate", screen: "home", layers: ["nope"] }]);
    expect(!gone.ok && gone.problems[0]?.message).toMatch(/nope isn't a layer/);
    const shape = applyOps(file(), [{ op: "duplicate", screen: "home" } as unknown as Op]);
    expect(!shape.ok && shape.problems[0]?.message).toMatch(/layers: give a list of IDs/);
  });
});

describe("where new layers go", () => {
  const tree = file().pages[0]?.screens[0]?.root as Node;
  test("inside a picked frame, beside anything else, at the end with nothing picked", () => {
    expect(insertPlace(tree, "cards")).toEqual({ parent: "cards" });
    expect(insertPlace(tree, "hero")).toEqual({ parent: "root", at: 1 });
    expect(insertPlace(tree, "card-title")).toEqual({ parent: "card", at: 1 });
    expect(insertPlace(tree, undefined)).toEqual({ parent: "root" });
    expect(insertPlace(tree, "cards", true)).toEqual({ parent: "root", at: 2 });
  });

  test("a frame added beside a text lands right after it, clean and named", () => {
    const doc = file();
    const screen = screenOf(doc, "home");
    const frame = newLayer("frame", screen, screen.root, doc.tokens);
    expect(frame).toEqual({
      id: "frame",
      type: "frame",
      name: "Frame",
      pad: 16,
      gap: 8,
      align: "start",
      children: [],
    });
    const once = apply(doc, insertOps(screen.root, { screen: "home" }, "hero", frame)).file;
    expect(idsOf(screenOf(once, "home").root)).toEqual(["hero", "frame", "cards"]);
    const again = newLayer(
      "frame",
      screenOf(once, "home"),
      screenOf(once, "home").root,
      once.tokens,
    );
    expect([again.id, again.name]).toEqual(["frame-2", "Frame 2"]);
  });
});

describe("wrap and unwrap", () => {
  test("wrap in frame holds the picked siblings where the first stood, laid out as before", () => {
    const doc = file();
    const screen = screenOf(doc, "home");
    const wrap = wrapOps(screen, screen.root, { screen: "home" }, ["card-2", "card"]);
    const after = screenOf(apply(doc, wrap?.ops ?? []).file, "home").root;
    expect(idsOf(findNode(after, "cards"))).toEqual(["frame"]);
    const frame = findNode(after, "frame");
    expect(idsOf(frame)).toEqual(["card", "card-2"]);
    expect([frame?.dir, frame?.gap, frame?.name, frame?.fill]).toEqual([
      "row",
      24,
      "Frame",
      undefined,
    ]);
  });

  test("remove wrapper puts the frame's layers in its place, as one batch", () => {
    const doc = file();
    const ops = unwrapOps(screenOf(doc, "home").root, { screen: "home" }, "cards");
    const after = screenOf(apply(doc, ops?.ops ?? []).file, "home").root;
    expect(idsOf(after)).toEqual(["hero", "card", "card-2"]);
    expect(ops?.ids).toEqual(["card", "card-2"]);
  });
});

describe("copy and paste", () => {
  test("paste goes beside the copied layer while it is picked, else into the picked frame", () => {
    const doc = file();
    const tree = screenOf(doc, "home").root;
    const clip = copyLayers(doc, "f1", "home", tree, ["card"], "s1");
    expect(clip?.words).toBe("Repairs");
    expect(pastePlace(tree, ["card"], new Set(["card"]))).toEqual({ parent: "cards", at: 1 });
    expect(pastePlace(tree, ["cards"], new Set(["card"]))).toEqual({ parent: "cards" });
    expect(pastePlace(tree, [], new Set(["card"]))).toEqual({ parent: "root" });
    const made = pasteOps(
      clip as never,
      doc,
      screenOf(doc, "home"),
      { screen: "home" },
      {
        parent: "cards",
        at: 1,
      },
    );
    expect(made.ids).toEqual(["card-3"]);
    const after = apply(doc, made.ops).file;
    expect(idsOf(findNode(screenOf(after, "home").root, "cards"))).toEqual([
      "card",
      "card-3",
      "card-2",
    ]);
  });

  test("a copy of several lands after the last of them, again after the copies", () => {
    const doc = file();
    const tree = screenOf(doc, "home").root;
    const clip = copyLayers(doc, "f1", "home", tree, ["card-2", "card"], "s4");
    const place = pastePlace(tree, ["card-2", "card"], new Set(["card", "card-2"]));
    expect(place).toEqual({ parent: "cards", at: 2 });
    const made = pasteOps(clip as never, doc, screenOf(doc, "home"), { screen: "home" }, place);
    const once = apply(doc, made.ops).file;
    const cards = findNode(screenOf(once, "home").root, "cards");
    expect(idsOf(cards)).toEqual(["card", "card-2", "card-3", "card-4"]);
    const again = pastePlace(
      screenOf(once, "home").root,
      made.ids,
      new Set(["card", "card-2", ...made.ids]),
    );
    expect(again).toEqual({ parent: "cards", at: 4 });
  });

  test("pasting into another file brings the tokens and components it lacks", () => {
    const from: DesignFile = {
      ...file(),
      components: {
        chip: {
          name: "Chip",
          root: { id: "root", type: "frame", fill: "{color.card}", children: [] },
        },
      },
    };
    const home = screenOf(from, "home");
    const withChip = apply(from, [
      { op: "layer", screen: "home", node: { id: "tag", type: "instance", of: "chip" } },
    ]).file;
    const tree = screenOf(withChip, "home").root;
    const clip = copyLayers(withChip, "f1", "home", tree, ["card", "tag"], "s2");
    expect(Object.keys(clip?.tokens ?? {}).sort()).toEqual([
      "color.card",
      "color.ink",
      "color.text",
    ]);
    const to: DesignFile = {
      format: 2,
      tokens: { modes: ["light"], set: {} },
      pages: [
        {
          id: "p",
          name: "P",
          screens: [{ ...home, root: { id: "root", type: "frame", children: [] } }],
        },
      ],
    };
    const made = pasteOps(
      clip as never,
      to,
      screenOf(to, "home"),
      { screen: "home" },
      { parent: "root" },
    );
    const after = apply(to, made.ops).file;
    expect(idsOf(screenOf(after, "home").root)).toEqual(["card", "tag"]);
    expect(after.components?.chip?.name).toBe("Chip");
    expect(after.tokens.set["color.card"]).toEqual({ type: "color", modes: { light: "#ffffff" } });
    expect(findNode(screenOf(after, "home").root, "tag")?.type).toBe("instance");
  });

  test("a pasted component brings what only its variants draw", () => {
    const from: DesignFile = {
      ...file(),
      assets: {
        mark: { name: "Mark.png", type: "image/png", w: 24, h: 24, bytes: 64 },
        studio: {
          name: "Studio.woff2",
          type: "font/woff2",
          w: 0,
          h: 0,
          bytes: 64,
          family: "Studio",
        },
      },
      components: {
        chip: { name: "Chip", root: card("root", "New") },
        row: {
          name: "Row",
          root: { id: "root", type: "frame", children: [] },
          props: {
            state: {
              kind: "variant",
              options: ["rest", "unread"],
              default: "rest",
              deltas: {
                unread: {
                  add: [
                    { id: "chip", type: "instance", of: "chip" },
                    { id: "mark", type: "image", src: "mark", w: 24, h: 24 },
                    { id: "words", type: "text", text: "Mira", family: "Studio" },
                  ],
                },
              },
            },
          },
        },
      },
    };
    const row: Node = { id: "row", type: "instance", of: "row" };
    const tree: Node = { id: "root", type: "frame", children: [row] };
    const clip = copyLayers(from, "f1", "home", tree, ["row"], "s5");
    expect(Object.keys(clip?.components ?? {})).toEqual(["row", "chip"]);
    expect(Object.keys(clip?.assets ?? {}).sort()).toEqual(["mark", "studio"]);
    expect(Object.keys(clip?.tokens ?? {}).sort()).toEqual([
      "color.card",
      "color.ink",
      "color.text",
    ]);
  });

  test("a paste and a duplicate are one undo step each: one batch", () => {
    const doc = file();
    const tree = screenOf(doc, "home").root;
    const clip = copyLayers(doc, "f1", "home", tree, ["cards"], "s3");
    const made = pasteOps(
      clip as never,
      doc,
      screenOf(doc, "visit"),
      { screen: "visit" },
      { parent: "root" },
    );
    expect(made.ops.filter((op) => op.op === "layer")).toHaveLength(1);
    const after = apply(doc, made.ops).file;
    expect(idsOf(findNode(screenOf(after, "visit").root, "cards"))).toEqual(["card", "card-2"]);
  });

  test("plain words paste into the picked text, else as a new text layer beside", () => {
    const doc = file();
    const screen = screenOf(doc, "home");
    const into = textPasteOps(
      "Fix it yourself.\nWe lend.\n",
      screen.root,
      screen,
      { screen: "home" },
      ["hero"],
    );
    expect(into?.ops).toEqual([
      {
        op: "set",
        screen: "home",
        layers: ["hero"],
        fields: { text: "Fix it yourself.\nWe lend." },
      },
    ]);
    const kept = apply(doc, into?.ops ?? []).file;
    expect(findNode(screenOf(kept, "home").root, "hero")?.text).toBe("Fix it yourself.\nWe lend.");
    const beside = textPasteOps("Open hours", screen.root, screen, { screen: "home" }, ["cards"]);
    const added = apply(doc, beside?.ops ?? []).file;
    expect(idsOf(findNode(screenOf(added, "home").root, "cards"))).toContain("text");
  });

  test("copy properties takes only how a layer looks; paste drops the target's own look", () => {
    const doc = file();
    const tree = screenOf(doc, "home").root;
    const source = findNode(tree, "card") as Node;
    const clip = copyStyle(doc, { ...source, radius: 8, w: 300, name: "Card" });
    expect(clip.fields).toEqual({ fill: "{color.card}", pad: 16, radius: 8 });
    const target: Node = {
      id: "cards",
      type: "frame",
      dir: "row",
      gap: 24,
      stroke: "#000000",
      children: [],
    };
    const [set] = pasteStyleOps(clip, doc, { screen: "home" }, [target]);
    expect(set).toEqual({
      op: "set",
      screen: "home",
      layers: ["cards"],
      fields: { dir: null, gap: null, stroke: null, fill: "{color.card}", pad: 16, radius: 8 },
    });
    expect(findParent(tree, "card")?.id).toBe("cards");
  });
});
