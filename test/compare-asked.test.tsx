// @vitest-environment jsdom
// Compare and the review deck open when asked, for the offer they were asked for: once it is
// kept, dropped or left behind, the next one waits in its bar.
import { testClient, testPeers, testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf, patchOf } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { type CardWire, Library, Notes, type OpenFile } from "../src/service.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { views } from "../ui/views.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= Quiet as unknown as typeof ResizeObserver;
});

const design = (text: string): DesignFile => ({
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", children: [{ id: "t", type: "text", text }] },
        },
      ],
    },
  ],
  tokens: { modes: ["light"], set: {} },
});

const card: CardWire = {
  id: "screen:home",
  kind: "screen",
  change: "changed",
  title: "A warmer greeting",
  look: "",
  screen: "home",
  brings: [],
  parts: [],
};

type Offer = OpenFile["proposals"][number];
const side = (name: string, cards?: readonly CardWire[]): Offer["options"][number] => ({
  name,
  patch: patchOf(design("Now"), design(name || "Warm")),
  screens: ["home"],
  tokens: 0,
  ...(cards && { cards }),
});
const offer = (id: string, options = [side("Calm"), side("Loud")]): Offer => ({
  id,
  base: 1,
  rev: 1,
  by: { kind: "matter", name: "Tomas" },
  note: "",
  at: 0,
  options,
});
const story = (id: string) => offer(id, [side("", [card])]);

