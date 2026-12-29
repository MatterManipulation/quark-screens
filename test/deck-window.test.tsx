// @vitest-environment jsdom
// Review deck in the chat card and window: queried by role, label and visible text only.
// Covers: comment traveling with whichever verdict is pressed; Almost with no words sending
// nothing; Review remaining on Done; in-place clash retry & failed telling; focused-deck
// arrow key scoping across two cards; shared review state across chat card and window; and
// Done surviving proposal removal in ProposalBar.
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf, readParts } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { type CardWire, Library, type OpenFile, ProposalClashes } from "../src/service.js";
import { Deck } from "../ui/deck/Deck.js";
import { clearDeck } from "../ui/deck/store.js";
import { ProposalBar } from "../ui/editor/Proposal.js";
import { HeldDesign } from "../ui/held/Held.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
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

const design = (homeText: string, askText?: string): DesignFile => ({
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
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "t", type: "text", text: homeText }],
          },
        },
        ...(askText
          ? [
              {
                id: "ask",
                name: "Ask in chat",
                w: 390,
                h: 844,
                x: 440,
                y: 0,
                root: {
                  id: "root",
                  type: "frame" as const,
                  children: [{ id: "t", type: "text" as const, text: askText }],
                },
              },
            ]
          : []),
      ],
    },
  ],
  tokens: { modes: ["light", "dark"], set: {} },
});

const before = partsOf(design("Quiet edge"));
const after = partsOf(design("Amber edge", "Run a command"));

const cardHome: CardWire = {
  id: "screen:home",
  kind: "screen",
  change: "changed",
  title: "Cards that wait get an amber edge",
  look: "Look at the thin line around the card.",
  screen: "home",
  brings: [],
  parts: [],
};

const cardAsk: CardWire = {
  id: "screen:ask",
  kind: "screen",
  change: "added",
  title: "An ask inside a chat",
  look: "Check spacing above the message box.",
  screen: "ask",
  brings: [],
  parts: [],
};

const twoCards: readonly CardWire[] = [cardHome, cardAsk];

const firstOption = {
  name: "",
  patch: after,
  screens: ["home", "ask"],
  tokens: 0,
  cards: twoCards,
};

const firstProposal = {
  id: "pr1",
  base: 3,
  rev: 2,
  by: { kind: "matter" as const, name: "Tomas" },
  note: "Amber edge and chat ask",
  at: 0,
  options: [firstOption],
};

const waiting: OpenFile = {
  id: "f1",
  title: "Matter for Desktop",
  rev: 4,
  doc: before,
  touched: true,
  proposals: [firstProposal],
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  clearDeck("f1");
  clearDeck("f2");
});

function buttonByText(container: Element, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (btn) => btn.textContent?.replace(/[←↑→]/g, "").trim() === label,
  );
  if (!found) throw new Error(`No button labelled "${label}"`);
  return found;
}

function commentField(container: Element): HTMLInputElement {
  const field = container.querySelector<HTMLInputElement>('input[aria-label="Add a comment"]');
  if (!field) throw new Error("No comment field");
  return field;
}

