// Wide-width play, checks, and state validation: Try it at a wide width, checks
// over samples, width changes on repeated rows, arrow keys at a breakpoint, and one rule
// for when a flow is finished.
import { describe, expect, test } from "vitest";
import { runChecks } from "../src/model/checks-run.js";
import { extendPath, pathFrom } from "../src/model/journey-record.js";
import { replay } from "../src/model/journeys.js";
import { isFinished, playNow, press, startPlay } from "../src/model/play.js";
import { linksAt } from "../src/model/routes.js";
import { findNode } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { shownAt } from "../src/model/widths.js";
import { keyNudge } from "../ui/editor/hand.js";

const screen = (id: string, root: Node, more: Partial<Screen> = {}): Screen => ({
  id,
  name: id[0]?.toUpperCase() + id.slice(1),
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
  ...more,
});

const fileOf = (screens: readonly Screen[], more: Partial<DesignFile> = {}): DesignFile => ({
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [{ id: "p1", name: "Flows", screens }],
  ...more,
});

const frame = (id: string, children: readonly Node[] = [], more: Partial<Node> = {}): Node => ({
  id,
  type: "frame",
  ...(children.length > 0 && { children }),
  ...more,
});

describe("Try it at a wide width", () => {
  // Buy shows only at Desk: hidden at the screen's own width.
  const shop = fileOf(
    [
      screen(
        "shop",
        frame("root", [frame("buy", [], { hidden: true, at: { desk: { hidden: false } } })]),
        {
          widths: [390, 1024],
        },
      ),
      screen("done", frame("root"), { ends: true }),
    ],
    {
      breakpoints: { desk: 1024 },
      links: [{ from: { screen: "shop", layer: "buy" }, to: { screen: "done" } }],
    },
  );

  test("a control shown only at Desk leads on when playing at Desk", () => {
    const begun = startPlay(shop, { screen: "shop" });
    if (!begun) throw new Error("no start");
    expect(playNow(shop, begun).pressable.has("buy")).toBe(false);
    expect(playNow(shop, begun, 1024).pressable.has("buy")).toBe(true);
    expect(press(shop, begun, "buy", 1024).step.screen).toBe("done");
    expect(press(shop, begun, "buy").step.screen).toBe("shop");
    expect(linksAt(shop, { screen: "shop" }, { width: 1024 })).toHaveLength(1);
  });

  test("a width the screen isn't drawn at plays at its own width", () => {
    const only = fileOf(
      [
        { ...(shop.pages[0]?.screens[0] as Screen), widths: [390] },
        ...(shop.pages[0]?.screens.slice(1) ?? []),
      ],
      { breakpoints: shop.breakpoints, links: shop.links },
    );
    const begun = startPlay(only, { screen: "shop" });
    if (!begun) throw new Error("no start");
    expect(playNow(only, begun, 1024).pressable.has("buy")).toBe(false);
  });
});

describe("checks over samples", () => {
  const people = fileOf(
    [
      screen(
        "list",
        frame("root", [
          frame("rows", [frame("row", [{ id: "name", type: "text", text: "{data.name}" }])], {
            repeat: "people",
          }),
        ]),
      ),
      screen("person", frame("root"), { ends: true }),
    ],
    {
      data: { people: { Empty: [], One: [{ name: "Mira" }] } },
      links: [{ from: { screen: "list", layer: "row" }, to: { screen: "person" } }],
      checks: [
        {
          id: "rows-lead",
          says: "A row leads to the person",
          scope: { screen: "list" },
          expect: { layer: "row", pressable: true },
        },
      ],
    },
  );

  test("a row's press link counts in the sample that draws the row", () => {
    const [result] = runChecks(people);
    // Empty draws no row, so it fails there; One draws it with its link.
    expect(result?.why?.join(" ")).toContain("Empty");
    expect(result?.why?.join(" ")).not.toContain("One");
  });

  test("links follow the sample asked for", () => {
    expect(linksAt(people, { screen: "list" })).toHaveLength(0);
    expect(linksAt(people, { screen: "list" }, { choice: "One" })).toHaveLength(1);
  });
});

describe("width changes on repeated rows", () => {
  const team = fileOf(
    [
      screen(
        "team",
        frame("root", [
          frame(
            "rows",
            [
              {
                id: "line",
                type: "text",
                text: "{data.name}",
                at: { desk: { text: "{data.name} · {data.role}" } },
              },
            ],
            { repeat: "people" },
          ),
        ]),
        { widths: [390, 1024] },
      ),
    ],
    {
      breakpoints: { desk: 1024 },
      data: {
        people: {
          Two: [
            { name: "Mira", role: "Lead" },
            { name: "Tomas", role: "Design" },
          ],
        },
      },
    },
  );
  const team1 = team.pages[0]?.screens[0] as Screen;

  test("words set at Desk bind each row's data", () => {
    const wide = shownAt(team, team1, { width: 1024 });
    expect(findNode(wide, "line")?.text).toBe("Mira · Lead");
    expect(findNode(wide, "line#2")?.text).toBe("Tomas · Design");
    expect(findNode(shownAt(team, team1), "line")?.text).toBe("Mira");
  });
});

describe("arrow keys at a breakpoint", () => {
  const tree = frame("root", [
    { id: "chip", type: "frame", left: 10, top: 20, at: { desk: { left: 200 } } },
    frame("a"),
    frame("b"),
  ]);
  const file = { breakpoints: { desk: 1024 } };
  const scope = { screen: "home" };

  test("a pinned layer moves from where Desk draws it", () => {
    expect(keyNudge({ tree, file, base: 390, width: 1024 }, scope, "chip", 1, 0)).toEqual({
      ops: [{ op: "set", screen: "home", layers: ["chip"], fields: { left: 201 } }],
    });
    expect(keyNudge({ tree, file, base: 390 }, scope, "chip", 1, 0)).toEqual({
      ops: [{ op: "set", screen: "home", layers: ["chip"], fields: { left: 11 } }],
    });
  });

  test("a layer in a layout keeps its place at a breakpoint, and says why", () => {
    const atDesk = keyNudge({ tree, file, base: 390, width: 1024 }, scope, "a", 0, 1);
    expect(atDesk).toMatchObject({ note: expect.stringMatching(/every width/) });
    expect(atDesk).not.toHaveProperty("ops");
    expect(keyNudge({ tree, file, base: 390 }, scope, "a", 0, 1)).toEqual({
      ops: [{ op: "move", screen: "home", layer: "a", parent: "root", at: 2 }],
    });
  });
});

describe("one rule for finished", () => {
  const flow = fileOf(
    [screen("home", frame("root", [frame("go")])), screen("thanks", frame("root"), { ends: true })],
    {
      start: { screen: "home" },
      links: [{ from: { screen: "home", layer: "go" }, to: { screen: "thanks" } }],
    },
  );

  test("an end with no way on is finished for Try it, recording and replay alike", () => {
    const begun = startPlay(flow);
    if (!begun) throw new Error("no start");
    const there = press(flow, begun, "go");
    expect(playNow(flow, there).finished).toBe(true);
    expect(isFinished(flow, there)).toBe(true);
    const path = extendPath(pathFrom(begun.step), { press: "go" }, begun, there, flow);
    expect(path.steps.at(-1)).toEqual({ expect: { screen: "thanks", finished: true } });
    const result = replay(flow, {
      id: "j",
      name: "Thanks",
      from: { screen: "home" },
      steps: path.steps,
    });
    expect(result).toEqual({ passed: true, steps: 2 });
  });
});
