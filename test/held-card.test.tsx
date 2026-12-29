// @vitest-environment jsdom
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import { stillOf } from "../src/model/still.js";
import type { DesignFile } from "../src/model/types.js";
import { Library, type OpenFile, ProposalClashes } from "../src/service.js";
import { HeldDesign } from "../ui/held/Held.js";
import { listing } from "./held-fixture.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom has no font loading or resize observing; the card needs neither to act.
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { ResizeObserver: Quiet, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

const design = (title: string): DesignFile => ({
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "pair",
          name: "Pair",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text: title }] },
        },
      ],
    },
  ],
  tokens: { modes: ["light", "dark"], set: {} },
});

/** `design` with a second screen, Today. */
const withToday = (doc: DesignFile): DesignFile => ({
  ...doc,
  pages: doc.pages.map((page) => ({
    ...page,
    screens: page.screens.flatMap((pair) => [
      pair,
      {
        ...pair,
        id: "today",
        name: "Today",
        x: 440,
        root: {
          id: "root",
          type: "frame",
          children: [{ id: "t", type: "text", text: "Watering" }],
        },
      },
    ]),
  })),
});
const twoScreens = withToday(design("Matter"));
const retitled = withToday(design("Pair Studio desk"));

const before = partsOf(design("Matter"));
const after = partsOf(design("Pair Studio desk"));
const waiting: OpenFile = {
  id: "f1",
  title: "Studio desk pairing",
  rev: 4,
  doc: before,
  touched: true,
  proposals: [
    {
      id: "pr1",
      base: 3,
      rev: 2,
      by: { kind: "matter", name: "Tomas" },
      note: "Friendlier headline",
      at: 0,
      options: [{ name: "", patch: after, screens: ["pair"], tokens: 0 }],
    },
  ],
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function mount(run: ReturnType<typeof testWindowPort>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const show = (id: string) => {
    const win = run.window(
      <Suspense>
        <HeldDesign id={id} place="preview" framed open={() => undefined} client={testClient()} />
      </Suspense>,
    );
    return act(async () => root.render(win.element));
  };
  await show("f1/pair");
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const press = (name: string) =>
    act(async () => {
      const button = [...container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === name,
      );
      if (!button) throw new Error(`No ${name} button`);
      button.click();
    });
  return { container, press, show };
}

test("Keep in the card keeps the reviewed revision; Undo saves the design from before", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(waiting));
  run.set(Library.file, waiting, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.file, { ...waiting, rev: 5, doc: after, proposals: [] }, { file: "f1" });
    return { rev: 5 };
  });
  run.on(Library.save, () => ({ rev: 6 }));
  const card = await mount(run);

  expect(card.container.textContent).toContain("Tomas changed Pair");
  await card.press("Keep");
  expect(run.callsOf(Library.keep)).toEqual([
    { file: "f1", proposal: "pr1", base: 4, proposalRev: 2 },
  ]);
  expect(card.container.textContent).toContain("Kept Tomas's change");

  await card.press("Undo");
  const [undo] = run.callsOf(Library.save);
  expect(undo?.base).toBe(5);
  expect(withPatch(readParts(after), undo?.patch ?? {})).toEqual(design("Matter"));
});

test("Undo goes once the file moved past the revision Keep made", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(waiting));
  run.set(Library.file, waiting, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.file, { ...waiting, rev: 5, doc: after, proposals: [] }, { file: "f1" });
    return { rev: 5 };
  });
  const card = await mount(run);
  await card.press("Keep");
  expect(card.container.textContent).toContain("Kept");

  await act(async () =>
    run.set(Library.file, { ...waiting, rev: 6, doc: after, proposals: [] }, { file: "f1" }),
  );
  expect(card.container.textContent).not.toContain("Kept");
});

test("Compare shows one side at a time, now first", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(waiting));
  run.set(Library.file, waiting, { file: "f1" });
  const card = await mount(run);
  expect(card.container.textContent).toContain("Pair Studio desk");

  await card.press("Compare");
  expect(card.container.textContent).toContain("Matter");
  expect(card.container.textContent).not.toContain("Pair Studio desk");
  await card.press("Proposed");
  expect(card.container.textContent).toContain("Pair Studio desk");
});

const clashing = (run: ReturnType<typeof testWindowPort>) => {
  run.set(Library.files, listing(waiting));
  run.set(Library.file, waiting, { file: "f1" });
  run.on(Library.keep, (input) => {
    if (!input.replace) throw new ProposalClashes({ names: ["Pair"] });
    return { rev: 5 };
  });
};
const newer = partsOf(design("Pair Studio desk, Mira's way"));

test("Keep over your changes keeps the revisions the person saw", async () => {
  const run = testWindowPort();
  clashing(run);
  const card = await mount(run);
  await card.press("Keep");
  expect(card.container.textContent).toContain("You changed Pair since");

  await card.press("Keep Tomas's version");
  expect(run.callsOf(Library.keep).at(-1)).toEqual({
    file: "f1",
    proposal: "pr1",
    base: 4,
    proposalRev: 2,
    replace: true,
  });
});

