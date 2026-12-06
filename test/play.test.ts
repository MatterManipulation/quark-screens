import { describe, expect, test } from "vitest";
import {
  back,
  event,
  follow,
  goTo,
  type PlayState,
  playNow,
  press,
  restart,
  startPlay,
  timerFired,
  typed,
} from "../src/model/play.js";
import type { DesignFile, Link, Node, Screen } from "../src/model/types.js";
import { fitScale } from "../ui/play/useFit.js";

const frame = (id: string, children: Node[] = []): Node => ({ id, type: "frame", children });
const text = (id: string): Node => ({ id, type: "text", text: id });

const screen = (id: string, name: string, children: Node[], extra: Partial<Screen> = {}) =>
  ({ id, name, w: 390, h: 844, x: 0, y: 0, root: frame("root", children), ...extra }) as Screen;

const links: Link[] = [
  { from: { screen: "welcome", layer: "start" }, to: { screen: "scan" } },
  { from: { screen: "welcome", layer: "ghost" }, to: { screen: "nowhere" } },
  { from: { screen: "scan" }, on: "event", event: "Code read", to: { screen: "reach" } },
  { from: { screen: "scan", layer: "cancel" }, to: "back" },
  { from: { screen: "reach" }, on: "after", after: 1500, to: { screen: "reach", state: "slow" } },
  { from: { screen: "reach" }, on: "after", after: 400, to: { screen: "done" } },
  {
    from: { screen: "reach", state: "slow" },
    on: "event",
    event: "Computer answered",
    to: { screen: "done" },
  },
  { from: { screen: "reach", state: "slow" }, label: "Try again", to: { screen: "reach" } },
  { from: { screen: "done", layer: "finish" }, to: null },
];

const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  start: { screen: "welcome" },
  links,
  pages: [
    {
      id: "main",
      name: "Pairing",
      screens: [
        screen("welcome", "Welcome", [text("start"), text("ghost")]),
        screen("scan", "Scan", [text("cancel"), { id: "hint", type: "text", hidden: true }]),
        screen("reach", "Reaching the computer", [text("dots")], {
          states: [{ id: "slow", name: "Taking long", delta: {} }],
        }),
        screen("done", "Paired", [text("finish")]),
        screen("lost", "Lost", [text("nothing")]),
        screen("over", "All set", [], { ends: true }),
      ],
    },
  ],
};

const started = () => startPlay(file) as PlayState;

describe("startPlay", () => {
  test("starts at the file's start", () => {
    const state = started();
    expect(state.step).toEqual({ screen: "welcome" });
    expect(state.history).toEqual([]);
    expect(state.finished).toBe(false);
  });

  test("starts at a given step when it exists, else the start", () => {
    expect(startPlay(file, { screen: "reach", state: "slow" })?.step).toEqual({
      screen: "reach",
      state: "slow",
    });
    expect(startPlay(file, { screen: "reach", state: "default" })?.step).toEqual({
      screen: "reach",
    });
    expect(startPlay(file, { screen: "missing" })?.step).toEqual({ screen: "welcome" });
    expect(startPlay(file, { screen: "reach", state: "gone" })?.step).toEqual({
      screen: "welcome",
    });
  });

  test("falls back to the first screen, and to nothing for an empty file", () => {
    const { start: _start, ...rest } = file;
    expect(startPlay(rest as DesignFile)?.step).toEqual({ screen: "welcome" });
    expect(startPlay({ ...file, start: undefined, pages: [] })).toBeUndefined();
    expect(startPlay({ ...file, start: { screen: "deleted" } })?.step).toEqual({
      screen: "welcome",
    });
  });
});

