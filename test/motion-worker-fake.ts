// Scripted motion workers for jsdom, which has no Worker: each start is recorded, and a test
// answers as the worker would (ready, error, captured), always on a microtask like a real one.
import type { HostToMotionMessage, MotionError } from "../ui/art/motion-worker.js";
import { setMotionWorkerSpawner } from "../ui/art/motion-worker-host.js";

export type FakeMotionWorker = {
  readonly code: string;
  readonly fps: number;
  readonly posted: HostToMotionMessage[];
  readonly terminated: boolean;
  ready(): void;
  /** A live `init` mounted and drew its first frame. */
  started(): void;
  error(error: MotionError): void;
  captured(reqId: string, png: string): void;
};

/** Install the fakes until the test ends (the setup file restores silent workers). */
export function fakeMotionWorkers(script?: {
  readonly onStart?: (worker: FakeMotionWorker) => void;
  readonly onPost?: (worker: FakeMotionWorker, message: HostToMotionMessage) => void;
  /** Answer even once terminated, as a message already queued when the host moved on would. */
  readonly late?: boolean;
}): FakeMotionWorker[] {
  const workers: FakeMotionWorker[] = [];
  setMotionWorkerSpawner((code, fps, events) => {
    let terminated = false;
    const later = (fn: () => void) => queueMicrotask(() => (terminated && !script?.late) || fn());
    const worker: FakeMotionWorker = {
      code,
      fps,
      posted: [],
      get terminated() {
        return terminated;
      },
      ready: () => later(events.onReady),
      started: () => later(() => events.onStarted?.()),
      error: (error) => later(() => events.onError(error)),
      captured: (reqId, png) => later(() => events.onCaptured?.(reqId, png)),
    };
    workers.push(worker);
    script?.onStart?.(worker);
    return {
      post(message) {
        if (terminated) return;
        worker.posted.push(message);
        script?.onPost?.(worker, message);
      },
      terminate() {
        terminated = true;
      },
    };
  });
  return workers;
}

/** A worker that answers every capture with `png` (once, or `times` over). */
export function capturingWorkers(png: string, times = 1): FakeMotionWorker[] {
  return fakeMotionWorkers({
    onStart: (worker) => worker.ready(),
    onPost: (worker, message) => {
      if (message.type !== "capture") return;
      for (let i = 0; i < times; i++) worker.captured(message.reqId, png);
    },
  });
}
