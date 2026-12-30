// @vitest-environment jsdom
// In the hand, what the person types is never lost, and what they erase is never sent: a card's
// comment, a note's words. A shared review's pins open their notes, and Back returns to them.
import { useRead } from "@matter/sdk/window";
import { testClient, testFrame, testWindowPort } from "@matter/testing";
import { act, type ReactNode, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Note } from "../src/model/comments.js";
import type { DesignFile, Screen } from "../src/model/types.js";
import { type CardAnswer, type CardWire, Library, Notes, type OpenFile } from "../src/service.js";
import { Art } from "../ui/art/Art.js";
import { Deck } from "../ui/deck/Deck.js";
import { clearDeck } from "../ui/deck/store.js";
import { useBoardComments } from "../ui/editor/comments/useBoardComments.js";
import { parseDoc } from "../ui/editor/useDesign.js";
import { ReviewPlace } from "../ui/review/Review.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What a tap on the design finds under it. */
let under: Element[] = [];
beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, {
    ResizeObserver: Quiet,
    IntersectionObserver: Quiet,
    FontFace: Quiet,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  Object.assign(Element.prototype, {
    setPointerCapture() {},
    releasePointerCapture() {},
    scrollIntoView() {},
  });
  Object.assign(document, { elementsFromPoint: () => under });
});
beforeEach(() => {
  under = [];
});

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  clearDeck("f1");
});

async function draw(run: ReturnType<typeof testWindowPort>, element: ReactNode, hand = true) {
  const frame = testFrame({ hand });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const win = run.window(frame.wrap(<Suspense>{element}</Suspense>));
  await act(async () => root?.render(win.element));
  return frame;
}
const named = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );
const press = (name: string, within?: ParentNode) =>
  act(async () => {
    const found = named(name, within);
    if (!found) throw new Error(`No button is named ${name}`);
    found.click();
  });
const dialog = () => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!found) throw new Error("No sheet is open");
  return found;
};
const field = (within: ParentNode = dialog()) =>
  within.querySelector("textarea") as HTMLTextAreaElement;
const type = (words: string, within?: ParentNode) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    set?.call(field(within), words);
    field(within).dispatchEvent(new Event("input", { bubbles: true }));
  });

const screen = (id: string, name: string): Screen => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: { id: "root", type: "frame", children: [{ id: "words", type: "text", text: name }] },
});
const doc: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [{ id: "p", name: "Flows", screens: [screen("home", "Home"), screen("ask", "Ask")] }],
};

const card = (id: string, title: string): CardWire => ({
  id: `screen:${id}`,
  kind: "screen",
  change: "changed",
  title,
  look: "",
  screen: id,
  brings: [],
  parts: [],
});
const home = card("home", "Home is warmer");
const ask = card("ask", "Ask is calmer");
const waiting = (rev: number, cards: readonly CardWire[]): OpenFile => ({
  id: "f1",
  title: "Studio",
  rev,
  doc: JSON.stringify(doc),
  touched: true,
  proposals: [
    {
      id: "pr1",
      base: 3,
      rev,
      by: { kind: "matter", name: "Tomas" },
      note: "",
      at: 0,
      options: [{ name: "", doc: JSON.stringify(doc), screens: [], tokens: 0, cards }],
    },
  ],
});
function Review() {
  const read = useRead(Library.file, { file: "f1" });
  const open = read.kind === "ready" ? read.value : undefined;
  if (!open) return null;
  return (
    <Deck open={open} current={parseDoc(open.doc)} place="window" assetUrlOf={() => () => ""} />
  );
}
/** The review of two changed screens on its page, and the answers it sent. */
async function review(left: readonly CardWire[] = []) {
  const run = testWindowPort();
  const sent: (readonly CardAnswer[])[] = [];
  run.set(Library.file, waiting(4, [home, ask]), { file: "f1" });
  run.on(Library.answer, ({ answers }) => {
    sent.push(answers);
    run.set(Library.file, waiting(5, left), { file: "f1" });
    return { rev: 5, ...(left.length > 0 && { waiting: 5 }), told: "sent" as const };
  });
  await draw(run, <Review />);
  return sent;
}

test("a comment erased after Almost isn't sent: what should change is asked again first", async () => {
  const sent = await review();
  await press("Almost");
  await type("Warmer green");
  await press("Almost", dialog());
  await press("Previous card");
  await press("Warmer green");
  await type("");
  await press("Done", dialog());
  await press("Next card");
  await press("Not this");
  expect(sent).toEqual([]);
  expect(document.body.textContent).toContain("Home is warmer");
  expect(dialog().textContent).toContain("What should change?");
  await type("Cooler blue");
  await press("Almost", dialog());
  expect(sent).toEqual([
    [
      { card: "screen:home", verdict: "almost", words: "Cooler blue" },
      { card: "screen:ask", verdict: "drop" },
    ],
  ]);
});

test("a comment on a card left unanswered waits there in the review that remains", async () => {
  const sent = await review([home]);
  await press("Add a comment");
  await type("Is this the brand green?");
  await press("Done", dialog());
  await press("Next card");
  await press("Keep");
  expect(sent).toEqual([[{ card: "screen:ask", verdict: "keep" }]]);
  await press("Review remaining");
  expect(document.body.textContent).toContain("Home is warmer");
  expect(named("Is this the brand green?")).toBeDefined();
});