describe("press", () => {
  test("follows a press link and keeps history", () => {
    const state = press(file, started(), "start");
    expect(state.step).toEqual({ screen: "scan" });
    expect(state.history).toEqual([{ screen: "welcome" }]);
    expect(state.visit).toBe(1);
  });

  test("ignores a layer with no link and a link to a missing screen", () => {
    const state = started();
    expect(press(file, state, "nothing")).toBe(state);
    expect(press(file, state, "ghost")).toBe(state);
    expect(playNow(file, state).pressable).toEqual(new Set(["start"]));
  });

  test("names each pressable layer by its first link label", () => {
    const labelled: DesignFile = {
      ...file,
      links: [
        { from: { screen: "welcome", layer: "start" }, label: "Begin", to: { screen: "scan" } },
        ...(file.links ?? []),
      ],
    };
    expect(playNow(labelled, started()).labels).toEqual(new Map([["start", "Begin"]]));
  });

  test("a back link pops history", () => {
    const state = press(file, press(file, started(), "start"), "cancel");
    expect(state.step).toEqual({ screen: "welcome" });
    expect(state.history).toEqual([]);
  });

  test("a back link with nothing before it is not a way on", () => {
    const state = startPlay(file, { screen: "scan" }) as PlayState;
    expect(playNow(file, state).pressable.has("cancel")).toBe(false);
    expect(press(file, state, "cancel")).toBe(state);
  });

  test("a link to null finishes; nothing more can be pressed", () => {
    const state = press(file, startPlay(file, { screen: "done" }) as PlayState, "finish");
    expect(state.finished).toBe(true);
    const now = playNow(file, state);
    expect(now.finished).toBe(true);
    expect(now.deadEnd).toBe(false);
    expect(now.pressable.size).toBe(0);
    expect(press(file, state, "finish")).toBe(state);
  });
});

describe("events and timers", () => {
  test("an outside event shows its words and moves on", () => {
    const state = press(file, started(), "start");
    const now = playNow(file, state);
    expect(now.prompts.map((p) => p.words)).toEqual(["Code read"]);
    expect(event(file, state, "Code read").step).toEqual({ screen: "reach" });
    expect(event(file, state, "Something else")).toBe(state);
  });

  test("timers come soonest first and the soonest fires", () => {
    const state = startPlay(file, { screen: "reach" }) as PlayState;
    const now = playNow(file, state);
    expect(now.timers.map((t) => t.ms)).toEqual([400, 1500]);
    expect(now.deadEnd).toBe(false);
    expect(timerFired(file, state, state.visit).step).toEqual({ screen: "done" });
  });

  test("a state's own links replace Default's; a link with no layer is a Continue-like prompt", () => {
    const state = startPlay(file, { screen: "reach", state: "slow" }) as PlayState;
    const now = playNow(file, state);
    expect(now.stateName).toBe("Taking long");
    expect(now.screenName).toBe("Reaching the computer");
    expect(now.prompts.map((p) => p.words)).toEqual(["Computer answered", "Try again"]);
    const again = now.prompts[1];
    expect(again && follow(file, state, again.link).step).toEqual({ screen: "reach" });
  });

  test("one unnamed loose link reads Continue; several name where they go", () => {
    const loose: DesignFile = {
      ...file,
      links: [{ from: { screen: "lost" }, to: { screen: "done" } }],
    };
    const state = startPlay(loose, { screen: "lost" }) as PlayState;
    expect(playNow(loose, state).prompts.map((p) => p.words)).toEqual(["Continue"]);
    const two: DesignFile = {
      ...file,
      links: [
        { from: { screen: "lost" }, to: { screen: "done" } },
        { from: { screen: "lost" }, to: { screen: "reach", state: "slow" } },
        { from: { screen: "lost" }, to: null },
      ],
    };
    expect(playNow(two, state).prompts.map((p) => p.words)).toEqual([
      "Go to Paired",
      "Go to Taking long",
      "Finish",
    ]);
  });

  test("a timer armed on an earlier arrival does nothing", () => {
    const armed = startPlay(file, { screen: "reach" }) as PlayState;
    // The person left before it went off, then came back to the same step.
    const left = goTo(file, armed, "done");
    const returned = back(left);
    expect(returned.step).toEqual(armed.step);
    expect(timerFired(file, left, armed.visit)).toBe(left);
    expect(timerFired(file, returned, armed.visit)).toBe(returned);
    expect(timerFired(file, returned, returned.visit).step).toEqual({ screen: "done" });
  });

  test("a timer or event leading back to the step it is on is not a way on", () => {
    const slowStep = { screen: "reach", state: "slow" };
    const looped: DesignFile = {
      ...file,
      links: [
        { from: { screen: "reach" }, on: "after", after: 400, to: slowStep },
        { from: { screen: "reach" }, on: "event", event: "Ping", to: slowStep },
        { from: { screen: "reach", layer: "dots" }, to: slowStep },
      ],
    };
    const slow = startPlay(looped, slowStep) as PlayState;
    expect(playNow(looped, slow).timers).toEqual([]);
    expect(playNow(looped, slow).prompts).toEqual([]);
    expect(event(looped, slow, "Ping")).toBe(slow);
    expect(timerFired(looped, slow, slow.visit)).toBe(slow);
    // A pressed layer may loop back: a retry that restarts the step's timers.
    expect(playNow(looped, slow).pressable).toEqual(new Set(["dots"]));
    expect(press(looped, slow, "dots").visit).toBe(slow.visit + 1);
    const plain = startPlay(looped, { screen: "reach" }) as PlayState;
    expect(playNow(looped, plain).timers.map((t) => t.ms)).toEqual([400]);
  });

  test("a timer with nothing to fire leaves the state alone", () => {
    const state = started();
    expect(timerFired(file, state, state.visit)).toBe(state);
  });
});