async function typeInto(field: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function mount(run: ReturnType<typeof testWindowPort>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <HeldDesign
        id="f1/home"
        place="preview"
        framed
        open={() => undefined}
        client={testClient()}
      />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return {
    container,
    press: (label: string) => act(async () => buttonByText(container, label).click()),
    type: (value: string) => typeInto(commentField(container), value),
  };
}

test("Almost with no words marks and focuses the comment box and sends nothing; comments travel with whichever verdict is pressed", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
  run.on(Library.answer, () => {
    run.set(
      Library.fileParts,
      {
        ...waiting,
        rev: 5,
        doc: after,
        proposals: [
          {
            ...firstProposal,
            rev: 3,
            options: [{ ...firstOption, cards: [cardAsk] }],
          },
        ],
      },
      { file: "f1" },
    );
    return { rev: 5, waiting: 3, told: "sent" as const };
  });

  const deck = await mount(run);
  expect(deck.container.textContent).toContain("Cards that wait get an amber edge");
  expect(deck.container.textContent).toContain("Amber edge");

  // Pressing Almost with an empty comment box marks it invalid, focuses it, and sends nothing.
  await deck.press("Almost");
  const field = commentField(deck.container);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(field);
  expect(run.callsOf(Library.answer)).toHaveLength(0);
  expect(deck.container.textContent).toContain("1 of 2");

  // Comment travels with Keep as well as Almost; submitting happens once after the last card.
  await deck.type("Clean contrast");
  await deck.press("Keep");
  expect(run.callsOf(Library.answer)).toHaveLength(0);
  expect(deck.container.textContent).toContain("2 of 2");
  expect(deck.container.textContent).toContain("An ask inside a chat");

  await deck.type("Make the card narrower than the message box.");
  await deck.press("Almost");

  expect(run.callsOf(Library.answer)).toEqual([
    {
      file: "f1",
      proposal: "pr1",
      base: 4,
      proposalRev: 2,
      answers: [
        { card: "screen:home", verdict: "keep", words: "Clean contrast" },
        {
          card: "screen:ask",
          verdict: "almost",
          words: "Make the card narrower than the message box.",
        },
      ],
    },
  ]);

  expect(deck.container.textContent).toContain("Done. Kept 1, sent 1 back.");
  expect(deck.container.textContent).toContain(
    "Feedback sent. This card stays here until revised.",
  );
  expect(deck.container.textContent).toContain("Make the card narrower than the message box.");

  // Review remaining returns from Done to the still-waiting card.
  await deck.press("Review remaining");
  expect(deck.container.textContent).toContain("1 of 1");
  expect(deck.container.textContent).toContain("An ask inside a chat");
});

test("clashes ask in place and retry with replace; failed telling keeps Done and offers copyable feedback", async () => {
  const oneCardWaiting: OpenFile = {
    ...waiting,
    proposals: [
      {
        ...firstProposal,
        options: [{ ...firstOption, cards: [cardHome] }],
      },
    ],
  };
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, oneCardWaiting, { file: "f1" });
  run.on(Library.answer, (input) => {
    if (!input.replace) throw new ProposalClashes({ names: ["Home"] });
    run.set(
      Library.fileParts,
      { ...oneCardWaiting, rev: 5, doc: after, proposals: [] },
      { file: "f1" },
    );
    return { rev: 5, told: "failed" as const, why: "The agent session has ended." };
  });

  const deck = await mount(run);
  await deck.type("Ship it");
  await deck.press("Keep");
  expect(deck.container.textContent).toContain("You changed Home since");

  await deck.press("Keep Tomas's version");
  expect(run.callsOf(Library.answer).at(-1)).toEqual({
    file: "f1",
    proposal: "pr1",
    base: 4,
    proposalRev: 2,
    answers: [{ card: "screen:home", verdict: "keep", words: "Ship it" }],
    replace: true,
  });

  expect(deck.container.textContent).toContain("Done. Kept 1.");
  expect(deck.container.textContent).toContain(
    "Tomas could not be told. Copy your answers for it.",
  );
  expect(deck.container.textContent).not.toContain("The agent session has ended.");
  expect(deck.container.querySelector('button[aria-label="Copy feedback"]')).not.toBeNull();
});

