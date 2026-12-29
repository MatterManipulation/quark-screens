// The worker's whole program. `node scripts/worker.mjs` builds it to assets/measured-worker.js,
// which quark.json carries: the window's own bundle can't hold a worker.
import { type Input, measured } from "./measured.js";

const port = self as unknown as {
  onmessage: (event: { data: Input }) => void;
  postMessage: (answer: unknown, transfer?: Transferable[]) => void;
};
port.onmessage = ({ data }) => {
  const answer = measured(data);
  port.postMessage(answer, [answer.diff.data.buffer as ArrayBuffer]);
};
