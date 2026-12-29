// @vitest-environment jsdom
import { testClient, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { partsOf, readParts, withPatch } from "../src/model/parts.js";
import type { DesignFile } from "../src/model/types.js";
import { Library, type OpenFile, ProposalClashes } from "../src/service.js";
import { HeldDesign } from "../ui/held/Held.js";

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
  const win = run.window(
    <Suspense>
      <HeldDesign
        id="f1/pair"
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
  const press = (name: string) =>
    act(async () => {
      const button = [...container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === name,
      );
      if (!button) throw new Error(`No ${name} button`);
      button.click();
    });
  return { container, press };
}

test("Keep in the card keeps the reviewed revision; Undo saves the design from before", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.fileParts, { ...waiting, rev: 5, doc: after, proposals: [] }, { file: "f1" });
    return { rev: 5 };
  });
  run.on(Library.savePatch, () => ({ rev: 6 }));
  const card = await mount(run);

  expect(card.container.textContent).toContain("Tomas changed Pair");
  await card.press("Keep");
  expect(run.callsOf(Library.keep)).toEqual([
    { file: "f1", proposal: "pr1", base: 4, proposalRev: 2 },
  ]);
  expect(card.container.textContent).toContain("Kept Tomas's change");

  await card.press("Undo");
  const [undo] = run.callsOf(Library.savePatch);
  expect(undo?.base).toBe(5);
  expect(withPatch(readParts(after), undo?.patch ?? {})).toEqual(design("Matter"));
});

test("Undo goes once the file moved past the revision Keep made", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.fileParts, { ...waiting, rev: 5, doc: after, proposals: [] }, { file: "f1" });
    return { rev: 5 };
  });
  const card = await mount(run);
  await card.press("Keep");
  expect(card.container.textContent).toContain("Kept");

  await act(async () =>
    run.set(Library.fileParts, { ...waiting, rev: 6, doc: after, proposals: [] }, { file: "f1" }),
  );
  expect(card.container.textContent).not.toContain("Kept");
});

test("Compare shows one side at a time, now first", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
  const card = await mount(run);
  expect(card.container.textContent).toContain("Pair Studio desk");

  await card.press("Compare");
  expect(card.container.textContent).toContain("Matter");
  expect(card.container.textContent).not.toContain("Pair Studio desk");
  await card.press("Proposed");
  expect(card.container.textContent).toContain("Pair Studio desk");
});

const clashing = (run: ReturnType<typeof testWindowPort>) => {
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  run.set(Library.fileParts, waiting, { file: "f1" });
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
      Library.fileParts,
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
  await act(async () => run.set(Library.fileParts, { ...waiting, rev: 5 }, { file: "f1" }));
  expect(card.container.textContent).not.toContain("Keep Tomas's version");
  expect(card.container.textContent).toContain("Tomas changed Pair");
});

test("the card shows the agent's options, one tap each, and Keep keeps the picked one", async () => {
  const run = testWindowPort();
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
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
  run.set(Library.fileParts, offered, { file: "f1" });
  run.on(Library.keep, () => {
    run.set(Library.fileParts, { ...offered, rev: 5, doc: bold, proposals: [] }, { file: "f1" });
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
  run.set(Library.files, { files: [], assets: "/assets", trash: [] });
  const [first] = waiting.proposals;
  if (!first) throw new Error("no proposal");
  const patch = partsOf(design("Pair Studio desk, with Mira's colours"));
  const option = { ...first.options[0], patch } as (typeof first.options)[number];
  run.set(
    Library.fileParts,
    { ...waiting, proposals: [{ ...first, options: [option] }] },
    { file: "f1" },
  );
  const card = await mount(run);
  await card.press("Compare");
  await card.press("Proposed");
  expect(card.container.textContent).toContain("Pair Studio desk, with Mira's colours");
});
