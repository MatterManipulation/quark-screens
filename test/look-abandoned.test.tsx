// @vitest-environment jsdom
// A look that ran out of time or failed stops drawing, so the next one doesn't wait behind it.
import { testClient, testWindowPort } from "@matter/testing";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DesignFile } from "../src/model/types.js";
import type { PictureJob } from "../src/pictures.js";
import { Capture } from "../src/service.js";
import { CaptureController } from "../ui/art/capture.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The drawings under way, each held until the test ends it. */
const drawing = vi.hoisted((): { done: () => void; fail: (error: Error) => void }[] => []);
vi.mock("../ui/art/raster.js", async (original) => ({
  ...(await original<typeof import("../ui/art/raster.js")>()),
  freeze: async () => ({ markup: "", fonts: [] }),
  rasterize: () =>
    new Promise((done, fail) => drawing.push({ done: () => done(new Image()), fail })),
}));
// Two at once, whatever this computer has.
vi.mock("../ui/art/measured-host.js", () => ({ lanes: 2 }));

const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light"], set: {} },
  pages: [
    {
      id: "p",
      name: "Main",
      screens: ["a", "b", "c"].map((id) => ({
        id,
        name: id,
        w: 390,
        h: 844,
        x: 0,
        y: 0,
        root: { id: "root", type: "frame", children: [] },
      })),
    },
  ],
};
const jobOf = (ref?: string): PictureJob & { id: string } => ({
  id: "job",
  file,
  cases: ["a", "b", "c"].map((screen) => ({ screen, mode: "light", ...(ref && { ref }) })),
  assets: "/tmp/none",
});

const root = createRoot(document.createElement("div"));
let port = testWindowPort();
const start = async (job: PictureJob) => {
  port.set(Capture.pending, { job: JSON.stringify(job) });
  await act(async () =>
    root.render(port.window(<CaptureController client={testClient()} />).element),
  );
};
const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));

beforeEach(() => {
  drawing.length = 0;
  port = testWindowPort();
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve(), add() {} },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    fillText() {},
    drawImage() {},
  } as never);
});
afterEach(() => act(async () => root.render(null)));

test("no further case is drawn once nobody waits for the picture", async () => {
  await start(jobOf());
  await vi.waitFor(() => expect(drawing).toHaveLength(1));
  // Still waited for: the next case follows.
  drawing[0]?.done();
  await vi.waitFor(() => expect(drawing).toHaveLength(2));

  await act(async () => port.set(Capture.pending, {}));
  drawing[1]?.done();
  await settled();

  expect(drawing).toHaveLength(2);
  expect(port.callsOf(Capture.done)).toEqual([]);
});

test("a case abandoned while it is drawn isn't measured", async () => {
  await start(jobOf("picture"));
  await vi.waitFor(() => expect(drawing).toHaveLength(2));

  await act(async () => port.set(Capture.pending, {}));
  for (const one of [...drawing]) one.done();
  await settled();

  // Measuring would draw the case again, at 1×.
  expect(drawing).toHaveLength(2);
});

test("when one case fails, the others stop and the look says why", async () => {
  await start(jobOf("picture"));
  await vi.waitFor(() => expect(drawing).toHaveLength(2));

  drawing[0]?.fail(new Error("no such picture."));
  await settled();
  drawing[1]?.done();
  await settled();

  expect(drawing).toHaveLength(2);
  expect(port.callsOf(Capture.done)).toMatchObject([{ id: "job", failed: "no such picture." }]);
});