test("Keep over your changes closes when the agent changes its proposal meanwhile", async () => {
  const run = testWindowPort();
  clashing(run);
  const card = await mount(run);
  await card.press("Keep");
  expect(card.container.textContent).toContain("You changed Pair since");

  const [first] = waiting.proposals;
  if (!first) throw new Error("no proposal");
  await act(async () =>
    run.set(
      Library.file,
      {
        ...waiting,
        proposals: [
          { ...first, rev: 3, options: [{ name: "", patch: newer, screens: ["pair"], tokens: 0 }] },
        ],
      },
      { file: "f1" },
    ),
  );
  expect(card.container.textContent).not.toContain("Keep Tomas's version");
  expect(card.container.textContent).toContain("Tomas changed Pair");
  expect(run.callsOf(Library.keep)).toHaveLength(1);
});

test("Keep over your changes closes when the file changes meanwhile", async () => {
  const run = testWindowPort();
  clashing(run);
  const card = await mount(run);
  await card.press("Keep");
  await act(async () => run.set(Library.file, { ...waiting, rev: 5 }, { file: "f1" }));
  expect(card.container.textContent).not.toContain("Keep Tomas's version");
  expect(card.container.textContent).toContain("Tomas changed Pair");
});

test("the card shows the agent's options, one tap each, and Keep keeps the picked one", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(waiting));
  const calm = partsOf(design("Pair calmly"));
  const bold = partsOf(design("PAIR BOLDLY"));
  const offered: OpenFile = {
    ...waiting,
    proposals: [
      {
        id: "pr1",
        base: 3,
        rev: 2,
        by: { kind: "matter", name: "Tomas" },
        note: "Two directions",
        at: 0,
        options: [
          { name: "A · Calm", patch: calm, screens: ["pair"], tokens: 0 },
          { name: "B · Bold", patch: bold, screens: ["pair"], tokens: 0, boundary: ["t"] },
        ],
      },
    ],
  };
  run.set(Library.file, offered, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.file, { ...offered, rev: 5, doc: bold, proposals: [] }, { file: "f1" });
    return { rev: 5 };
  });
  const card = await mount(run);
  const text = () => card.container.textContent ?? "";
  expect(text()).toContain("Tomas offers A · Calm or B · Bold");
  expect(text()).toContain("Pair calmly");

  const choice = card.container.querySelector<HTMLInputElement>('input[value="B · Bold"]');
  if (!choice) throw new Error("no option B");
  await act(async () => choice.click());
  expect(text()).toContain("PAIR BOLDLY");
  expect(text()).toContain("B · Bold changes Pair");

  await card.press("Keep B · Bold");
  expect(run.callsOf(Library.keep)).toEqual([
    { file: "f1", proposal: "pr1", base: 4, proposalRev: 2, option: "B · Bold" },
  ]);
  expect(text()).toContain("Kept Tomas's change");
});

test("Compare in the card shows what Keep would make over your later changes", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(waiting));
  const [first] = waiting.proposals;
  if (!first) throw new Error("no proposal");
  const patch = partsOf(design("Pair Studio desk, with Mira's colours"));
  const option = { ...first.options[0], patch } as (typeof first.options)[number];
  run.set(
    Library.file,
    { ...waiting, proposals: [{ ...first, options: [option] }] },
    { file: "f1" },
  );
  const card = await mount(run);
  await card.press("Compare");
  await card.press("Proposed");
  expect(card.container.textContent).toContain("Pair Studio desk, with Mira's colours");
});

const atRest: OpenFile = { ...waiting, doc: partsOf(twoScreens), proposals: [] };
const stillAt = (run: ReturnType<typeof testWindowPort>, screen: string, doc = twoScreens) =>
  run.set(Library.still, stillOf(doc, screen), { file: "f1", screen });
const choose = async (container: Element, label: string) => {
  const field = container.querySelector<HTMLElement>('[aria-label="Screen"]');
  if (!field) throw new Error("no screen menu");
  await act(async () => field.click());
  const item = [...document.querySelectorAll<HTMLElement>('[role^="option"], [role^="menuitem"]')];
  await act(async () => item.find((each) => each.textContent?.includes(label))?.click());
};

test("a card at rest has only its screen, and keeps it up until another one is here", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container } = await mount(run);
  expect(container.textContent).toContain("Matter");
  expect(container.textContent).not.toContain("Today");

  await choose(container, "Today");
  expect(container.textContent).toContain("Matter");
  await act(async () => stillAt(run, "today"));
  expect(container.textContent).toContain("Watering");
  expect(container.textContent).not.toContain("Matter");
});

test("Play keeps the still up until the whole design is here", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container, press } = await mount(run);
  await press("Play");
  expect(container.textContent).toContain("Matter");
  expect(container.querySelector("[data-playing]")).toBeNull();

  await act(async () => run.set(Library.file, atRest, { file: "f1" }));
  expect(container.querySelector("[data-playing]")).not.toBeNull();
});

