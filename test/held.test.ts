import { describe, expect, test } from "vitest";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import {
  canUndoKeep,
  changedWhat,
  compareScreen,
  heldScreen,
  heldState,
  modeFor,
  screenChoices,
  stateChoices,
} from "../ui/held/choices.js";

const root: Node = { id: "root", type: "frame", children: [] };
const screen = (id: string, name: string, states: string[] = []): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
  ...(states.length > 0 && {
    states: states.map((state) => ({
      id: state,
      name: `${state[0]?.toUpperCase()}${state.slice(1)}`,
      delta: {},
    })),
  }),
});
const file = (pages: { id: string; name: string; screens: Screen[] }[]): DesignFile => ({
  format: 2,
  pages,
  tokens: { modes: ["light", "dark"], set: {} },
});

const signIn = screen("sign-in", "Sign in", ["error", "working"]);
const home = screen("home", "Home");
const studio = screen("studio", "Studio desk");
const onePage = file([{ id: "p1", name: "Flows", screens: [signIn, home] }]);
const twoPages = file([
  { id: "p1", name: "Flows", screens: [signIn, home] },
  { id: "p2", name: "Settings", screens: [studio] },
]);

describe("the held card's choices", () => {
  test("holds the attached screen, else the file's first", () => {
    expect(heldScreen(onePage, "home")?.id).toBe("home");
    expect(heldScreen(onePage, "gone")?.id).toBe("sign-in");
    expect(heldScreen(onePage, undefined)?.id).toBe("sign-in");
    expect(heldScreen(file([]), undefined)).toBeUndefined();
  });

  test("holds a state the screen has, else Default", () => {
    expect(heldState(signIn, "error")).toBe("error");
    expect(heldState(signIn, "gone")).toBe("default");
    expect(heldState(home, "error")).toBe("default");
  });

  test("lists the attached screen first, then the rest in order", () => {
    expect(screenChoices(onePage, "home").map((c) => c.value)).toEqual(["home", "sign-in"]);
    expect(screenChoices(onePage, undefined).map((c) => c.value)).toEqual(["sign-in", "home"]);
  });

  test("names pages only when there are several, and never on the attached screen", () => {
    expect(screenChoices(onePage, "home").every((c) => c.group === undefined)).toBe(true);
    expect(screenChoices(twoPages, "studio")).toEqual([
      { value: "studio", label: "Studio desk" },
      { value: "sign-in", label: "Sign in", group: "Flows" },
      { value: "home", label: "Home", group: "Flows" },
    ]);
  });

  test("offers states only where a screen has more than Default, the attached one first", () => {
    expect(stateChoices(home, undefined)).toEqual([]);
    expect(stateChoices(signIn, undefined).map((c) => c.value)).toEqual([
      "default",
      "error",
      "working",
    ]);
    expect(stateChoices(signIn, "working").map((c) => c.value)).toEqual([
      "working",
      "default",
      "error",
    ]);
  });

  test("follows Matter's light or dark when the file has that mode", () => {
    expect(modeFor(["light", "dark"], "dark")).toBe("dark");
    expect(modeFor(["light", "dark"], "light")).toBe("light");
    expect(modeFor(["day", "night"], "dark")).toBe("day");
    expect(modeFor([], undefined)).toBe("light");
  });
});

describe("a waiting change in the card", () => {
  const proposed = file([
    { id: "p1", name: "Flows", screens: [{ ...signIn, name: "Sign in again" }, home] },
  ]);

  test("names the screens it changes by their proposed names", () => {
    expect(changedWhat({ screens: ["sign-in"], tokens: 0 }, onePage, proposed)).toBe(
      "Sign in again",
    );
    expect(changedWhat({ screens: ["a", "b", "c", "d", "e"], tokens: 0 }, onePage, proposed)).toBe(
      "a, b, c and 2 more",
    );
  });

  test("names tokens, or links and settings, when no screen changed", () => {
    expect(changedWhat({ screens: [], tokens: 2 }, onePage, proposed)).toBe("the file's tokens");
    expect(changedWhat({ screens: [], tokens: 0 }, onePage, proposed)).toBe("links and settings");
  });

  test("compares the shown screen when the change touches it, else the first it changes", () => {
    expect(compareScreen({ screens: ["home", "sign-in"] }, "sign-in")).toBe("sign-in");
    expect(compareScreen({ screens: ["home"] }, "sign-in")).toBe("home");
    expect(compareScreen({ screens: [] }, "sign-in")).toBe("sign-in");
  });

  test("offers Undo only while the file is at the revision Keep made", () => {
    expect(canUndoKeep({ rev: 5 }, 5)).toBe(true);
    expect(canUndoKeep({ rev: 5 }, 6)).toBe(false);
    expect(canUndoKeep(undefined, 5)).toBe(false);
  });
});