test("arrow keys act only in the focused chat deck when two Screens cards sit in one conversation", async () => {
  const oneCardF1: OpenFile = {
    ...waiting,
    proposals: [{ ...firstProposal, options: [{ ...firstOption, cards: [cardHome] }] }],
  };
  const oneCardF2: OpenFile = {
    ...waiting,
    id: "f2",
    title: "Second design",
    proposals: [
      {
        ...firstProposal,
        id: "pr2",
        options: [{ ...firstOption, cards: [cardAsk] }],
      },
    ],
  };
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, oneCardF1, { file: "f1" });
  run.set(Library.fileParts, oneCardF2, { file: "f2" });
  run.on(Library.answer, (input) => {
    const file = input.file === "f1" ? oneCardF1 : oneCardF2;
    run.set(
      Library.fileParts,
      { ...file, rev: 5, doc: after, proposals: [] },
      { file: input.file },
    );
    return { rev: 5, told: "sent" as const };
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <div>
        <section aria-label="First card">
          <HeldDesign
            id="f1/home"
            place="preview"
            framed
            open={() => undefined}
            client={testClient()}
          />
        </section>
        <section aria-label="Second card">
          <HeldDesign
            id="f2/ask"
            place="preview"
            framed
            open={() => undefined}
            client={testClient()}
          />
        </section>
      </div>
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  // Focus outside both cards: Right arrow answers neither.
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(run.callsOf(Library.answer)).toHaveLength(0);

  // Focus Keep on the second card and press Right arrow: only f2 is answered.
  const second = container.querySelector('[aria-label="Second card"]');
  if (!second) throw new Error("Missing second card region");
  const keepTwo = buttonByText(second, "Keep");
  keepTwo.focus();
  await act(async () => {
    keepTwo.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });

  expect(run.callsOf(Library.answer)).toEqual([
    {
      file: "f2",
      proposal: "pr2",
      base: 4,
      proposalRev: 2,
      answers: [{ card: "screen:ask", verdict: "keep" }],
    },
  ]);
});

test("a verdict and comment given in the chat card carry over when opening card 2 big", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
  run.on(Library.answer, () => {
    run.set(Library.fileParts, { ...waiting, rev: 5, doc: after, proposals: [] }, { file: "f1" });
    return { rev: 5, told: "sent" as const };
  });

  const chatHost = document.createElement("div");
  const windowHost = document.createElement("div");
  document.body.append(chatHost, windowHost);
  const chatRoot = createRoot(chatHost);
  const windowRoot = createRoot(windowHost);
  const chatWin = run.window(
    <Suspense>
      <HeldDesign
        id="f1/home"
        place="preview"
        framed
        open={() => undefined}
        client={testClient()}
      />
    </Suspense>,
  );
  await act(async () => chatRoot.render(chatWin.element));
  cleanup = async () => {
    await act(async () => {
      chatRoot.unmount();
      windowRoot.unmount();
    });
    chatHost.remove();
    windowHost.remove();
  };

  // Answer card 1 in the chat card with a comment.
  await typeInto(commentField(chatHost), "Good edge");
  await act(async () => buttonByText(chatHost, "Keep").click());
  expect(run.callsOf(Library.answer)).toHaveLength(0);

  // Back on card 1, a corrected comment is the one that is sent.
  const step = (label: string) =>
    act(async () =>
      chatHost.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click(),
    );
  await step("Previous card");
  await typeInto(commentField(chatHost), "Good edge, a little thinner");
  await step("Next card");

  // Open card 2 big in the window; typing a comment in the chat card syncs live into the big deck
  // and travels when Keep is pressed in the big deck.
  const bigWin = run.window(
    <Deck
      open={waiting}
      current={readParts(waiting.doc)}
      place="window"
      mode="light"
      assetUrlOf={() => () => undefined}
      initialCard="screen:ask"
    />,
  );
  await act(async () => windowRoot.render(bigWin.element));
  expect(windowHost.textContent).toContain("An ask inside a chat");

  await typeInto(commentField(chatHost), "Keep the chat ask");
  expect(commentField(windowHost).value).toBe("Keep the chat ask");
  await act(async () => buttonByText(windowHost, "Keep").click());

  expect(run.callsOf(Library.answer)).toEqual([
    {
      file: "f1",
      proposal: "pr1",
      base: 4,
      proposalRev: 2,
      answers: [
        { card: "screen:home", verdict: "keep", words: "Good edge, a little thinner" },
        { card: "screen:ask", verdict: "keep", words: "Keep the chat ask" },
      ],
    },
  ]);
});

test("in the window, answering the last card keeps Done and Undo visible after the waiting change clears", async () => {
  const oneCardWaiting: OpenFile = {
    ...waiting,
    proposals: [{ ...firstProposal, options: [{ ...firstOption, cards: [cardHome] }] }],
  };
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });

  let setOpenFile: ((next: OpenFile) => void) | undefined;
  function Harness() {
    const [openFile, setOpen] = useState<OpenFile>(oneCardWaiting);
    const [comparing, setComparing] = useState(true);
    const [holdingDeck, setHoldingDeck] = useState(false);
    setOpenFile = setOpen;
    return (
      <ProposalBar
        open={openFile}
        current={readParts(openFile.doc)}
        mode="light"
        saved
        assetUrlOf={() => () => undefined}
        onGoTo={() => undefined}
        comparing={comparing}
        onCompare={setComparing}
        picked={undefined}
        onPick={() => undefined}
        holdingDeck={holdingDeck}
        onHoldChange={setHoldingDeck}
      />
    );
  }

  run.on(Library.answer, () => {
    setOpenFile?.({ ...oneCardWaiting, rev: 5, doc: after, proposals: [] });
    return { rev: 5, told: "sent" as const };
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(<Harness />);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  await act(async () => buttonByText(container, "Keep").click());
  expect(container.textContent).toContain("Done. Kept 1.");
  expect(buttonByText(container, "Undo")).toBeDefined();
});

