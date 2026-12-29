// The comparison's worker: built ahead (Matter's build makes a window one file, with no worker),
// so the file the quark carries must be what its source builds to now, or looks would judge by
// old rules. One that can't start is said, and never left running.
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { afterEach, expect, test, vi } from "vitest";
// @ts-expect-error a plain script
import { options } from "../scripts/worker.mjs";
import type { Input } from "../ui/art/measured.js";
import { measuredApart } from "../ui/art/measured-host.js";

afterEach(() => vi.unstubAllGlobals());

test("the worker shipped carries pixelmatch's licence", () => {
  expect(readFileSync(options.outfile, "utf8")).toContain(
    readFileSync("node_modules/pixelmatch/LICENSE", "utf8").trim(),
  );
});

test("the worker shipped is the one its source builds (else run node scripts/worker.mjs)", async () => {
  const built = await build({ ...options, write: false });
  expect(built.outputFiles?.[0]?.text).toBe(readFileSync(options.outfile, "utf8"));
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
