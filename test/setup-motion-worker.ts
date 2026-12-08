// jsdom has no Worker or OffscreenCanvas: here every motion worker stays silent, as a page whose
// worker never loads would, unless a test scripts its own (`motion-worker-fake.ts`).
import { afterEach } from "vitest";
import { type MotionWorkerSpawner, setMotionWorkerSpawner } from "../ui/art/motion-worker-host.js";

const silent: MotionWorkerSpawner = () => ({ post() {}, terminate() {} });
setMotionWorkerSpawner(silent);
afterEach(() => setMotionWorkerSpawner(silent));