test("a change arriving at a card at rest is kept and undone on the whole design", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container, press } = await mount(run);

  const offered: OpenFile = {
    ...atRest,
    proposals: waiting.proposals.map((proposal) => ({
      ...proposal,
      options: [{ name: "", patch: patchOf(twoScreens, retitled), screens: ["pair"], tokens: 0 }],
    })),
  };
  await act(async () => run.set(Library.files, listing(offered)));
  expect(container.textContent).toContain("Matter");
  expect(container.textContent).not.toContain("Keep");

  await act(async () => run.set(Library.file, offered, { file: "f1" }));
  expect(container.textContent).toContain("Pair Studio desk");
  const kept: OpenFile = { ...atRest, rev: 5, doc: partsOf(retitled) };
  run.on(Library.keep, () => {
    run.set(Library.files, listing(kept));
    run.set(Library.file, kept, { file: "f1" });
    return { rev: 5 };
  });
  run.on(Library.save, () => ({ rev: 6 }));
  await press("Keep");
  await press("Undo");
  const [undo] = run.callsOf(Library.save);
  expect(withPatch(retitled, undo?.patch ?? {})).toEqual(twoScreens);
});

test("another design in a card's place never shows the one before", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest, { ...atRest, id: "f2" }));
  stillAt(run, "pair");
  const { container, show } = await mount(run);
  expect(container.textContent).toContain("Matter");
  await show("f2/pair");
  expect(container.textContent).not.toContain("Matter");
});

const picked = (container: Element) =>
  container.querySelector('[aria-label="Screen"]')?.textContent?.trim();
const cutOff = { code: "CUT_OFF", message: "The connection ended." };

test("only the file's own answer says it was deleted, not a list that lags behind", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing());
  stillAt(run, "pair");
  const { container } = await mount(run);
  expect(container.textContent).toContain("Opening");
  await act(async () => run.set(Library.files, listing(atRest)));
  expect(container.textContent).toContain("Matter");
  await act(async () => run.set(Library.files, listing()));
  expect(container.textContent).toContain("Matter");

  await act(async () => run.set(Library.still, null, { file: "f1", screen: "pair" }));
  expect(container.textContent).toBe("This design was deleted.");
});

test("the switcher shows the screen picked at once, and picking the first again stays there", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container } = await mount(run);
  await choose(container, "Today");
  expect(picked(container)).toBe("Today");
  expect(container.textContent).toContain("Matter");
  expect(container.textContent).toContain("Opening");

  await choose(container, "Pair");
  expect(picked(container)).toBe("Pair");
  await act(async () => stillAt(run, "today"));
  expect(container.textContent).toContain("Matter");
  expect(container.textContent).not.toContain("Opening");
});

test("a screen or Play that can't load leaves the card as it was, to try again", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container, press } = await mount(run);
  await choose(container, "Today");
  await act(async () => run.lose(Library.still, cutOff, { file: "f1", screen: "today" }));
  expect(container.textContent).toContain("Matter");
  expect(picked(container)).toBe("Today");
  stillAt(run, "today");
  await press("Couldn't load. Try again");
  expect(container.textContent).toContain("Watering");

  await press("Play");
  await act(async () => run.lose(Library.file, cutOff, { file: "f1" }));
  expect(container.textContent).toContain("Watering");
  run.set(Library.file, atRest, { file: "f1" });
  await press("Couldn't load. Try again");
  expect(container.querySelector("[data-playing]")).not.toBeNull();
});

test("picking a screen while Play can't load goes back to the still, not on into the player", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  stillAt(run, "today");
  const { container, press } = await mount(run);
  await press("Play");
  await act(async () => run.lose(Library.file, cutOff, { file: "f1" }));
  expect(container.textContent).toContain("Couldn't load");

  await choose(container, "Today");
  expect(container.textContent).toContain("Watering");
  expect(container.textContent).not.toContain("Couldn't load");
  // The whole design arriving later, for a change that waits, doesn't start the player.
  run.set(Library.file, atRest, { file: "f1" });
  await act(async () => run.set(Library.files, listing(waiting)));
  expect(container.querySelector("[data-playing]")).toBeNull();
});

test("no note can be pointed while another screen is on its way", async () => {
  const run = testWindowPort();
  run.set(Library.files, listing(atRest));
  stillAt(run, "pair");
  const { container } = await mount(run);
  const comment = () => container.querySelector<HTMLButtonElement>('[aria-label="Comment"]');
  const layer = () => container.querySelector(".screens-pins");
  await act(async () => comment()?.click());
  expect(layer()).not.toBeNull();

  await choose(container, "Today");
  expect([comment(), layer()]).toEqual([null, null]);
  await act(async () => run.lose(Library.still, cutOff, { file: "f1", screen: "today" }));
  expect(container.textContent).toContain("Couldn't load");
  expect([comment(), layer()]).toEqual([null, null]);
});
