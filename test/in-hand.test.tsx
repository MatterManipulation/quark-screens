// @vitest-environment jsdom
// Screens in the hand: a design is a page of screens, a tap fills the phone with one and another
// tap gives the page back there; a comment's words are asked in a sheet; a waiting change is
// answered in the bar.
import { readFileSync } from "node:fs";
import { testFrame } from "@matter/testing";
import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import type { DesignFile, Screen } from "../src/model/types.js";
import type { CardWire } from "../src/service.js";
import { DeckControls } from "../ui/deck/DeckControls.js";
import type { DeckSide } from "../ui/deck/state.js";
import { NoteSheet } from "../ui/editor/comments/NoteSheet.js";
import type { Alone } from "../ui/phone/FullScreens.js";
import { PhoneActs } from "../ui/phone/PhoneActs.js";
import { PhoneCard } from "../ui/phone/PhoneCard.js";
import { PhoneScreens, type PhoneScreensProps } from "../ui/phone/PhoneScreens.js";
import { acrossScale, onPhone } from "../ui/phone/room.js";
import { Player } from "../ui/play/Player.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  /** Everything is near the page's sight. */
  class Near extends Quiet {
    constructor(seen: (entries: readonly { isIntersecting: boolean }[]) => void) {
      super();
      queueMicrotask(() => act(() => seen([{ isIntersecting: true }])));
    }
  }
  Object.assign(globalThis, {
    ResizeObserver: Quiet,
    IntersectionObserver: Near,
    FontFace: Quiet,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});

async function draw(element: ReactNode, hand = true) {
  const frame = testFrame({ hand });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(frame.wrap(element)));
  return frame;
}
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );
const press = (name: string) =>
  act(async () => {
    const found = button(name);
    if (!found) throw new Error(`No button is named ${name}`);
    found.click();
  });
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

const screen = (id: string, name: string): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    children: [{ id: "words", type: "text", text: `${name} words` }],
  },
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    { id: "a", name: "Pairing", screens: [screen("scan", "Scan"), screen("paste", "Paste")] },
    { id: "b", name: "Home", screens: [screen("home", "Home")] },
  ],
  links: [{ from: { screen: "scan", layer: "words" }, to: { screen: "paste" } }],
};
function Design(more: Partial<PhoneScreensProps>) {
  const [alone, setAlone] = useState<Alone>();
  return (
    <PhoneScreens
      doc={file}
      mode="light"
      states={{}}
      assetUrl={() => undefined}
      alone={alone}
      onAlone={setAlone}
      {...more}
    />
  );
}
/** The screen that fills the phone, by its name. */
const alone = () => document.querySelector(".screens-full")?.getAttribute("aria-label");

describe("a design's size on a phone", () => {
  test("a phone's design fills the width of a phone near its own, and no other is enlarged", () => {
    expect(acrossScale(390, 360)).toBeCloseTo(0.923, 3);
    expect(acrossScale(390, 402)).toBeCloseTo(1.031, 3);
    expect(acrossScale(1440, 360)).toBe(0.25);
    // On its side the phone is wider than the design: at its true size.
    expect(acrossScale(390, 800)).toBe(1);
  });

  test("alone it takes the phone's height and the room of the system's bars", () => {
    const room = { w: 360, h: 800, top: 26, bottom: 48 };
    const { screen: drawn, scale } = onPhone(screen("scan", "Scan"), room);
    expect((drawn.h as number) * scale).toBeCloseTo(800);
    expect(drawn.insets?.map((each) => each * scale)).toEqual([
      expect.closeTo(26),
      expect.closeTo(48),
    ]);
    // A design that draws under the bars itself still does.
    expect(onPhone({ ...screen("scan", "Scan"), insets: [0, 0] }, room).screen.insets).toEqual([
      0, 0,
    ]);
    // A web page is as tall as the phone, to be moved across.
    expect(onPhone({ ...screen("web", "Web"), w: 1440, h: 1000 }, room).scale).toBe(0.8);
  });
});

describe("a design's page", () => {
  test("its screens stand under each other by page, and a tap shows one alone until the next", async () => {
    await draw(<Design />);
    expect(
      [...document.querySelectorAll(".screens-phone section")].map((each) => [
        each.getAttribute("aria-label"),
        ...[...each.querySelectorAll("article")].map((item) => item.getAttribute("aria-label")),
      ]),
    ).toEqual([
      ["Pairing", "Scan", "Paste"],
      ["Home", "Home"],
    ]);
    await press("Show Paste alone");
    expect(alone()).toBe("Paste");
    // Under it the page is out of reach, and still there.
    expect(document.querySelector(".screens-phone")?.hasAttribute("inert")).toBe(true);
  });

  test("Back leaves the screen alone on the phone, not the design", async () => {
    const frame = await draw(<Design />);
    await press("Show Home alone");
    act(() => expect(frame.back()).toBe("closed"));
    expect(alone()).toBeUndefined();
    act(() => expect(frame.back()).toBe("none"));
  });

  test("while commenting a tap is the note's: no screen opens", async () => {
    await draw(<Design commenting />);
    expect(button("Show Scan alone")).toBeUndefined();
  });
});