test("wide deck keeps the head on one line with an expandable sentence and parts suffix while chat preview stays unchanged", async () => {
  const brings = [
    "color.asks-edge",
    "Asks in a chat: cleaner: ap-ok → Asks in a chat: cleaner",
    "Asks in a chat: cleaner: qu-send → Asks in a chat: cleaner",
    "color.asks-bg",
    "radius.ask-card",
  ];
  const cardWithParts: CardWire = { ...cardAsk, brings };
  const fileWithParts: OpenFile = {
    ...waiting,
    proposals: [
      {
        ...firstProposal,
        options: [{ ...firstOption, cards: [cardWithParts, cardHome] }],
      },
    ],
  };

  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, fileWithParts, { file: "f1" });

  const wideHost = document.createElement("div");
  const previewHost = document.createElement("div");
  document.body.append(wideHost, previewHost);
  const wideRoot = createRoot(wideHost);
  const previewRoot = createRoot(previewHost);

  const wideWin = run.window(
    <Deck
      open={fileWithParts}
      current={readParts(fileWithParts.doc)}
      place="window"
      mode="dark"
      assetUrlOf={() => () => undefined}
    />,
  );
  const previewWin = run.window(
    <Deck
      open={fileWithParts}
      current={readParts(fileWithParts.doc)}
      place="preview"
      framed
      mode="dark"
      assetUrlOf={() => () => undefined}
    />,
  );

  await act(async () => {
    wideRoot.render(wideWin.element);
    previewRoot.render(previewWin.element);
  });
  cleanup = async () => {
    await act(async () => {
      wideRoot.unmount();
      previewRoot.unmount();
    });
    wideHost.remove();
    previewHost.remove();
  };

  // Wide deck: short placeholder, same accessible name, one-line head button with sentence + "· 5 parts" suffix.
  const wideField = commentField(wideHost);
  expect(wideField.placeholder).toBe("Comment…");
  expect(wideHost.textContent).not.toContain("color.asks-edge");
  const headBtn = wideHost.querySelector<HTMLButtonElement>("button.screens-deck-look-btn");
  if (!headBtn) throw new Error("Missing wide head button");
  expect(headBtn.getAttribute("aria-expanded")).toBe("false");
  expect(headBtn.getAttribute("title")).toBe(cardWithParts.look);
  expect(headBtn.textContent).toContain(cardWithParts.look);
  expect(headBtn.textContent).toContain("· 5 parts");
  expect(wideHost.querySelector(".screens-deck-details")).toBeNull();

  // First press opens the wrapped sentence and today's Comes with list under the line.
  await act(async () => headBtn.click());
  expect(headBtn.getAttribute("aria-expanded")).toBe("true");
  const details = wideHost.querySelector(".screens-deck-details");
  expect(details?.textContent).toContain(cardWithParts.look);
  expect(details?.textContent).toContain("Comes with color.asks-edge");
  expect(details?.textContent).toContain("and 2 more");

  // Second press closes them again.
  await act(async () => headBtn.click());
  expect(headBtn.getAttribute("aria-expanded")).toBe("false");
  expect(wideHost.querySelector(".screens-deck-details")).toBeNull();

  // Re-open, then step to card 2: expanded state resets closed and no parts suffix shows.
  await act(async () => headBtn.click());
  expect(headBtn.getAttribute("aria-expanded")).toBe("true");

  // Chat preview stays unchanged: full placeholder and inline Comes with line.
  expect(commentField(previewHost).placeholder).toBe("Add a comment (optional)");
  expect(previewHost.textContent).toContain("Comes with color.asks-edge");
  expect(previewHost.textContent).not.toContain("· 5 parts");

  const nextBtn = wideHost.querySelector<HTMLButtonElement>('button[aria-label="Next card"]');
  if (!nextBtn) throw new Error("Missing Next card button");
  await act(async () => nextBtn.click());
  const nextHeadBtn = wideHost.querySelector<HTMLButtonElement>("button.screens-deck-look-btn");
  expect(nextHeadBtn?.getAttribute("aria-expanded")).toBe("false");
  expect(nextHeadBtn?.textContent).toContain(cardHome.look);
  expect(nextHeadBtn?.textContent).not.toContain("part");
  expect(wideHost.querySelector(".screens-deck-details")).toBeNull();
});
