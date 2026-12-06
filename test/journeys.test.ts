import { describe, expect, test } from "vitest";
import { tryAnswer } from "../src/answers-try.js";
import { journeyList, replayAnswer } from "../src/journeys.js";
import { applyOps } from "../src/model/edit.js";
import {
  extendPath,
  hasMoves,
  journeyOf,
  pathFrom,
  suggestName,
} from "../src/model/journey-record.js";
import { journeysReadme, journeyTests } from "../src/model/journey-tests.js";
import { journeyIn, replay } from "../src/model/journeys.js";
import { mergeDocs } from "../src/model/merge.js";
import {
  event,
  follow,
  type PlayState,
  playNow,
  press,
  startPlay,
  typed,
} from "../src/model/play.js";
import type { DesignFile, Journey, JourneyStep, Link, Node, Screen } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const frame = (id: string, children: Node[] = []): Node => ({ id, type: "frame", children });
const text = (id: string, words = id): Node => ({ id, type: "text", text: words });
const screen = (id: string, name: string, children: Node[], extra: Partial<Screen> = {}) =>
  ({ id, name, w: 390, h: 844, x: 0, y: 0, root: frame("root", children), ...extra }) as Screen;

const links: Link[] = [
  { from: { screen: "pairing", layer: "paste" }, to: { screen: "pairing", state: "reaching" } },
  {
    from: { screen: "pairing", state: "reaching" },
    on: "after",
    after: 2000,
    to: { screen: "pairing", state: "failed" },
  },
  {
    from: { screen: "pairing", state: "reaching" },
    on: "event",
    event: "Computer answered",
    to: { screen: "home" },
  },
  {
    from: { screen: "pairing", state: "failed", layer: "retry" },
    to: { screen: "pairing", state: "reaching" },
  },
  {
    from: { screen: "pairing", state: "failed" },
    on: "event",
    event: "Not now",
    to: { screen: "home" },
  },
  { from: { screen: "home", layer: "hello" }, to: null },
];

const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  start: { screen: "pairing" },
  links,
  pages: [
    {
      id: "main",
      name: "Pairing",
      screens: [
        screen(
          "pairing",
          "Pairing",
          [
            { id: "code", type: "field", remember: "name", placeholder: "Code" },
            text("paste", "Paste"),
            { ...text("retry", "Try again"), hidden: true },
          ],
          {
            states: [
              { id: "reaching", name: "Reaching", delta: {} },
              {
                id: "failed",
                name: "Failed",
                delta: { edit: [{ id: "retry", delta: { set: { hidden: null } } }] },
              },
            ],
          },
        ),
        screen("home", "Home", [{ id: "hello", type: "text", text: "Hi", shows: "name" }]),
      ],
    },
  ],
};

/** Play moves through the model as Try it does, keeping the path. */
function play(moves: ((state: PlayState) => [JourneyStep, PlayState])[]) {
  let state = startPlay(file, { screen: "pairing" }) as PlayState;
  let path = pathFrom(state.step);
  for (const move of moves) {
    const [action, next] = move(state);
    path = extendPath(path, action as never, state, next, file);
    state = next;
  }
  return { state, path };
}

const pressed = (layer: string) => (s: PlayState) =>
  [{ press: layer }, press(file, s, layer)] as [JourneyStep, PlayState];
const waited = (s: PlayState) => {
  const timer = playNow(file, s).timers[0];
  if (!timer) throw new Error("no timer");
  return [{ wait: timer.ms }, follow(file, s, timer.link)] as [JourneyStep, PlayState];
};
const typedInto = (into: string, words: string) => (s: PlayState) =>
  [{ type: words, into }, typed(s, into, words)] as [JourneyStep, PlayState];

describe("recording", () => {
  test("a fail, retry, home path replays and passes", () => {
    const { path } = play([
      typedInto("name", "Mi"),
      typedInto("name", "Mira"),
      pressed("paste"),
      waited,
      pressed("retry"),
      (s) => [{ event: "Computer answered" }, event(file, s, "Computer answered")],
    ]);
    expect(path.steps).toEqual([
      { type: "Mira", into: "name" },
      { press: "paste" },
      { expect: { screen: "pairing", state: "reaching" } },
      { wait: 2000 },
      { expect: { screen: "pairing", state: "failed" } },
      { press: "retry" },
      { expect: { screen: "pairing", state: "reaching" } },
      { event: "Computer answered" },
      { expect: { screen: "home" } },
    ]);
    const journey = journeyOf(file, path, "  Fail, retry, home ");
    expect(journey).toMatchObject({ id: "fail-retry-home", name: "Fail, retry, home" });
    expect(replay(file, journey)).toEqual({ passed: true, steps: 9 });
    const saved = applyOps(file, [{ op: "journey", ...journey }]);
    expect(saved.ok).toBe(true);
  });

  test("a press that leads nowhere isn't recorded; a finish is", () => {
    const { path } = play([pressed("hello"), (s) => [{ event: "Later" }, event(file, s, "Later")]]);
    expect(hasMoves(path)).toBe(false);
    const { path: done } = play([
      pressed("paste"),
      (s) => [{ event: "Computer answered" }, event(file, s, "Computer answered")],
      pressed("hello"),
    ]);
    expect(done.steps.at(-1)).toEqual({ expect: { screen: "home", finished: true } });
    expect(suggestName(file, done)).toBe("Pairing to Home");
  });

  test("names stay unique", () => {
    const { path } = play([pressed("paste")]);
    const first = journeyOf(file, path, "Paste");
    const withOne = { ...file, journeys: [first] };
    expect(journeyOf(withOne, path, "Paste").id).toBe("paste-2");
  });
});

