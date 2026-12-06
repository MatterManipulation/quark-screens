// @vitest-environment jsdom
// Narrow widths and the phone: the sidebar's width at half a screen, one screen at a time,
// the ways on as a few chips and More, notes pinned on what a person presses.
import { testFrame } from "@matter/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { PlayNow, Prompt } from "../src/model/play.js";
import type { DesignFile, Link, Screen } from "../src/model/types.js";
import { pinSpot, pressableLayers, pressedLayer } from "../ui/editor/comments/pin-place.js";
import { PhoneDock } from "../ui/editor/Dock.js";
import { sidebarWidthFor, stepScreen } from "../ui/editor/narrow.js";
import { WayOn } from "../ui/play/WayOn.js";
import { splitWays } from "../ui/play/ways.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: Quiet });
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});
function draw(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

const screen = (id: string): Screen => ({
  id,
  name: id,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [] },
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    { id: "a", name: "Pairing", screens: [screen("scanner"), screen("paste")] },
    { id: "b", name: "Home", screens: [screen("home")] },
  ],
};

describe("half a screen", () => {
  test("the sidebar narrows so the board keeps at least half the window", () => {
    // A 960 px window's layout is about 934 px: 147 + 320 leaves the board 467.
    const room = 934;
    const sidebar = sidebarWidthFor(room, true);
    expect(room - sidebar - 320).toBeGreaterThanOrEqual(room / 2);
    expect(sidebarWidthFor(1900, true)).toBe(180);
    // Never under what a sidebar reads at; with no panel beside, it keeps its width.
    expect(sidebarWidthFor(700, true)).toBe(140);
    expect(sidebarWidthFor(844, false)).toBe(180);
    expect(sidebarWidthFor(Number.POSITIVE_INFINITY, true)).toBe(180);
  });
});

describe("one screen at a time", () => {
  test("previous and next walk every page's screens in order, and stop at the ends", () => {
    expect(stepScreen(file, "paste", 1)?.id).toBe("home");
    expect(stepScreen(file, "home", -1)?.id).toBe("paste");
    expect(stepScreen(file, "scanner", -1)).toBeUndefined();
    expect(stepScreen(file, "home", 1)).toBeUndefined();
    // Nothing chosen yet: the first screen is the one on show, so next is the second.
    expect(stepScreen(file, undefined, 1)?.id).toBe("scanner");
  });

  test("the phone's dock leads with Try it and steps between screens", () => {
    const frame = testFrame({ compact: true });
    let tried = 0;
    let went = 0;
    const page = draw(
      frame.wrap(
        <PhoneDock
          lead={{ label: "Try it", icon: "run", onSelect: () => tried++ }}
          onPrevious={undefined}
          onNext={() => went++}
          canInsert
          onAddScreen={() => {}}
          onInsert={() => {}}
          commenting={false}
          hasOpenNotes={false}
          onComment={() => {}}
        />,
      ),
    );
    expect(frame.actions().dock?.label).toBe("Try it");
    const named = (label: string) =>
      page.ownerDocument.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(named("Previous screen")?.disabled).toBe(true);
    act(() => named("Next screen")?.click());
    expect(went).toBe(1);
    expect(named("Add")).not.toBeNull();
    expect(named("Comment")).not.toBeNull();
    expect(tried).toBe(0);
  });

  test("off a phone the dock is the board's own, and Matter's draws nothing", () => {
    const frame = testFrame({ compact: false });
    const page = draw(
      frame.wrap(
        <PhoneDock
          lead={{ label: "Try it", icon: "run", onSelect: () => {} }}
          onPrevious={undefined}
          onNext={undefined}
          canInsert
          onAddScreen={() => {}}
          onInsert={() => {}}
          commenting={false}
          hasOpenNotes={false}
          onComment={() => {}}
        />,
      ),
    );
    expect(page.ownerDocument.querySelector('button[aria-label="Next screen"]')).toBeNull();
  });
});