function Commented() {
  const comments = useBoardComments({
    file: "f1",
    doc,
    rev: 1,
    mode: "light",
    cropUrl: () => "",
    onGo: () => {},
  });
  const shown = doc.pages[0]?.screens[0] as Screen;
  return (
    <>
      <button type="button" onClick={comments.toggle}>
        Comment
      </button>
      <div>
        <Art file={doc} screen={shown} mode="light" assetUrl={() => undefined} still />
        {comments.pins(shown, undefined)}
      </div>
      {comments.composer}
      {comments.panel}
    </>
  );
}
const tapLayer = (layer: string) =>
  act(async () => {
    under = [...document.querySelectorAll(`[data-layer="${layer}"]`)];
    const pins = document.querySelector(".screens-pins") as Element;
    for (const kind of ["pointerdown", "pointerup"])
      pins.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 }));
  });

test("Back keeps a note's words for the same layer; sent or cancelled, they go", async () => {
  const run = testWindowPort();
  run.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  run.on(Notes.pin, () => ({ n: 1 }));
  const frame = await draw(run, <Commented />);
  await press("Comment");
  await tapLayer("words");
  await type("Too quiet");
  act(() => expect(frame.back()).toBe("closed"));
  await tapLayer("words");
  expect(field().value).toBe("Too quiet");
  await press("Pin note");
  expect(run.callsOf(Notes.pin)).toHaveLength(1);
  await tapLayer("words");
  expect(field().value).toBe("");
  await type("Never mind");
  await press("Cancel");
  await tapLayer("words");
  expect(field().value).toBe("");
});

test("a note on its way isn't sent again after Back, and its words go once it is pinned", async () => {
  const run = testWindowPort();
  run.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  let arrive = () => {};
  run.on(Notes.pin, async () => {
    await new Promise<void>((resolve) => {
      arrive = resolve;
    });
    return { n: 1 };
  });
  const frame = await draw(run, <Commented />);
  await press("Comment");
  await tapLayer("words");
  await type("Too quiet");
  await press("Pin note");
  act(() => expect(frame.back()).toBe("closed"));
  await tapLayer("words");
  expect(field().value).toBe("Too quiet");
  expect(named("Pin note")?.disabled).toBe(true);
  await act(async () => arrive());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(run.callsOf(Notes.pin)).toHaveLength(1);
  // The sheet opened since stays, ready for another note.
  expect(field().value).toBe("");
});

/** A drag over a region of the design, from (`x`, `y`). */
const dragOver = (x: number, y: number) =>
  act(async () => {
    const pins = document.querySelector(".screens-pins") as Element;
    const at = (kind: string, clientX: number, clientY: number) =>
      pins.dispatchEvent(
        new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0, clientX, clientY }),
      );
    at("pointerdown", x, y);
    at("pointerup", x + 120, y + 120);
  });

test("at the desk each region or layer pointed at begins with no words", async () => {
  const run = testWindowPort();
  run.set(Notes.file, { notes: "[]", review: null }, { file: "f1" });
  let arrive = () => {};
  run.on(Notes.pin, async () => {
    await new Promise<void>((resolve) => {
      arrive = resolve;
    });
    return { n: 1 };
  });
  await draw(run, <Commented />, false);
  await press("Comment");
  await dragOver(10, 10);
  await type("Too quiet", document);
  await dragOver(200, 300);
  expect(field(document).value).toBe("");
  await tapLayer("words");
  await type("Too loud", document);
  await dragOver(10, 10);
  await tapLayer("words");
  expect(field(document).value).toBe("");
  // One on its way holds up no other.
  await type("Too loud", document);
  await press("Pin note");
  await dragOver(200, 300);
  await type("Too wide", document);
  expect(named("Pin note")?.disabled).toBe(false);
  await act(async () => arrive());
  expect(field(document).value).toBe("Too wide");
});

test("in a shared review a pin opens its note, and Back from a note's place is the notes", async () => {
  const note: Note = {
    n: 1,
    words: "Too quiet",
    by: { kind: "person", name: "You" },
    at: 0,
    where: { screen: "ask", mode: "light", version: 1, from: "board" },
    box: { x: 0, y: 0, w: 10, h: 10 },
    replies: [],
  };
  const run = testWindowPort();
  const summary = { id: "f1", title: "Studio", rev: 1, pages: 1, screens: 2 };
  run.set(Library.files, {
    files: [{ ...summary, components: 0, tokens: 0, updated: 0 }],
    assets: "/assets",
    trash: [],
  });
  const shared = { rev: 1, by: note.by, at: 0 };
  run.set(Notes.file, { notes: JSON.stringify([note]), review: shared }, { file: "f1" });
  run.on(Library.version, () => JSON.parse(JSON.stringify(doc)));
  const frame = await draw(run, <ReviewPlace params={{ at: "f1" }} client={testClient()} />);
  const onNotes = () => frame.actions().dock?.label === "Show the design";
  expect(onNotes()).toBe(true);
  await press("Ask");
  expect(onNotes()).toBe(false);
  await press("Note 1: Too quiet");
  expect(onNotes()).toBe(true);
  expect(document.querySelector('[aria-label="Note 1"]')?.hasAttribute("data-active")).toBe(true);
  await press("Ask");
  await act(async () => void frame.back());
  expect(onNotes()).toBe(true);
});
