// Libraries, second round: what a pull checks in states, variants and links; what keeping
// removed parts brings with them; a library whose modes the file doesn't have; Keep of one
// layer; pictures two libraries share; changes, renames and state changes naming a kit.
import { describe, expect, test } from "vitest";
import { changes } from "../src/changes.js";
import { usedComponents } from "../src/model/components.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { isIcon } from "../src/model/icons.js";
import {
  applyLibraryLink,
  effectiveTokens,
  keepRemovedFromLibrary,
  libraryUpdateDiff,
  snapshotLibrary,
  unlinkLibrary,
} from "../src/model/libraries.js";
import { mergeDocs } from "../src/model/merge.js";
import { planKeep, takeParts } from "../src/model/partial.js";
import { findNode, stateTree } from "../src/model/states.js";
import { tokenValue } from "../src/model/tokens.js";
import type { Component, DesignFile, Node, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import { checked } from "./export-fixture.js";
import { appFile, kitMeta, markId, studioKit, taken } from "./library-fixture.js";

const valid = (doc: DesignFile) => {
  const read = checkFile(doc, { icon: isIcon });
  if (!read.ok) throw new Error(read.problems.map((p) => `${p.at}: ${p.message}`).join(" "));
  return read.value;
};

const link = (doc: DesignFile, kit: DesignFile, rev = 4, id = "studio") => {
  const { library, assets } = taken(snapshotLibrary(kit, { ...kitMeta, rev }, id));
  const linked = applyLibraryLink(doc, id, library, assets);
  if (!linked.ok) throw new Error(linked.problem);
  return linked.doc;
};

/** `doc` with one screen changed. */
const onScreen = (doc: DesignFile, id: string, change: (screen: Screen) => Screen): DesignFile => ({
  ...doc,
  pages: doc.pages.map((page) => ({
    ...page,
    screens: page.screens.map((screen) => (screen.id === id ? change(screen) : screen)),
  })),
});

const withChildren = (screen: Screen, ...children: Node[]): Screen => ({
  ...screen,
  root: { ...screen.root, children: [...(screen.root.children ?? []), ...children] },
});

const screenOf = (doc: DesignFile, id: string) => {
  const screen = doc.pages.flatMap((page) => page.screens).find((item) => item.id === id);
  if (!screen) throw new Error(`no screen ${id}`);
  return screen;
};

/** Studio kit with its button changed: no pressed variant, or no chip inside. */
const kitWithButton = (change: (button: Component) => Component): DesignFile => {
  const kit = studioKit();
  const button = kit.components?.button;
  if (!button) throw new Error("no button");
  return checked({ ...kit, components: { ...kit.components, button: change(button) } });
};
const withoutPressed = () =>
  kitWithButton((button) => ({
    ...button,
    props: { ...button.props, state: { kind: "variant", options: ["rest"], default: "rest" } },
  }));
const withoutChip = () =>
  kitWithButton((button) => ({
    ...button,
    root: { ...button.root, children: button.root.children?.filter(({ id }) => id !== "chip") },
  }));

/** Pull `kit` at Version 7 into `current`, as the window's preview does. */
const pulled = (current: DesignFile, kit: DesignFile) => link(current, kit, 7);

describe("an update's preview sees what is drawn, not only Default", () => {
  test("a variant a screen state switches to, gone in the update, is broken and kept", () => {
    const save: Node = {
      id: "save",
      type: "instance",
      of: "studio.button",
      props: { label: "Save" },
    };
    const current = valid(
      onScreen(link(appFile(), studioKit()), "home", (screen) => ({
        ...withChildren(screen, save),
        states: [
          {
            id: "busy",
            name: "Busy",
            delta: {
              edit: [
                {
                  id: "save",
                  delta: { set: { props: { label: "Save", state: "pressed" } } },
                },
              ],
            },
          },
        ],
      })),
    );
    const next = pulled(current, withoutPressed());
    expect(libraryUpdateDiff(current, next, "studio").broken).toEqual([
      { kind: "variant", id: "studio.button", name: "Button", problem: "props.state: use rest." },
    ]);
    expect(checkFile(next, { icon: isIcon }).ok).toBe(false);
    const kept = valid(keepRemovedFromLibrary(current, next, "studio"));
    expect(findNode(stateTree(screenOf(kept, "home"), "busy"), "save")).toMatchObject({
      of: "button",
      props: { state: "pressed" },
    });
  });

  test("a variant a local component's own variant sets is broken too", () => {
    const toolbar: Component = {
      name: "Toolbar",
      root: {
        id: "root",
        type: "frame",
        children: [{ id: "go", type: "instance", of: "studio.button" }],
      },
      props: {
        mode: {
          kind: "variant",
          options: ["idle", "busy"],
          default: "idle",
          deltas: {
            busy: { edit: [{ id: "go", delta: { set: { props: { state: "pressed" } } } }] },
          },
        },
      },
    };
    const linked = link(appFile(), studioKit());
    const current = valid({ ...linked, components: { toolbar } });
    const next = pulled(current, withoutPressed());
    expect(libraryUpdateDiff(current, next, "studio").broken).toEqual([
      { kind: "variant", id: "studio.button", name: "Button", problem: "props.state: use rest." },
    ]);
    valid(keepRemovedFromLibrary(current, next, "studio"));
  });

  test("a link pressed on a layer inside a linked instance flags that layer's removal", () => {
    const save: Node = { id: "save", type: "instance", of: "studio.button" };
    const current = valid({
      ...onScreen(link(appFile(), studioKit()), "home", (screen) => withChildren(screen, save)),
      links: [{ from: { screen: "home", layer: "save/chip" }, to: { screen: "settings" } }],
    });
    const next = pulled(current, withoutChip());
    expect(libraryUpdateDiff(current, next, "studio").broken).toEqual([
      {
        kind: "variant",
        id: "studio.button",
        name: "Button",
        problem: "links: save/chip isn't a layer inside Button any more.",
      },
    ]);
    const kept = valid(keepRemovedFromLibrary(current, next, "studio"));
    expect(kept.components?.button?.root.children?.map(({ id }) => id)).toContain("chip");
  });
});

describe("keeping removed parts brings the tokens they stand on", () => {
  test("a removed component's tokens, alias chain and all, come with it", () => {
    const kit = studioKit();
    const badge = kit.components?.badge;
    if (!badge) throw new Error("no badge");
    const before = checked({
      ...kit,
      tokens: {
        ...kit.tokens,
        set: {
          ...kit.tokens.set,
          "color.badge-base": { type: "color", value: "#ffcc00" },
          "color.badge": { type: "color", value: "{color.badge-base}" },
        },
      },
      components: {
        ...kit.components,
        badge: { ...badge, root: { ...badge.root, fill: "{color.badge}" } },
      },
    });
    const { badge: _gone, ...rest } = kit.components ?? {};
    const after = checked({ ...kit, components: rest });
    const logo: Node = { id: "logo", type: "instance", of: "studio.badge" };
    const current = valid(
      onScreen(link(appFile(), before), "settings", (screen) => withChildren(screen, logo)),
    );
    const next = pulled(current, after);
    const kept = valid(keepRemovedFromLibrary(current, next, "studio"));
    expect(kept.components?.badge?.root.fill).toBe("{color.badge}");
    expect(kept.tokens.set["color.badge"]).toEqual({ type: "color", value: "{color.badge-base}" });
    expect(kept.tokens.set["color.badge-base"]).toEqual({ type: "color", value: "#ffcc00" });
    expect(kept.assets?.[markId]?.kit).toBeUndefined();
  });
});

describe("a library whose modes the file doesn't have", () => {
  test("its tokens fall back to their first mode, and the file reads", () => {
    const app = appFile();
    const dayNight = checked({
      ...app,
      tokens: {
        modes: ["day", "night"],
        set: {
          "color.text": { type: "color", modes: { day: "#111111", night: "#eeeeee" } },
          "color.ground": { type: "color", modes: { day: "#ffffff", night: "#000000" } },
        },
      },
    });
    const save: Node = { id: "save", type: "instance", of: "studio.button" };
    const doc = valid(
      onScreen(link(dayNight, studioKit()), "home", (screen) => withChildren(screen, save)),
    );
    expect(tokenValue(effectiveTokens(doc), "color.brand", "night")).toBe("#3355ff");
  });
});

describe("Keep and merge with libraries", () => {
  test("keeping one layer that draws a linked component keeps the library", () => {
    const base = valid(appFile());
    const save: Node = { id: "save", type: "instance", of: "studio.button" };
    const accent: Node = { id: "accent", type: "text", text: "New", color: "{color.brand}" };
    const proposed = valid(
      onScreen(link(base, studioKit()), "home", (screen) => withChildren(screen, save, accent)),
    );
    const plan = planKeep(base, proposed, ["layer:home/save"]);
    expect(plan.keep).toContain("library:studio");
    const kept = valid(takeParts(base, proposed, plan.keep));
    expect(findNode(screenOf(kept, "home").root, "save")).toBeDefined();
    expect(findNode(screenOf(kept, "home").root, "accent")).toBeUndefined();
  });

  test("keeping one of two libraries that share a picture keeps the picture", () => {
    const base = valid(appFile());
    const both = valid(link(link(base, studioKit()), studioKit(), 4, "brand"));
    expect(both.assets?.[markId]?.kit).toBe("studio");
    const kept = valid(takeParts(base, both, new Set(["library:brand"])));
    expect(Object.keys(kept.libraries ?? {})).toEqual(["brand"]);
    expect(kept.assets?.[markId]).toMatchObject({ kit: "brand" });
  });

  test("a library's copy of a picture never renames the file's own", () => {
    const base = valid(appFile());
    const theirs = valid({
      ...base,
      assets: {
        [markId]: {
          name: "Our mark.png",
          type: "image/png",
          w: 24,
          h: 24,
          bytes: 64,
          alias: "mark",
        },
      },
    });
    const ours = valid(link(base, studioKit()));
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(merged.doc.assets?.[markId]).toEqual(theirs.assets?.[markId]);
    valid(merged.doc);
  });
});

describe("changes, renames and state changes see linked libraries", () => {
  test("pulling an update counts the screens its components redraw and the tokens it changes", () => {
    const save: Node = { id: "save", type: "instance", of: "studio.button" };
    const current = valid(
      onScreen(link(appFile(), studioKit()), "home", (screen) => withChildren(screen, save)),
    );
    const kit = kitWithButton((button) => ({ ...button, root: { ...button.root, h: 48 } }));
    const pink = checked({
      ...kit,
      tokens: {
        ...kit.tokens,
        set: { ...kit.tokens.set, "color.brand": { type: "color", value: "#ff3366" } },
      },
    });
    const next = pulled(current, pink);
    expect(changes(current, next)).toMatchObject({ screens: ["home"], tokens: 1 });
  });

  test("rename_token never takes a linked library's token name", () => {
    const doc = valid(link(appFile(), studioKit()));
    const renamed = applyOps(doc, [
      { op: "rename_token", from: "color.text", to: "color.brand" } as Op,
    ]);
    expect(renamed.ok).toBe(false);
    if (!renamed.ok)
      expect(renamed.problems[0]?.message).toMatch(/already a token of linked library studio/);
  });

  test("a state that switches an instance to a linked component counts as using it", () => {
    const save: Node = { id: "save", type: "instance", of: "studio.button" };
    const current = valid(
      onScreen(link(appFile(), studioKit()), "home", (screen) => ({
        ...withChildren(screen, save),
        states: [
          {
            id: "done",
            name: "Done",
            delta: { edit: [{ id: "save", delta: { set: { of: "studio.badge" } } }] },
          },
        ],
      })),
    );
    expect(usedComponents(screenOf(current, "home").states)).toContain("studio.badge");
    const unlinked = unlinkLibrary(current, "studio", "used");
    if (!unlinked.ok) throw new Error(unlinked.problem);
    const doc = valid(unlinked.doc);
    expect(findNode(stateTree(screenOf(doc, "home"), "done"), "save")).toMatchObject({
      of: "badge",
    });
  });

  test("a linked component only a variant of the file's own draws counts as used", () => {
    const row: Component = {
      name: "Row",
      root: { id: "root", type: "frame", children: [{ id: "words", type: "text", text: "Mira" }] },
      props: {
        state: {
          kind: "variant",
          options: ["rest", "unread"],
          default: "rest",
          deltas: { unread: { add: [{ id: "dot", type: "instance", of: "studio.badge" }] } },
        },
      },
    };
    const current = valid({ ...link(appFile(), studioKit()), components: { row } });
    const { badge: _gone, ...others } = studioKit().components ?? {};
    const next = link(appFile(), { ...studioKit(), components: others }, 5);
    expect(
      libraryUpdateDiff(current, { ...current, libraries: next.libraries }, "studio").broken,
    ).toMatchObject([{ kind: "component", id: "studio.badge" }]);

    expect(unlinkLibrary(current, "studio", "none")).toMatchObject({ ok: false });
    const unlinked = unlinkLibrary(current, "studio", "used");
    if (!unlinked.ok) throw new Error(unlinked.problem);
    expect(Object.keys(valid(unlinked.doc).components ?? {})).toEqual(["row", "badge"]);
  });
});
