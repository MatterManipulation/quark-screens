// The comparison's worker: built ahead (Matter's build makes a window one file, with no worker),
// so the file the quark carries must be built from today's source, or looks would judge by old
// rules. A new bundler alone doesn't make it old. One that can't start is said, and never left
// running.
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { afterEach, expect, test, vi } from "vitest";
// @ts-expect-error a plain script
import { file, worker } from "../scripts/worker.mjs";
import { type Input, type Measured, measured } from "../ui/art/measured.js";
import { measuredApart } from "../ui/art/measured-host.js";

afterEach(() => vi.unstubAllGlobals());

const shipped = readFileSync(file, "utf8");

test("the worker shipped carries pixelmatch's licence", () => {
  expect(shipped).toContain(readFileSync("node_modules/pixelmatch/LICENSE", "utf8").trim());
});

test("the worker shipped is built from today's source (else run node scripts/worker.mjs)", async () => {
  expect(/Built from (\w+)/.exec(shipped)?.[1]).toBe((await worker()).from);
});

test("the worker shipped answers as its source does", () => {
  const drawn = (x0: number, blue: number) => {
    const data = new Uint8ClampedArray(40 * 40 * 4).fill(255);
    for (let y = 10; y < 30; y++)
      for (let x = x0; x < x0 + 16; x++) data.set([20, 60, blue, 255], (y * 40 + x) * 4);
    return { data, width: 40, height: 40 };
  };
  const input: Input = {
    ours: drawn(8, 200),
    reference: drawn(12, 90),
    factor: 1,
    layers: [{ id: "card", x: 8, y: 10, w: 16, h: 20, kind: "shape" }],
    tolerance: 1,
    declared: { factor: 1 },
  };
  const sent: Measured[] = [];
  const port = {
    postMessage: (answer: Measured) => sent.push(answer),
    onmessage: (_: { data: Input }) => {},
  };
  vi.stubGlobal("self", port);
  runInThisContext(shipped);

  port.onmessage({ data: input });

  // The picture apart: a difference in it would print every pixel.
  const { diff, ...answer } = measured(input);
  const { diff: sentDiff, ...sentAnswer } = sent[0] as Measured;
  expect(answer.changed).toBeGreaterThan(0);
  expect(sentAnswer).toEqual(answer);
  expect(Buffer.from(sentDiff.data).equals(Buffer.from(diff.data))).toBe(true);
});

/** A worker that does nothing until the test answers for it. */
class Still {
  static made: Still[] = [];
  onerror?: (event: { message?: string }) => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() {
    Still.made.push(this);
  }
}
const picture = () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
const comparing = (signal: AbortSignal) => {
  vi.stubGlobal("Worker", Still);
  const input = { ours: picture(), reference: picture() } as Input;
  const answer = measuredApart(input, signal);
  return { input, answer, worker: Still.made.at(-1) as Still };
};

test("a worker that can't load fails the comparison in words, and is ended", async () => {
  const { answer, worker } = comparing(new AbortController().signal);
  worker.onerror?.({});
  await expect(answer).rejects.toThrow("the comparison's worker didn't load.");
  expect(worker.terminate).toHaveBeenCalledOnce();
});

test("a comparison nobody waits for any more ends its worker", async () => {
  const stop = new AbortController();
  const { answer, worker } = comparing(stop.signal);
  const refusal = answer.catch((error) => error);
  stop.abort();
  await vi.waitFor(() => expect(worker.terminate).toHaveBeenCalledOnce());
  expect(await refusal).toBe(stop.signal.reason);
});

test("both pictures are handed to the worker, not copied", () => {
  const { input, worker } = comparing(new AbortController().signal);
  expect(worker.postMessage).toHaveBeenCalledWith(input, [
    input.ours.data.buffer,
    input.reference.data.buffer,
  ]);
});