describe("ends and dead ends", () => {
  test("a step with no way on that isn't an end is a dead end", () => {
    const now = playNow(file, startPlay(file, { screen: "lost" }) as PlayState);
    expect(now.deadEnd).toBe(true);
    expect(now.finished).toBe(false);
  });

  test("an end with no way on reads as finished, not stuck", () => {
    const now = playNow(file, startPlay(file, { screen: "over" }) as PlayState);
    expect(now.ends).toBe(true);
    expect(now.deadEnd).toBe(false);
    expect(now.finished).toBe(true);
  });
});

describe("back, restart, goTo, typed", () => {
  test("back from Finished returns to the step that finished", () => {
    const done = press(file, press(file, started(), "start"), "cancel");
    const finished = press(file, goTo(file, done, "done"), "finish");
    expect(playNow(file, finished).canBack).toBe(true);
    const resumed = back(finished);
    expect(resumed.finished).toBe(false);
    expect(resumed.step).toEqual({ screen: "done" });
    expect(back(resumed).step).toEqual({ screen: "welcome" });
  });

  test("back at the start changes nothing", () => {
    const state = started();
    expect(back(state)).toBe(state);
    expect(playNow(file, state).canBack).toBe(false);
  });

  test("restart returns to where playing began and forgets typing", () => {
    const begun = startPlay(file, { screen: "scan" }) as PlayState;
    const moved = typed(event(file, begun, "Code read"), "name", "Mira");
    const fresh = restart(moved);
    expect(fresh.step).toEqual({ screen: "scan" });
    expect(fresh.history).toEqual([]);
    expect(fresh.values).toEqual({});
    expect(fresh.visit).toBeGreaterThan(moved.visit);
  });

  test("goTo jumps to a real step and ignores a missing one", () => {
    const state = started();
    const there = goTo(file, state, "reach", "slow");
    expect(there.step).toEqual({ screen: "reach", state: "slow" });
    expect(there.history).toEqual([{ screen: "welcome" }]);
    expect(goTo(file, state, "missing")).toBe(state);
  });

  test("typed keeps values immutably and skips a no-op", () => {
    const state = started();
    const next = typed(state, "name", "Tomas");
    expect(next.values).toEqual({ name: "Tomas" });
    expect(state.values).toEqual({});
    expect(typed(next, "name", "Tomas")).toBe(next);
  });

  test("the step key changes on every arrival, even at the same step", () => {
    const state = startPlay(file, { screen: "reach", state: "slow" }) as PlayState;
    const again = playNow(file, state).prompts[1];
    const looped = again ? follow(file, follow(file, state, again.link), again.link) : state;
    expect(playNow(file, state).key).not.toBe(playNow(file, looped).key);
  });

  test("a hidden layer's press link is not offered", () => {
    const hidden: DesignFile = {
      ...file,
      links: [{ from: { screen: "scan", layer: "hint" }, to: { screen: "done" } }],
    };
    const state = startPlay(hidden, { screen: "scan" }) as PlayState;
    expect(playNow(hidden, state).pressable.size).toBe(0);
    expect(playNow(hidden, state).deadEnd).toBe(true);
  });
});

describe("fitScale", () => {
  test("keeps real size when it fits, never scales up", () => {
    expect(fitScale({ w: 2000, h: 2000 }, 390, 844)).toBe(1);
    expect(fitScale(undefined, 390, 844)).toBe(1);
  });

  test("scales down to the tighter side, to a whole-pixel width", () => {
    const scale = fitScale({ w: 1000, h: 733 }, 390, 844);
    expect(Number.isInteger(390 * scale)).toBe(true);
    expect(844 * scale).toBeLessThanOrEqual(733);
    expect(fitScale({ w: 195, h: 5000 }, 390, 844)).toBe(0.5);
  });

  test("a page that grows with its content fits by width alone", () => {
    expect(fitScale({ w: 600, h: 100 }, 1200, undefined)).toBe(0.5);
  });
});