const fileAt = (id: string, rev: number, ...proposals: Offer[]): OpenFile => ({
  id,
  title: id,
  rev,
  doc: partsOf(design("Now")),
  touched: true,
  proposals,
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

type Params = {
  readonly at: string;
  readonly review?: boolean;
  readonly card?: string;
  readonly play?: boolean;
};

async function mount(files: readonly OpenFile[], start: Params) {
  const run = testWindowPort();
  const summary = ({ id, rev }: OpenFile) => ({
    id,
    title: id,
    rev,
    pages: 1,
    screens: 1,
    components: 0,
    tokens: 0,
    updated: 1000,
  });
  run.set(Library.files, { files: files.map(summary), assets: "/assets", trash: [] });
  const put = (file: OpenFile) => run.set(Library.file, file, { file: file.id });
  for (const file of files) {
    put(file);
    run.set(Notes.file, { notes: "[]", review: null }, { file: file.id });
  }
  let go: ((params: Params) => void) | undefined;
  let reload: (() => void) | undefined;
  let place = start;
  const client = testClient();
  function Place() {
    const [params, setParams] = useState(start);
    const [round, setRound] = useState(0);
    place = params;
    go = setParams;
    reload = () => setRound(round + 1);
    return <EditorPlace key={round} params={params} client={client} />;
  }
  const peers = testPeers([{ name: "Studio", port: run, icon: "laptop", here: true }], { views });
  const window = peers.window(
    <Suspense>
      <Place />
    </Suspense>,
    { at: { view: "main", params: start } },
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  /** Does it, then takes the window where the view itself asked to go, as Matter does. */
  let followed = 0;
  const step = async (what: () => void) => {
    await act(async () => what());
    while (followed < window.navigationRequests.length) {
      const asked = window.navigationRequests[followed++];
      if (followed > 9) throw new Error("The view keeps asking to go somewhere");
      await act(async () => go?.(asked?.params as Params));
    }
  };
  await step(() => root.render(window.element));
  const bar = () => container.querySelector('[aria-label="Waiting change"]');
  return {
    run,
    put: (file: OpenFile) => step(() => put(file)),
    go: (params: Params) => step(() => go?.(params)),
    /** The page loads again at the place the window was left at. */
    reload: () => step(() => reload?.()),
    place: () => place,
    press: (label: string) =>
      step(() => {
        const found = [...container.querySelectorAll("button")].find(
          (button) =>
            button.textContent?.replace(/[←↑→]/g, "").trim() === label ||
            button.getAttribute("aria-label") === label,
        );
        if (!found) throw new Error(`No button labelled "${label}"`);
        found.click();
      }),
    text: () => container.textContent ?? "",
    /** What the stage shows of the waiting change. */
    shows: () =>
      container.querySelector(".screens-deck-overlay")
        ? "deck"
        : container.querySelector('[aria-label="Compare"]')
          ? "compare"
          : bar()
            ? "bar"
            : "board",
  };
}

test("after a Keep from Compare the next offer waits in its bar", async () => {
  const view = await mount([fileAt("one", 1, offer("a"))], { at: "one" });
  expect(view.shows()).toBe("bar");
  await view.press("Compare");
  expect(view.shows()).toBe("compare");

  // The file moves on before the answer comes, as it does over Matter.
  view.run.on(Library.keep, () => {
    view.run.set(Library.file, fileAt("one", 2), { file: "one" });
    return { rev: 2 };
  });
  await view.press("Keep Calm");
  expect(view.shows()).toBe("board");

  await view.put(fileAt("one", 2, offer("b")));
  expect(view.shows()).toBe("bar");
});

test("an offer taken back while compared, and one in another file, leave the next in its bar", async () => {
  const view = await mount([fileAt("one", 1, offer("a")), fileAt("two", 1, offer("z"))], {
    at: "one",
  });
  await view.press("Compare");
  await view.put(fileAt("one", 1, offer("b")));
  expect(view.shows()).toBe("bar");

  await view.press("Compare");
  expect(view.shows()).toBe("compare");
  await view.go({ at: "two" });
  expect(view.shows()).toBe("bar");
});

test("a new revision of the offer being compared stays in Compare", async () => {
  const view = await mount([fileAt("one", 1, offer("a"))], { at: "one" });
  await view.press("Compare");
  await view.put(fileAt("one", 1, { ...offer("a"), rev: 2 }));
  expect(view.shows()).toBe("compare");
});

test("a chat card opens the review of another file while one waits here", async () => {
  const view = await mount([fileAt("one", 1, offer("a")), fileAt("two", 1, story("s"))], {
    at: "one",
  });
  await view.go({ at: "two", review: true });
  expect(view.shows()).toBe("deck");
  // Its next offer was not asked for.
  await view.put(fileAt("two", 2));
  await view.put(fileAt("two", 2, story("t")));
  expect(view.shows()).toBe("bar");
});

test("the deck keeps the stage while its Done shows, and leaves nothing open", async () => {
  const view = await mount([fileAt("one", 1, story("a"))], { at: "one" });
  await view.press("Review");
  view.run.on(Library.answer, () => {
    view.run.set(Library.file, fileAt("one", 2), { file: "one" });
    return { rev: 2, told: "sent" as const };
  });
  await view.press("Keep");
  expect(view.shows()).toBe("deck");
  expect(view.text()).toContain("Done. Kept 1.");
  await view.press("Done");
  expect(view.shows()).toBe("board");
  await view.put(fileAt("one", 2, story("b")));
  expect(view.shows()).toBe("bar");
});

const asked = { at: "one/home", review: true, card: card.id };
/** A review opened from its chat card, with an answer that takes the offer away. */
async function reviewing(params: Params = asked) {
  const view = await mount([fileAt("one", 1, story("a"))], params);
  view.run.on(Library.answer, () => {
    view.run.set(Library.file, fileAt("one", 2), { file: "one" });
    return { rev: 2, told: "sent" as const };
  });
  expect(view.shows()).toBe("deck");
  return view;
}

test("a chat card opens the next offer's review after the last was kept, or closed", async () => {
  const view = await reviewing();
  await view.press("Keep");
  expect(view.text()).toContain("Done. Kept 1.");
  await view.press("Done");
  await view.put(fileAt("one", 2, story("b")));
  expect(view.shows()).toBe("bar");
  await view.go({ ...asked });
  expect(view.shows()).toBe("deck");
  await view.press("Close review");
  expect(view.shows()).toBe("bar");
  await view.go({ ...asked });
  expect(view.shows()).toBe("deck");
});

test("a chat card opens another file's review from a file with nothing waiting", async () => {
  const view = await mount([fileAt("one", 1), fileAt("two", 1, story("s"))], { at: "one" });
  await view.go({ at: "two/home", review: true, card: card.id });
  expect(view.shows()).toBe("deck");
  expect(view.place()).toEqual({ at: "two/home" });
});

test("a review once opened leaves the rest of the window's place", async () => {
  const view = await reviewing({ ...asked, play: false });
  expect(view.place()).toEqual({ at: "one/home", play: false });

  await view.press("Close review");
  await view.put(fileAt("one", 1, offer("b")));
  await view.go({ at: "one/home", review: true });
  expect(view.shows()).toBe("compare");
  await view.press("Compare");
  expect(view.place()).toEqual({ at: "one/home" });
});

test("a page loaded again leaves the offer waiting in its bar", async () => {
  const view = await reviewing();
  await view.reload();
  expect(view.shows()).toBe("bar");
  await view.go({ ...asked });
  expect(view.shows()).toBe("deck");
  await view.press("Keep");
  expect(view.text()).toContain("Done. Kept 1.");
  await view.reload();
  expect(view.shows()).toBe("board");
  await view.put(fileAt("one", 2, story("b")));
  expect(view.shows()).toBe("bar");
});

test("the review opens at the card that was asked for, and stays there", async () => {
  const second: CardWire = { ...card, id: "screen:care", title: "A calmer list" };
  const both = offer("a", [side("", [card, second])]);
  const view = await mount([fileAt("one", 1, both)], { ...asked, card: second.id });
  expect(view.text()).toContain("A calmer list");
  expect(view.text()).toContain("2 of 2");
  await view.go({ ...asked, card: card.id });
  expect(view.text()).toContain("1 of 2");
});

test("a review kept and closed doesn't come back with the next offer after a reload", async () => {
  const view = await reviewing();
  await view.press("Keep");
  await view.press("Done");
  await view.reload();
  await view.put(fileAt("one", 2, story("b")));
  expect(view.shows()).toBe("bar");
});

test("an ask that finds nothing waiting is used up, and the next one opens", async () => {
  const view = await mount([fileAt("one", 1)], { at: "one/home" });
  await view.go({ ...asked });
  expect(view.shows()).toBe("board");
  expect(view.place()).toEqual({ at: "one/home" });
  await view.put(fileAt("one", 1, story("a")));
  expect(view.shows()).toBe("bar");
  await view.go({ ...asked });
  expect(view.shows()).toBe("deck");
});

test("an offer that comes while Done shows waits in its bar", async () => {
  const view = await reviewing();
  await view.press("Keep");
  expect(view.text()).toContain("Done. Kept 1.");
  await view.put(fileAt("one", 2, story("b")));
  expect(view.shows()).toBe("bar");
});

test("reviewing what remains after an answer goes on in the deck", async () => {
  const view = await reviewing();
  view.run.on(Library.answer, () => {
    view.run.set(Library.file, fileAt("one", 2, { ...story("a"), rev: 2 }), { file: "one" });
    return { rev: 2, waiting: 2, told: "sent" as const };
  });
  await view.press("Keep");
  expect(view.text()).toContain("Done. Kept 1.");
  await view.press("Review remaining");
  expect(view.shows()).toBe("deck");
  expect(view.text()).not.toContain("Done. Kept 1.");
  await view.press("Close review");
  expect(view.shows()).toBe("bar");
});