const event = (name: string): Prompt => ({
  words: name,
  link: { from: { screen: "welcome" }, on: "event", event: name, to: { screen: "home" } },
});
const press = (name: string): Prompt => ({
  words: name,
  link: { from: { screen: "welcome" }, to: { screen: "home" } },
});
const many = Array.from({ length: 14 }, (_, n) => event(`Outcome ${n + 1}`));

describe("ways on", () => {
  test("a step with many outcomes shows a few chips and keeps the rest under More", () => {
    const ways = splitWays(many, 3);
    expect(ways.events.map((way) => way.words)).toEqual(["Outcome 1", "Outcome 2", "Outcome 3"]);
    expect(ways.more).toHaveLength(11);
    // A phone shows one.
    expect(splitWays(many, 1).more).toHaveLength(13);
    // Events come before other ways, in chips and in More.
    const mixed = splitWays([press("Skip"), event("Code read"), event("Timed out")], 1);
    expect(mixed.events.map((way) => way.words)).toEqual(["Code read"]);
    expect(mixed.more.map((way) => way.words)).toEqual(["Timed out", "Skip"]);
  });

  test("one way over is a chip, not a menu of one", () => {
    const ways = splitWays(many.slice(0, 4), 3);
    expect(ways.events).toHaveLength(4);
    expect(ways.more).toHaveLength(0);
  });

  test("the way-on row draws the chips and More ways with how many it holds", () => {
    const now = {
      key: "welcome",
      screenName: "Welcome",
      stateName: "Default",
      pressable: new Set<string>(),
      labels: new Map(),
      timers: [],
      prompts: many,
      ends: false,
      deadEnd: false,
      canBack: false,
      finished: false,
    } as unknown as PlayNow;
    const page = draw(
      <WayOn
        now={now}
        autoPlay
        counting
        onFollow={() => {}}
        onTimer={() => {}}
        onBack={() => {}}
        onRestart={() => {}}
        onHint={() => {}}
        most={3}
      />,
    );
    const buttons = [...page.querySelectorAll("button")].map((each) => each.textContent);
    expect(buttons).toEqual(["Outcome 1", "Outcome 2", "Outcome 3", "More ways (11)"]);
  });
});

describe("notes on a phone", () => {
  const links: readonly Link[] = [
    { from: { screen: "welcome", layer: "retry" }, to: { screen: "home" } },
    { from: { screen: "welcome", state: "failed", layer: "paste" }, to: { screen: "paste" } },
    { from: { screen: "welcome", layer: "spinner" }, on: "after", after: 800, to: null },
  ];

  test("only layers a press leads on from, in the state on show, are pressable", () => {
    expect([...pressableLayers(links, "welcome", undefined)]).toEqual(["retry"]);
    expect([...pressableLayers(links, "welcome", "failed")].sort()).toEqual(["paste", "retry"]);
  });

  test("a tap on a button's words pins the note to the button", () => {
    const art = document.createElement("div");
    art.innerHTML =
      '<div data-layer="root"><div data-layer="retry"><span data-layer="retry-label">Try again</span></div>' +
      '<div data-pressable data-layer="hotspot"><span data-layer="hotspot-icon"></span></div>' +
      '<p data-layer="body">Words</p></div>';
    const at = (id: string) => art.querySelector(`[data-layer="${id}"]`) as Element;
    const linked = new Set(["retry"]);
    expect(pressedLayer(at("retry-label"), art, linked).getAttribute("data-layer")).toBe("retry");
    // While playing, what is drawn pressable is the pressed part.
    expect(pressedLayer(at("hotspot-icon"), art, new Set()).getAttribute("data-layer")).toBe(
      "hotspot",
    );
    // Words that lead nowhere keep the note.
    expect(pressedLayer(at("body"), art, linked).getAttribute("data-layer")).toBe("body");
  });

  test("a pin sits at its layer's top-right corner, leaning back in at the screen's edge", () => {
    expect(pinSpot({ x: 24, y: 300, w: 120, h: 44 }, 390)).toEqual({
      x: 144,
      y: 300,
      lean: "out",
    });
    expect(pinSpot({ x: 0, y: 80, w: 390, h: 40 }, 390).lean).toBe("in");
  });
});
