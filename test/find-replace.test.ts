import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { findNode, stateTree } from "../src/model/states.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { classify, findUses } from "../src/model/uses.js";

const home: Node = {
  id: "root",
  type: "frame",
  fill: "{color.ground}",
  children: [
    { id: "title", type: "text", text: "Sign in to Studio desk", color: "{color.text}" },
    { id: "email", type: "field", placeholder: "Email to sign in", stroke: "{color.line}" },
    { id: "photo", type: "image", src: "mira" },
    { id: "go", type: "instance", of: "button", props: { label: "Sign in" } },
  ],
};

function file(): DesignFile {
  return {
    format: 2,
    tokens: {
      modes: ["light"],
      set: {
        "color.ground": { type: "color", value: "#ffffff" },
        "color.text": { type: "color", value: "#111111" },
        "color.line": { type: "color", value: "#cccccc" },
        "color.ink": { type: "color", value: "#000000" },
      },
    },
    assets: { mira: { name: "mira.png", type: "image/png", w: 10, h: 10, bytes: 10 } },
    breakpoints: { desk: 1280 },
    components: {
      button: {
        name: "Button",
        root: {
          id: "button",
          type: "frame",
          fill: "{color.text}",
          children: [{ id: "label", type: "text", text: "Go", color: "{color.ground}" }],
        },
        props: { label: { kind: "text", layer: "label", default: "Sign in" } },
      },
    },
    pages: [
      {
        id: "p1",
        name: "Sign in",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: home,
            states: [
              { id: "busy", name: "Busy", delta: {} },
              {
                id: "failed",
                name: "Failed",
                delta: { edit: [{ id: "title", delta: { set: { text: "Couldn't sign in" } } }] },
              },
            ],
          },
        ],
      },
      {
        id: "p2",
        name: "Other",
        screens: [
          {
            id: "away",
            name: "Away",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              children: [
                {
                  id: "note",
                  type: "text",
                  text: "Sign in later",
                  color: "{color.text}",
                  at: { desk: { color: "{color.text}" } },
                },
              ],
            },
          },
        ],
      },
    ],
  } as DesignFile;
}

const ok = (result: ReturnType<typeof applyOps>) => {
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
};

describe("reference index", () => {
  test("classifies tokens, components, pictures and words", () => {
    const doc = file();
    expect(classify(doc, "{color.text}")).toEqual({ kind: "token", key: "color.text" });
    expect(classify(doc, "button")).toEqual({ kind: "component", key: "button" });
    expect(classify(doc, "mira")).toEqual({ kind: "picture", key: "mira" });
    expect(classify(doc, "Sign in")).toEqual({ kind: "text", key: "Sign in" });
  });

  test("finds words across screens, states that differ, instances and components", () => {
    const uses = findUses(file(), classify(file(), "sign in"));
    const where = uses.map((use) =>
      [use.screen ?? use.component, use.state, use.layer, use.field].filter(Boolean).join(":"),
    );
    expect(where).toEqual([
      "home:title:text",
      "home:email:placeholder",
      "home:go:props.label",
      "home:failed:title:text",
      "away:note:text",
      "button:label:props.label",
    ]);
  });

  test("finds a token in fields, width changes and components; a picture and a component", () => {
    const doc = file();
    const token = findUses(doc, classify(doc, "{color.text}")).map(
      (use) => `${use.screen ?? use.component}/${use.layer}/${use.field}`,
    );
    expect(token).toEqual([
      "home/title/color",
      "away/note/color",
      "away/note/at.desk.color",
      "button/button/fill",
    ]);
    expect(findUses(doc, classify(doc, "mira")).map((use) => use.layer)).toEqual(["photo"]);
    expect(findUses(doc, classify(doc, "button")).map((use) => use.layer)).toEqual(["go"]);
  });

  test("scope keeps to a page or a screen and leaves components out", () => {
    const doc = file();
    const query = classify(doc, "sign in");
    expect(findUses(doc, query, { page: "p2" }).map((use) => use.layer)).toEqual(["note"]);
    expect(findUses(doc, query, { screen: "home" }).every((use) => use.screen === "home")).toBe(
      true,
    );
  });
});

describe("replace op", () => {
  test("replaces words everywhere in one step, keeping states as differences", () => {
    const result = ok(applyOps(file(), [{ op: "replace", find: "sign in", with: "Log in" }]));
    const doc = result.file;
    const screen = screenById(doc, "home");
    if (!screen) throw new Error("no screen");
    expect(findNode(screen.root, "title")?.text).toBe("Log in to Studio desk");
    expect(findNode(screen.root, "email")?.placeholder).toBe("Email to Log in");
    expect(findNode(screen.root, "go")?.props).toEqual({ label: "Log in" });
    expect(findNode(stateTree(screen, "failed"), "title")?.text).toBe("Couldn't Log in");
    expect(screen.states?.find((state) => state.id === "busy")?.delta).toEqual({});
    expect(doc.components?.button?.props?.label).toMatchObject({ default: "Log in" });
    expect(result.notes.join(" ")).toMatch(/Replaced 6 uses/);
    expect(result.touched).toContainEqual({ screen: "home", state: "failed" });
  });

  test("swaps a token reference, width changes and components included", () => {
    const doc = ok(
      applyOps(file(), [{ op: "replace", find: "{color.text}", with: "{color.ink}" }]),
    ).file;
    const note = findNode(screenById(doc, "away")?.root as Node, "note");
    expect(note?.color).toBe("{color.ink}");
    expect(note?.at).toEqual({ desk: { color: "{color.ink}" } });
    expect(doc.components?.button?.root.fill).toBe("{color.ink}");
    expect(findNode(screenById(doc, "home")?.root as Node, "email")?.stroke).toBe("{color.line}");
  });

  test("keeps to its scope", () => {
    const doc = ok(
      applyOps(file(), [{ op: "replace", find: "Sign in", with: "Enter", screen: "away" }]),
    ).file;
    expect(findNode(screenById(doc, "away")?.root as Node, "note")?.text).toBe("Enter later");
    expect(findNode(screenById(doc, "home")?.root as Node, "title")?.text).toBe(
      "Sign in to Studio desk",
    );
  });

  test("is all or nothing: no match, an unknown token or a bad page refuses the batch", () => {
    const refused = (op: Record<string, unknown>) => {
      const result = applyOps(file(), [{ op: "replace", ...op } as never]);
      return result.ok ? "" : (result.problems[0]?.message ?? "");
    };
    expect(refused({ find: "Tomas", with: "Mira" })).toMatch(/nothing here uses Tomas/);
    expect(refused({ find: "{color.text}", with: "plain" })).toMatch(/give the token/);
    expect(refused({ find: "{color.text}", with: "{color.missing}" })).toMatch(/color.missing/);
    expect(refused({ find: "Sign", with: "x", page: "nope" })).toMatch(/page: nope/);
  });
});