const failRetryHome: Journey = {
  id: "fail-retry-home",
  name: "Fail, retry, home",
  from: { screen: "pairing" },
  steps: [
    { press: "paste" },
    { expect: { screen: "pairing", state: "reaching" } },
    { wait: 2000 },
    { expect: { screen: "pairing", state: "failed", layer: "retry", text: "Try again" } },
    { press: "retry" },
    { expect: { screen: "pairing", state: "reaching" } },
    { event: "Computer answered" },
    { expect: { screen: "home" } },
  ],
};

describe("replay", () => {
  test("a broken link names the failing step, what was expected and seen", () => {
    const broken = {
      ...file,
      links: links.filter((link) => link.from.layer !== "retry"),
    };
    expect(replay(broken, failRetryHome)).toEqual({
      passed: false,
      at: 5,
      expected: "retry to lead on from Pairing · Failed",
      saw: "retry leads nowhere on Pairing · Failed",
      where: { screen: "pairing", state: "failed" },
    });
    const answer = replayAnswer(broken, failRetryHome);
    expect(answer).toMatchObject({
      failed: { step: 5, did: "Press retry", on: "Pairing · Failed" },
      before: ["Press paste", "Pairing · Reaching", "Wait 2 s", expect.any(String)],
    });
  });

  test("a slower timer, a missing event, a wrong word and a gone start each fail", () => {
    const slower = {
      ...file,
      links: links.map((link) => (link.on === "after" ? { ...link, after: 5000 } : link)),
    };
    expect(replay(slower, failRetryHome)).toMatchObject({ at: 3, saw: "its timer takes 5 s" });
    const quiet = { ...file, links: links.filter((link) => link.on !== "event") };
    expect(replay(quiet, failRetryHome)).toMatchObject({ at: 7, saw: "it waits for no event" });
    const words = {
      ...failRetryHome,
      steps: [{ press: "paste" }, { wait: 2000 }, { event: "Later" }],
    } as Journey;
    expect(replay(file, words)).toMatchObject({ at: 3, saw: "it waits for Not now" });
    const gone = { ...failRetryHome, from: { screen: "welcome" } };
    expect(replay(file, gone)).toMatchObject({ passed: false, at: 0 });
  });

  test("typed words show where a text shows them", () => {
    const journey: Journey = {
      id: "typed",
      name: "Typed",
      from: { screen: "pairing" },
      steps: [
        { type: "Mira", into: "code" },
        { press: "paste" },
        { event: "Computer answered" },
        { expect: { screen: "home", layer: "hello", text: "Mira" } },
      ],
    };
    expect(replay(file, journey)).toEqual({ passed: true, steps: 4 });
    const wrong = { ...journey, steps: [...journey.steps.slice(1)] };
    expect(replay(file, wrong)).toMatchObject({ at: 3, saw: 'hello reads "Hi"' });
  });

  test("the list names each journey with its steps and how it does now", () => {
    const withJourney = { ...file, journeys: [failRetryHome] };
    expect(journeyList(withJourney)).toMatchObject({
      journeys: [{ id: "fail-retry-home", steps: 8, now: "passes" }],
    });
    expect(journeyIn(withJourney, "Fail, retry, home")).toBe(failRetryHome);
    expect(journeyList(file)).toMatchObject({ journeys: "none" });
  });

  test("try names journeys that no longer pass after an edit", () => {
    const withJourney = { ...file, journeys: [failRetryHome] };
    expect(tryAnswer(withJourney, undefined)).not.toHaveProperty("journeys");
    const edited = applyOps(withJourney, [
      { op: "unlink", from: { screen: "pairing", state: "failed", layer: "retry" } },
    ]);
    if (!edited.ok) throw new Error("edit refused");
    expect(tryAnswer(edited.file, undefined)).toMatchObject({
      journeys: { failing: ["Fail, retry, home: step 5"] },
    });
  });
});

