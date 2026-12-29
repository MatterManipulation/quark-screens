// A malformed design is refused in words, at its place: whatever stands where a field should,
// the checker never throws, so an agent reads what to mend and an opened file says why not.
import { join } from "node:path";
import { runQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import { describe, expect, test } from "vitest";
import { checkFile } from "../src/model/validate.js";
import { Design } from "../src/service.js";
import { studio } from "./export-fixture.js";

type Json = Record<string, unknown>;
const wrong = [0, "", null, [], {}, true];

/** A valid file with what a malformed one trips over: every part of a state's delta, a
 * keyboard, a state that replaces its tree, and links, a start and an `under` naming states. */
function file(): Json {
  const base = structuredClone(studio()) as unknown as Json & { pages: { screens: Json[] }[] };
  const desk = base.pages[0]?.screens[0] as Json;
  const text = (id: string) => ({ id, type: "text", text: "Hi" });
  desk.states = [
    ...(desk.states as Json[]),
    {
      id: "typing",
      name: "Typing",
      keyboard: "name",
      delta: {
        set: { gap: 4 },
        remove: ["busy"],
        add: [text("new")],
        order: ["name", "title"],
        edit: [
          { id: "title", delta: { set: { text: "Ferns" } } },
          { id: "save", delta: { edit: [{ id: "save-text", delta: { set: { text: "OK" } } }] } },
        ],
      },
    },
    {
      id: "other",
      name: "Other",
      keyboard: "field",
      delta: {
        replace: {
          id: "root",
          type: "frame",
          children: [text("a"), { id: "field", type: "field" }],
        },
      },
    },
  ];
  const title = ((desk.root as Json).children as Json[])[0] as Json;
  Object.assign(title, { text: "Plants", runs: ["Pla", { text: "nts", weight: 600 }] });
  base.pages[0]?.screens.push({
    id: "sheet",
    name: "Sheet",
    w: 390,
    h: 844,
    x: 500,
    y: 0,
    root: { id: "root", type: "frame", children: [] },
    under: { screen: "desk", state: "typing" },
  });
  return { ...base, start: { screen: "desk", state: "typing" } };
}

type Path = readonly (string | number)[];
const pathsIn = (value: unknown, path: Path = []): Path[] =>
  typeof value === "object" && value !== null
    ? [
        path,
        ...Object.entries(value).flatMap(([key, item]) =>
          pathsIn(item, [...path, Array.isArray(value) ? Number(key) : key]),
        ),
      ]
    : [path];
function swapped(value: unknown, [key, ...rest]: Path, to: unknown): unknown {
  if (key === undefined) return to;
  const copy = (Array.isArray(value) ? [...value] : { ...(value as Json) }) as Json;
  copy[key] = swapped(copy[key], rest, to);
  return copy;
}
const problemsOf = (value: unknown) => {
  const read = checkFile(value);
  return read.ok ? [] : read.problems;
};

test("every value of a valid file, swapped for a wrong type, is taken or refused in words", () => {
  const valid = file();
  expect(problemsOf(valid)).toEqual([]);
  const thrown = pathsIn(valid).flatMap((path) =>
    wrong.flatMap((value) => {
      try {
        checkFile(swapped(valid, path, value));
        return [];
      } catch (error) {
        return [`${path.join(".")} = ${JSON.stringify(value)}: ${error}`];
      }
    }),
  );
  expect(thrown).toEqual([]);
});

describe("the refusal names the place", () => {
  const typing = ["pages", 0, "screens", 0, "states", 1];
  const cases: [string, Path, unknown, string, string][] = [
    ["a state's edits", [...typing, "delta", "edit"], 0, "screens/desk/typing", "delta.edit"],
    ["a state's order", [...typing, "delta", "order"], {}, "screens/desk/typing", "delta.order"],
    ["a screen's states", ["pages", 0, "screens", 0, "states"], {}, "screens/desk", "states"],
    ["one state", typing, null, "screens/desk", "Give each state"],
    ["a token's type", ["tokens", "set", "space.md", "type"], "spacing", "tokens/space.md", "type"],
    [
      "a replaced tree's layers",
      ["pages", 0, "screens", 0, "states", 2, "delta", "replace", "children"],
      {},
      "screens/desk/other/root",
      "children",
    ],
  ];
  for (const [name, path, value, at, words] of cases)
    test(name, () => {
      const [first] = problemsOf(swapped(file(), path, value));
      expect(first?.at).toBe(at);
      expect(first?.message).toContain(words);
    });
});

test("an agent's token of a type Screens doesn't have is refused with the types it has", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
        const made = yield* quark.agent.call(Design.create, { title: "Studio desk" });
        const { file } = (typeof made === "string" ? JSON.parse(made) : made) as { file: string };
        const answer = yield* Effect.exit(
          quark.agent.call(Design.edit, {
            file,
            ops: [{ op: "tokens", set: { "space.wide": { type: "spacing", value: 40 } } }],
          }),
        );
        expect(JSON.stringify(answer)).toContain("tokens/space.wide: type: use one of color");
      }),
    ),
  ));
