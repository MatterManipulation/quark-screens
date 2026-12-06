// @vitest-environment jsdom
import { testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Op } from "../src/model/op-types.js";
import type { DesignFile, Journey, Node } from "../src/model/types.js";
import { journeyWords } from "../ui/play/journeys/words.js";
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
  Object.assign(globalThis, { ResizeObserver: Quiet, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
});

const button = (id: string, words: string): Node => ({
  id,
  type: "frame",
  children: [{ id: `${id}-label`, type: "text", text: words }],
});
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  start: { screen: "pairing" },
  links: [
    { from: { screen: "pairing", layer: "paste" }, to: { screen: "pairing", state: "failed" } },
    { from: { screen: "pairing", state: "failed", layer: "retry" }, to: { screen: "home" } },
  ],
  pages: [
    {
      id: "p",
      name: "Pairing",
      screens: [
        {
          id: "pairing",
          name: "Pairing",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [button("paste", "Paste the code"), button("retry", "Try again")],
          },
          states: [{ id: "failed", name: "Failed", delta: {} }],
        },
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 400,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "hi", type: "text", text: "Hi Mira" }],
          },
          ends: true,
        },
      ],
    },
  ],
};

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.useRealTimers();
});

async function mount(doc: DesignFile, onEdit: (ops: readonly Op[]) => string | undefined) {
  const run = testWindowPort();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <Player
        file={doc}
        assetUrl={() => undefined}
        variant="window"
        onEdit={(ops) => onEdit(ops)}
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
      const found = [...document.body.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === name || item.getAttribute("aria-label") === name,
      );
      if (!found) throw new Error(`No ${name} button`);
      found.click();
    });
  const layer = (id: string) =>
    act(async () => {
      (container.querySelector(`[data-layer="${id}"]`) as HTMLElement).click();
    });
  return { container, press, layer };
}

test("Record, play the flow, Stop names it, Save keeps it as a journey", async () => {
  const sent: (readonly Op[])[] = [];
  const player = await mount(file, (ops) => {
    sent.push(ops);
    return undefined;
  });
  await player.press("Record");
  expect(player.container.textContent).toContain("Recording from Pairing");
  await player.layer("paste");
  await player.layer("retry");
  expect(player.container.textContent).toContain("Press “Try again”");
  await player.press("Stop recording");
  const field = document.body.querySelector<HTMLInputElement>('input[aria-label="Journey name"]');
  expect(field?.value).toBe("Pairing to Home");
  await player.press("Save");
  expect(sent).toEqual([
    [
      {
        op: "journey",
        id: "pairing-to-home",
        name: "Pairing to Home",
        from: { screen: "pairing" },
        steps: [
          { press: "paste" },
          { expect: { screen: "pairing", state: "failed" } },
          { press: "retry" },
          // Home ends with no way on: Try it says Finished, so the recording does too.
          { expect: { screen: "home", finished: true } },
        ],
      },
    ],
  ]);
});

/** Let playback take a step at a time: each step's timer is set once the last has drawn. */
async function beats(count: number) {
  for (let beat = 0; beat < count; beat++) await act(async () => vi.advanceTimersByTime(800));
}

const journey: Journey = {
  id: "fail-retry-home",
  name: "Fail, retry, home",
  from: { screen: "pairing" },
  steps: [
    { press: "paste" },
    { expect: { screen: "pairing", state: "failed" } },
    { press: "retry" },
    { expect: { screen: "home", layer: "hi", text: "Hi Mira" } },
  ],
};

test("the list plays a journey back and marks the step that fails", async () => {
  vi.useFakeTimers();
  const broken = { ...file, links: file.links?.slice(0, 1), journeys: [journey] };
  const player = await mount(broken, () => undefined);
  await player.press("Journeys");
  expect(player.container.textContent).toContain("Fails at step 3");
  await player.press("Fail, retry, homeFails at step 3");
  await beats(6);
  const failed = player.container.querySelector('[data-mark="fail"]');
  expect(failed?.textContent).toContain("Press “Try again”");
  expect(failed?.textContent).toContain("“Try again” leads nowhere on Pairing · Failed.");
  expect(player.container.querySelector('[data-pointing="fail"]')?.getAttribute("data-layer")).toBe(
    "retry",
  );
});

test("a passing journey plays to its end", async () => {
  vi.useFakeTimers();
  const player = await mount({ ...file, journeys: [journey] }, () => undefined);
  await player.press("Journeys");
  await player.press("Fail, retry, homePasses");
  await beats(8);
  expect(player.container.querySelector(".screens-journeys-status")?.textContent).toBe("Passes");
  expect(player.container.textContent).toContain("Hi Mira");
});

test("steps read by the layers' words", () => {
  expect(journeyWords(file, journey)).toEqual([
    "Press “Paste the code”",
    "See Pairing · Failed",
    "Press “Try again”",
    "See “Hi Mira” on Home",
  ]);
});
