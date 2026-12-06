import { describe, expect, test } from "vitest";
import { applyOps, screenById } from "../src/model/edit.js";
import { pruneDelta, stateTree } from "../src/model/states.js";
import type { DesignFile, Node } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const tokens = {
  modes: ["light"],
  set: {
    "color.text": { type: "color", value: "#1b1b1b" },
    "color.muted": { type: "color", value: "#6b6860" },
  },
} as const;

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    {
      id: "top",
      type: "frame",
      children: [{ id: "title", type: "text", text: "Studio desk", color: "{color.text}" }],
    },
    { id: "bottom", type: "frame", children: [] },
  ],
};

function file(extra: Partial<DesignFile> = {}): DesignFile {
  return {
    format: 2,
    tokens,
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [{ id: "desk", name: "Desk", w: 390, h: 844, x: 0, y: 0, root }],
      },
    ],
    ...extra,
  } as DesignFile;
}

const withState = (delta: unknown) =>
  file({
    pages: [
      {
        id: "main",
        name: "Main",
        screens: [
          {
            id: "desk",
            name: "Desk",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root,
            states: [{ id: "busy", name: "Busy", delta }],
          },
        ],
      },
    ],
  } as unknown as Partial<DesignFile>);

describe("state trees are checked like Default", () => {
  test("a state's text colour set to a missing token is refused", () => {
    const result = applyOps(file(), [
      { op: "state", screen: "desk", id: "busy", name: "Busy" },
      {
        op: "set",
        screen: "desk",
        state: "busy",
        layers: ["title"],
        fields: { color: "{color.nope}" },
      },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.step).toBe(2);
    expect(result.problems[0]?.message).toContain("{color.nope} isn't in the file");
  });

  test("checkFile refuses a stored state delta whose set breaks a field", () => {
    const result = checkFile(
      withState({
        edit: [{ id: "top", delta: { edit: [{ id: "title", delta: { set: { size: "huge" } } }] } }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems[0]?.at).toBe("screens/desk/busy/root/top/title");
  });

  test("checkFile refuses a state that turns the root into a text", () => {
    const result = checkFile(withState({ replace: { id: "root", type: "text", text: "Mira" } }));
    expect(result.ok).toBe(false);
  });

  test("a state that adds a layer with an ID used elsewhere is refused", () => {
    const result = checkFile(
      withState({
        edit: [{ id: "bottom", delta: { add: [{ id: "top", type: "text", text: "x" }] } }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems[0]?.message).toContain("used twice");
  });

  test("a malformed delta is refused, not thrown", () => {
    expect(checkFile(withState({ edit: "title" })).ok).toBe(false);
    expect(checkFile(withState({ remove: [3] })).ok).toBe(false);
    expect(checkFile(withState({ order: "x" })).ok).toBe(false);
    expect(checkFile(withState({ replace: 5 })).ok).toBe(false);
  });

  test("a state over the layer limit is refused", () => {
    const many = Array.from({ length: 2001 }, (_, index) => ({
      id: `t${index}`,
      type: "text",
      text: "Tomas",
    }));
    const result = checkFile(withState({ edit: [{ id: "bottom", delta: { add: many } }] }));
    expect(result.ok).toBe(false);
  });
});

describe("state overrides follow a layer across Default reparenting", () => {
  test("moving a text layer between Default containers keeps the state's copy", () => {
    const step1 = applyOps(file(), [
      { op: "state", screen: "desk", id: "busy", name: "Busy" },
      {
        op: "set",
        screen: "desk",
        state: "busy",
        layers: ["title"],
        fields: { text: "Saving for Mira", color: "{color.muted}" },
      },
    ]);
    if (!step1.ok) throw new Error(JSON.stringify(step1.problems));
    const step2 = applyOps(step1.file, [
      { op: "move", screen: "desk", layer: "title", parent: "bottom" },
    ]);
    if (!step2.ok) throw new Error(JSON.stringify(step2.problems));
    const desk = screenById(step2.file, "desk");
    if (!desk) throw new Error("no desk");
    const busy = stateTree(desk, "busy");
    const bottom = busy.children?.find((child) => child.id === "bottom");
    expect(bottom?.children?.[0]).toMatchObject({
      id: "title",
      text: "Saving for Mira",
      color: "{color.muted}",
    });
    expect(desk.root.children?.find((child) => child.id === "bottom")?.children?.[0]).toMatchObject(
      { text: "Studio desk" },
    );
  });

  test("pruneDelta re-homes an edit, a removal and keeps adds with their parent", () => {
    const moved: Node = {
      id: "root",
      type: "frame",
      children: [
        { id: "top", type: "frame", children: [] },
        {
          id: "bottom",
          type: "frame",
          children: [{ id: "title", type: "text", text: "Studio desk" }],
        },
      ],
    };
    const delta = {
      edit: [
        {
          id: "top",
          delta: {
            add: [{ id: "note", type: "text" as const, text: "Tomas" }],
            edit: [{ id: "title", delta: { set: { text: "Busy" } } }],
          },
        },
      ],
    };
    expect(pruneDelta(moved, delta)).toEqual({
      edit: [
        { id: "top", delta: { add: [{ id: "note", type: "text", text: "Tomas" }] } },
        { id: "bottom", delta: { edit: [{ id: "title", delta: { set: { text: "Busy" } } }] } },
      ],
    });
    const hidden = { edit: [{ id: "top", delta: { remove: ["title"] } }] };
    expect(pruneDelta(moved, hidden)).toEqual({
      edit: [{ id: "bottom", delta: { remove: ["title"] } }],
    });
  });

  test("an edit for a layer gone from Default is still dropped", () => {
    const gone: Node = { id: "root", type: "frame", children: [] };
    expect(
      pruneDelta(gone, { edit: [{ id: "top", delta: { set: { gap: 4 } } }], remove: ["top"] }),
    ).toEqual({});
  });
});