describe("the bar", () => {
  const acts = (more: Partial<Parameters<typeof PhoneActs>[0]> = {}) => (
    <PhoneActs
      tryIt={{ label: "Try it", icon: "run", onSelect: () => {} }}
      waiting={false}
      still={false}
      commenting={false}
      covered={false}
      onComment={() => {}}
      undo={undefined}
      more={[]}
      {...more}
    />
  );

  test("Try it is its act, and Comment the head's glyph", async () => {
    const frame = await draw(acts());
    expect(frame.actions().dock?.label).toBe("Try it");
    expect(frame.actions().actions.map((each) => each.label)).toEqual(["Comment"]);
  });

  test("while commenting it says what a tap does, and Done or Back ends it", async () => {
    let ended = 0;
    const frame = await draw(acts({ commenting: true, onComment: () => ended++ }));
    expect(document.body.textContent).toContain("Tap a part to pin a note");
    await press("Done");
    act(() => expect(frame.back()).toBe("closed"));
    expect(ended).toBe(2);
  });

  test("a waiting change has the bar, and Try it leads the page's menu", async () => {
    const frame = await draw(acts({ waiting: true }));
    expect(frame.actions().dock).toBeUndefined();
    expect(frame.actions().lead?.label).toBe("Try it");
  });
});

describe("answering a card", () => {
  const controls = (answers: unknown[]) => (
    <DeckControls
      draftKey="c"
      savedWords="Warmer green"
      paged
      busy={false}
      onAnswer={(verdict, words) => answers.push([verdict, words])}
    />
  );

  test("the three answers are in the bar, and a comment goes with the one pressed", async () => {
    const answers: unknown[] = [];
    await draw(controls(answers));
    await press("Not this");
    await press("Almost");
    await press("Keep");
    expect(answers).toEqual([
      ["drop", "Warmer green"],
      ["almost", "Warmer green"],
      ["keep", "Warmer green"],
    ]);
  });

  test("Almost with no words asks what should change, and sends nothing yet", async () => {
    const answers: unknown[] = [];
    await draw(
      <DeckControls
        draftKey="c2"
        paged
        busy={false}
        onAnswer={(verdict) => answers.push(verdict)}
      />,
    );
    await press("Almost");
    expect(dialog()?.textContent).toContain("What should change?");
    expect(answers).toEqual([]);
  });
});

test("a changed screen is one picture, and a tap on it shows its other side", async () => {
  const words = (text: string): DesignFile => {
    const root = { id: "root", type: "frame", children: [{ id: "words", type: "text", text }] };
    const changed = { ...screen("scan", "Scan"), root } as Screen;
    return { ...file, pages: [{ id: "a", name: "Pairing", screens: [changed] }] };
  };
  const sides = { before: words("Old words"), after: words("New words") };
  const card = { id: "c", kind: "screen", title: "Scan", screen: "scan" } as unknown as CardWire;
  function Judged() {
    const [side, setSide] = useState<DeckSide>("after");
    return (
      <PhoneCard
        card={card}
        doc={sides[side]}
        assetUrl={() => undefined}
        side={side}
        onSide={setSide}
        mode="light"
      />
    );
  }
  await draw(<Judged />);
  expect(document.body.textContent).toContain("New words");
  expect(document.body.textContent).not.toContain("Old words");
  await press("Show before");
  expect(document.body.textContent).toContain("Old words");
  expect(document.body.textContent).not.toContain("New words");
});

test("a note's words are asked in a sheet that says what it is on, and Back closes it", async () => {
  let closed = 0;
  const frame = await draw(
    <NoteSheet
      draft="scan"
      where="On “Scan” · Pairing"
      onSend={async () => undefined}
      onClose={() => closed++}
    />,
  );
  expect(dialog()?.textContent).toContain("On “Scan” · Pairing");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Note");
  act(() => expect(frame.back()).toBe("closed"));
  expect(closed).toBe(1);
});

test("Try it fills the phone with its bar in Matter's: the way out there, in no bar of its own", async () => {
  let stopped = 0;
  const frame = await draw(
    <Player
      file={file}
      mode="light"
      assetUrl={() => undefined}
      variant="window"
      onStop={() => stopped++}
    />,
  );
  expect(document.querySelector('[role="toolbar"]')).toBeNull();
  expect(frame.actions().dock?.label).toBe("Stop trying it");
  const more = frame
    .actions()
    .more.flat()
    .map((each) => each.label);
  expect(more).toEqual(["Back a step", "Restart", "Auto-play"]);
  act(() => expect(frame.back()).toBe("closed"));
  expect(stopped).toBe(1);
});

test.each([
  ["wide", 1280, 800, true, true],
  ["phone's", 390, 844, true, false],
  ["wide", 1280, 800, false, false],
] as const)(
  "played in a chat card a %s design of %i × %i, in the hand %s, leaves Stop its room: %s",
  async (_, w, h, hand, leaves) => {
    const styles = document.createElement("style");
    styles.textContent = ["play/play", "phone/phone"]
      .map((each) => readFileSync(`ui/${each}.css`, "utf8"))
      .join("\n");
    document.head.append(styles);
    const shown = { ...screen("scan", "Scan"), w, h };
    const doc = { ...file, pages: [{ id: "a", name: "", screens: [shown] }], links: [] };
    await draw(
      <Player file={doc} assetUrl={() => undefined} variant="card" onStop={() => {}} />,
      hand,
    );
    const room = document.querySelector(".screens-player-room") as HTMLElement;
    expect(getComputedStyle(room).paddingTop).toBe(leaves ? "52px" : "12px");
    styles.remove();
  },
);
