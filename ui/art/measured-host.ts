// Runs a comparison's pixel work in a worker, so Matter's window stays free meanwhile.
import type { Input, Measured } from "./measured.js";

/** How many run at once: half the computer's cores, 4 at most. */
export const lanes = Math.min(4, Math.ceil(navigator.hardwareConcurrency / 2));

/** With this code's own `?revision=`, so an open window never gets a newer version's worker. */
const url = () =>
  new URL(`./files/measured-worker.js${new URL(import.meta.url).search}`, import.meta.url);

/** Takes both pictures' pixels with it: `input` can't be read after. Aborting ends the worker,
 * which the browser lets run on for up to 2 seconds when it is busy. */
export async function measuredApart(input: Input, signal: AbortSignal): Promise<Measured> {
  const worker = new Worker(url());
  try {
    return await new Promise<Measured>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Measured>) => resolve(data);
      worker.onerror = ({ message }) =>
        reject(new Error(message || "the comparison's worker didn't load."));
      signal.addEventListener("abort", () => reject(signal.reason));
      worker.postMessage(input, [
        input.ours.data.buffer as ArrayBuffer,
        input.reference.data.buffer as ArrayBuffer,
      ]);
    });
  } finally {
    worker.terminate();
  }
}
