// Starts and talks to motion workers for the live canvas and still capture. The real spawner runs
// each motion in its own module Worker from a blob: URL (allowed by Matter's `worker-src 'self'
// blob:`); tests swap in their own with `setMotionWorkerSpawner`, since jsdom has no Worker.
import {
  buildMotionWorkerSource,
  type HostToMotionMessage,
  MOTION_PARSED_SENTINEL,
  type MotionError,
  motionParseCheckSource,
  pngBytesToDataUri,
  validateMotionWorkerMessage,
} from "./motion-worker.js";

/** How long the parse check behind a bare module `error` event may take. */
const PARSE_CHECK_TIMEOUT_MS = 1000;

export type MotionWorkerEvents = {
  /** The motion's module ran and handed over its mount function. */
  readonly onReady: () => void;
  /** A live `init` mounted and drew its first frame. */
  readonly onStarted?: () => void;
  /** A compile, init or frame error, with the user's 1-based line when known. */
  readonly onError: (error: MotionError) => void;
  /** A still, already checked to be a PNG data URI within bounds. */
  readonly onCaptured?: (reqId: string, png: string) => void;
};

export type MotionWorkerHandle = {
  readonly post: (message: HostToMotionMessage, transfer?: Transferable[]) => void;
  /** Kills the worker at once, mid-loop or not; no event arrives after. Safe to call again. */
  readonly terminate: () => void;
};

/** Starts a worker for `code`. Events always arrive asynchronously, never inside this call. */
export type MotionWorkerSpawner = (
  code: string,
  fps: number,
  events: MotionWorkerEvents,
) => MotionWorkerHandle;

/** An ErrorEvent's message (without "Uncaught ") and line; a bare Event has neither. */
function errorParts(event: Event): { readonly message: string; readonly lineno: number } {
  const { message, lineno } = event as Partial<ErrorEvent>;
  return {
    message: typeof message === "string" ? message.replace(/^Uncaught /, "") : "",
    lineno: typeof lineno === "number" && Number.isFinite(lineno) ? lineno : 0,
  };
}

const blobUrl = (source: string) =>
  URL.createObjectURL(new Blob([source], { type: "text/javascript" }));

/**
 * Explain a module Worker that failed with a bare `error` event: parse the code in a classic
 * worker whose first statement throws, so none of it runs. A SyntaxError carries the message and
 * the user's line; the sentinel means it parsed and the module failed for another reason.
 */
function explainLoadFailure(code: string, report: (error: MotionError) => void): () => void {
  let url: string | undefined;
  let probe: Worker | undefined;
  let done = false;
  const finish = (error: MotionError) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    probe?.terminate();
    if (url) URL.revokeObjectURL(url);
    report(error);
  };
  const generic: MotionError = {
    phase: "compile",
    message: "Motion code didn't load as a module (a syntax error, or this window's policy).",
  };
  const timer = setTimeout(() => finish(generic), PARSE_CHECK_TIMEOUT_MS);
  try {
    url = blobUrl(motionParseCheckSource(code));
    probe = new Worker(url);
    probe.onerror = (event: Event) => {
      event.preventDefault();
      const { message, lineno } = errorParts(event);
      if (!message || message.includes(MOTION_PARSED_SENTINEL)) return finish(generic);
      finish({ phase: "compile", message, ...(lineno > 0 && { line: lineno }) });
    };
  } catch {
    finish(generic);
  }
  return () => finish(generic);
}

/** The real spawner: a module Worker per motion, its blob: URL revoked once it is ready. */
export const spawnModuleWorker: MotionWorkerSpawner = (code, fps, events) => {
  let stopped = false;
  let worker: Worker | undefined;
  let url: string | undefined;
  let stopExplaining: (() => void) | undefined;
  const revoke = () => {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  };
  const terminate = () => {
    stopped = true;
    stopExplaining?.();
    worker?.terminate();
    worker = undefined;
    revoke();
  };
  const report = (error: MotionError) => {
    if (!stopped) events.onError(error);
  };
  const handle: MotionWorkerHandle = {
    post: (message, transfer = []) => {
      if (!stopped) worker?.postMessage(message, transfer);
    },
    terminate,
  };

  const built = buildMotionWorkerSource(code, fps);
  if (!built.ok) {
    queueMicrotask(() => report(built.error));
    return handle;
  }
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") {
    queueMicrotask(() =>
      report({
        phase: "init",
        message: "This window can't run motions: no OffscreenCanvas worker.",
      }),
    );
    return handle;
  }
  try {
    url = blobUrl(built.source);
    worker = new Worker(url, { type: "module", name: "screens-motion" });
  } catch (err) {
    revoke();
    const message = err instanceof Error ? err.message : String(err);
    queueMicrotask(() =>
      report({ phase: "init", message: `Motion worker didn't start: ${message}` }),
    );
    return handle;
  }

  worker.onmessage = (event: MessageEvent) => {
    if (stopped) return;
    const msg = validateMotionWorkerMessage(event.data);
    if (!msg) {
      // A still too big to keep fails now, not at the capture's timeout.
      const data = event.data as { readonly type?: unknown } | null;
      if (typeof data === "object" && data?.type === "captured")
        events.onError({
          phase: "frame",
          message: "The captured still is over 4 MB or isn't a PNG.",
        });
      return;
    }
    if (msg.type === "ready") {
      revoke();
      events.onReady();
    } else if (msg.type === "started") {
      events.onStarted?.();
    } else if (msg.type === "error") {
      events.onError({
        phase: msg.phase,
        message: msg.message,
        ...(msg.line !== undefined && { line: msg.line }),
      });
    } else {
      const png = pngBytesToDataUri(msg.png);
      if (png) events.onCaptured?.(msg.reqId, png);
      else events.onError({ phase: "frame", message: "The captured still isn't a valid PNG." });
    }
  };
  // The runtime reports its own errors as messages; what reaches here failed before it ran.
  worker.onerror = (event: Event) => {
    event.preventDefault();
    if (stopped) return;
    const { message, lineno } = errorParts(event);
    if (message) {
      const line = lineno - built.userLineOffset;
      report({ phase: "compile", message, ...(line > 0 && { line }) });
      return;
    }
    stopExplaining = explainLoadFailure(code, report);
  };
  return handle;
};

let spawner: MotionWorkerSpawner = spawnModuleWorker;

/** Start a motion worker with the current spawner. */
export function startMotionWorker(
  code: string,
  fps: number,
  events: MotionWorkerEvents,
): MotionWorkerHandle {
  return spawner(code, fps, events);
}

/** Test seam: swap the spawner (jsdom has no Worker); no argument restores the real one. */
export function setMotionWorkerSpawner(next?: MotionWorkerSpawner): void {
  spawner = next ?? spawnModuleWorker;
}