describe("journey ops", () => {
  const refused = (journey: Partial<Journey>) => {
    const result = applyOps(file, [{ op: "journey", ...failRetryHome, ...journey } as never]);
    return result.ok ? "" : result.problems[0]?.message;
  };

  test("a press names a layer of the step it is on", () => {
    expect(refused({ steps: [{ press: "nope" }] })).toMatch(/nope isn't a layer of Pairing/);
    expect(refused({ steps: [{ type: "x", into: "pin" }] })).toMatch(/has no field pin/);
  });

  test("an expectation names a reachable step", () => {
    const lonely = {
      ...file,
      pages: [
        {
          ...file.pages[0],
          screens: [...(file.pages[0]?.screens ?? []), screen("lost", "Lost", [])],
        },
      ],
    } as DesignFile;
    const result = applyOps(lonely, [
      { op: "journey", ...failRetryHome, steps: [{ expect: { screen: "lost" } }] },
    ]);
    expect(result.ok ? "" : result.problems[0]?.message).toMatch(/Lost can't be reached/);
    expect(refused({ steps: [{ expect: { screen: "home", state: "x" } }] })).toMatch(
      /x isn't a state of Home/,
    );
  });

  test("a step's shape is checked, and a journey is replaced and removed by ID", () => {
    expect(refused({ steps: [{ tap: "paste" } as never] })).toMatch(/give one of press/);
    expect(refused({ steps: [] })).toMatch(/at least one step/);
    expect(refused({ name: "Home\nawait page.close()" })).toMatch(/name: one line/);
    const added = applyOps(file, [{ op: "journey", ...failRetryHome }]);
    if (!added.ok) throw new Error("refused");
    const renamed = applyOps(added.file, [{ op: "journey", ...failRetryHome, name: "Retry" }]);
    if (!renamed.ok) throw new Error("refused");
    expect(renamed.file.journeys?.map((item) => item.name)).toEqual(["Retry"]);
    const removed = applyOps(renamed.file, [{ op: "remove_journey", id: failRetryHome.id }]);
    expect(removed.ok && removed.file.journeys).toBeUndefined();
    const again = applyOps(file, [{ op: "remove_journey", id: "gone" }]);
    expect(again.ok).toBe(false);
  });

  test("a later edit may break a journey without being refused", () => {
    const withJourney = { ...file, journeys: [failRetryHome] };
    const result = applyOps(withJourney, [{ op: "remove_screen", id: "home" }]);
    expect(result.ok).toBe(true);
  });

  test("the file check refuses a malformed journey", () => {
    const bad = {
      ...file,
      journeys: [{ id: "x", name: "X", from: { screen: "pairing" }, steps: [1] }],
    };
    const result = checkFile(bad);
    expect(result.ok ? "" : result.problems[0]?.message).toMatch(/steps\[0\]/);
    expect(checkFile({ ...file, journeys: [failRetryHome] }).ok).toBe(true);
  });
});

describe("merge", () => {
  test("two people's journeys are both kept; one changed on both sides clashes", () => {
    const base = { ...file, journeys: [failRetryHome] };
    const mine = { ...failRetryHome, id: "mine", name: "Mine" };
    const theirs = { ...failRetryHome, id: "theirs", name: "Theirs" };
    const merged = mergeDocs(
      base,
      { ...base, journeys: [failRetryHome, mine] },
      { ...base, journeys: [failRetryHome, theirs] },
    );
    expect(merged.doc.journeys?.map((item) => item.id).sort()).toEqual([
      "fail-retry-home",
      "mine",
      "theirs",
    ]);
    expect(merged.clashes).toEqual([]);
    const clash = mergeDocs(
      base,
      { ...base, journeys: [{ ...failRetryHome, name: "A" }] },
      { ...base, journeys: [{ ...failRetryHome, name: "B" }] },
    );
    expect(clash.clashes).toEqual(["journey A"]);
    const dropped = mergeDocs(base, { ...base, journeys: [] }, base);
    expect(dropped.doc.journeys).toBeUndefined();
  });
});

describe("journeys as tests", () => {
  test("each journey prints as a Playwright test on test IDs", () => {
    const typedJourney: Journey = {
      id: "typed",
      name: "Typed",
      from: { screen: "pairing" },
      steps: [{ type: "Mira", into: "name" }, ...failRetryHome.steps],
    };
    const [one] = journeyTests({ ...file, journeys: [typedJourney] });
    expect(one?.path).toBe("tests/journeys/typed.spec.ts");
    const lines = one?.text.split("\n") ?? [];
    expect(lines).toContain('import { expect, test } from "@playwright/test";');
    expect(lines).toContain("  await page.clock.install();");
    expect(lines).toContain('  await page.goto("/?screen=pairing");');
    expect(lines).toContain(
      '  await page.locator("[data-screen=\\"pairing\\"][data-state=\\"default\\"]").getByTestId("code").fill("Mira");',
    );
    expect(lines).toContain("  await page.clock.runFor(2000); // 2 s");
    expect(lines).toContain(
      '  await expect(page.locator("[data-screen=\\"pairing\\"][data-state=\\"failed\\"]").getByTestId("retry")).toHaveText("Try again");',
    );
    expect(one?.text).toContain('"screens:event", { detail: name })), "Computer answered");');
    expect(journeysReadme({ ...file, journeys: [typedJourney] })).toMatch(
      /## Journeys[\s\S]*typed\.spec\.ts/,
    );
    expect(journeysReadme(file)).toBe("");
    const [sneaky] = journeyTests({
      ...file,
      journeys: [{ ...typedJourney, name: "Typed\nprocess.exit(1)" }],
    });
    expect(sneaky?.text.split("\n")[0]).toBe(
      "// Typed process.exit(1): recorded in Screens, from Pairing.",
    );
  });
});
