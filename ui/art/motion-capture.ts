// Headless motion still capture engine (`settleMotions` + shared serialized `captureMotionStill`):
// Captures deterministic `t = node.stillAt ?? motion.stillAt ?? 0` PNG frames at `dpr = scale`
// in one reusable motion worker (same code and fps), which mounts afresh on a brand-new
// OffscreenCanvas per capture. A 2-second hard timeout or any error terminates the worker, even
// mid `while (true)`; every PNG is checked (magic, IHDR `<= 8192×8192`, size) and decoded first.
import {
  hashMotionCode,
  resolveMotionParams,
  resolveMotionTokens,
} from "../../src/model/motions.js";
import { makeResolver } from "../../src/model/tokens.js";
import type { DesignFile, Motion, MotionParamValue } from "../../src/model/types.js";
import { type MotionPool, motionStillKey } from "./motion-pool.js";
import { type MotionError, type MotionRenderPayload, validatePngDataUri } from "./motion-worker.js";
import { type MotionWorkerHandle, startMotionWorker } from "./motion-worker-host.js";

/** Hard per-capture timeout before the capture worker is terminated and started afresh. */
export const DEFAULT_MOTION_CAPTURE_TIMEOUT_MS = 2000;

export type SettleMotionsOptions = {
  /** Motion definitions by ID (defaults to `file.motions`). */
  readonly motions?: Readonly<Record<string, Motion>>;
  /** Device pixel ratio / capture scale (default 2). */
  readonly scale?: number;
  /** Hard per-motion timeout in ms (default 2000). */
  readonly timeoutMs?: number;
  /** Optional still cache to read from / populate. */
  readonly pool?: MotionPool;
};

export type CaptureMotionStillOptions = {
  readonly motionId?: string;
  readonly motion: Motion;
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
  readonly mode: string;
  readonly light: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionParamValue>>;
  readonly stillAt?: number;
  readonly pool?: MotionPool;
  readonly timeoutMs?: number;
};

export type CaptureMotionStillResult =
  | { readonly ok: true; readonly png: string }
  | { readonly ok: false; readonly error: MotionError };

function parseJsonObject(raw: string | null): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {}
  return undefined;
}

/**
 * Read unzoomed design dimensions for a `[data-motion-id]` element: prefers explicit
 * `data-motion-w` / `data-motion-h`, then unzoomed `offsetWidth` / `offsetHeight`,
 * then inline style width/height, and finally `getBoundingClientRect()` / `160`.
 */
function measureBox(el: HTMLElement): { readonly width: number; readonly height: number } {
  const attrW = Number(el.getAttribute("data-motion-w"));
  const attrH = Number(el.getAttribute("data-motion-h"));
  const rect =
    !(Number.isFinite(attrW) && attrW > 0 && Number.isFinite(attrH) && attrH > 0) &&
    (el.offsetWidth <= 0 || el.offsetHeight <= 0)
      ? el.getBoundingClientRect()
      : undefined;
  const width =
    Number.isFinite(attrW) && attrW > 0
      ? attrW
      : el.offsetWidth > 0
        ? el.offsetWidth
        : Number.parseFloat(el.style.width) || (rect && rect.width > 0 ? rect.width : 160);
  const height =
    Number.isFinite(attrH) && attrH > 0
      ? attrH
      : el.offsetHeight > 0
        ? el.offsetHeight
        : Number.parseFloat(el.style.height) || (rect && rect.height > 0 ? rect.height : 160);
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

function addError(map: Map<string, string[]>, layerId: string, message: string): void {
  const list = map.get(layerId) ?? [];
  list.push(message);
  map.set(layerId, list);
}

/**
 * Verify a captured PNG before caching or displaying: checks strict base64 + PNG magic +
 * IHDR dimensions `<= 8192×8192` everywhere, and in real browser environments also verifies
 * `Image.decode()` succeeds.
 */
export async function verifyCapturedPng(
  png: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  const header = validatePngDataUri(png);
  if (!header.ok) return header;
  // In real browsers (non-jsdom), confirm the PNG actually decodes without corruption.
  const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent ?? "");
  if (!isJsdom && typeof Image !== "undefined") {
    const decoded = await new Promise<boolean>((resolve) => {
      const probe = new Image();
      probe.onload = () => {
        if (typeof probe.decode === "function") {
          probe.decode().then(
            () => resolve(probe.naturalWidth > 0 && probe.naturalHeight > 0),
            () => resolve(false),
          );
        } else {
          resolve(probe.naturalWidth > 0 && probe.naturalHeight > 0);
        }
      };
      probe.onerror = () => resolve(false);
      probe.src = png;
    });
    if (!decoded) return { ok: false, reason: "Captured PNG failed image decoding." };
  }
  return { ok: true };
}

async function injectStillImage(container: HTMLElement, png: string): Promise<void> {
  let img = container.querySelector<HTMLImageElement>("img[data-motion-still]");
  if (!img) {
    img = document.createElement("img");
    img.setAttribute("data-motion-still", "");
    img.alt = "";
    img.style.position = "absolute";
    img.style.inset = "0";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.objectFit = "contain";
    img.style.display = "block";
    container.appendChild(img);
  }
  img.style.visibility = "visible";
  img.src = png;
  if (typeof img.decode === "function") {
    await img.decode().catch(() => {});
  }
}

type CaptureResult =
  | { readonly ok: true; readonly png: string }
  | {
      readonly ok: false;
      readonly error: MotionError;
      readonly message: string;
      readonly destroy: boolean;
    };

/** What the capture in flight wants told; captures run one at a time. */
type CaptureListener = {
  readonly ready: () => void;
  readonly error: (error: MotionError) => void;
  readonly captured: (reqId: string, png: string) => void;
};

class CaptureSandbox {
  private worker: MotionWorkerHandle | null = null;
  private loadedCode: string | null = null;
  private loadedFps: number | null = null;
  private isReady = false;
  private listener: CaptureListener | null = null;
  private seq = 0;

  private start(code: string, fps: number): MotionWorkerHandle {
    this.dispose();
    const worker = startMotionWorker(code, fps, {
      onReady: () => {
        if (this.worker !== worker) return;
        this.isReady = true;
        this.listener?.ready();
      },
      onError: (error) => {
        if (this.worker === worker) this.listener?.error(error);
      },
      onCaptured: (reqId, png) => {
        if (this.worker === worker) this.listener?.captured(reqId, png);
      },
    });
    this.worker = worker;
    this.loadedCode = code;
    this.loadedFps = fps;
    return worker;
  }

  /** Terminate the worker at once (a running loop included) and forget it. */
  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.loadedCode = null;
    this.loadedFps = null;
    this.isReady = false;
    this.listener = null;
  }

  async capture(
    motionId: string,
    motion: Motion,
    payload: MotionRenderPayload,
    timeoutMs: number,
  ): Promise<CaptureResult> {
    const fps = motion.fps ?? 30;
    const reqId = `cap-${++this.seq}`;
    const reuse =
      this.worker !== null &&
      this.isReady &&
      this.loadedCode === motion.code &&
      this.loadedFps === fps;
    const worker = reuse && this.worker ? this.worker : this.start(motion.code, fps);

    return new Promise<CaptureResult>((resolve) => {
      let settled = false;
      let decoding = false;
      const finish = (result: CaptureResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.listener = null;
        if (!result.ok && result.destroy) this.dispose();
        resolve(result);
      };
      const fail = (error: MotionError, message: string) =>
        finish({ ok: false, error, message, destroy: true });

      const sendCapture = () => worker.post({ type: "capture", reqId, state: payload });
      this.listener = {
        ready: sendCapture,
        error: (error) => {
          const loc = error.line !== undefined ? ` line ${error.line}` : "";
          fail(error, `Motion ${motionId} (${error.phase}${loc}): ${error.message}`);
        },
        captured: (id, png) => {
          // One decode per capture: a motion posting its PNG again (its code can) never starts
          // another decode on the host. Decoding counts against the same deadline as drawing.
          if (id !== reqId || decoding || settled) return;
          decoding = true;
          void verifyCapturedPng(png).then((verified) => {
            if (verified.ok) return finish({ ok: true, png });
            fail(
              { phase: "frame", message: verified.reason },
              `Motion ${motionId}: ${verified.reason}`,
            );
          });
        },
      };

      const timer = setTimeout(
        () =>
          fail(
            { phase: "frame", message: `Timed out after ${timeoutMs}ms.` },
            `Motion ${motionId} timed out after ${timeoutMs}ms.`,
          ),
        timeoutMs,
      );
      if (reuse) sendCapture();
    });
  }
}

// ── Shared serialized off-screen capture queue for cold resting MotionCanvas stills ──
const sharedSandbox = new CaptureSandbox();
let queueTail: Promise<void> = Promise.resolve();
let pendingCount = 0;

/**
 * Serialized off-screen still capture using a single shared motion worker (2s hard timeout).
 * Automatically checks and populates `pool` when provided, and terminates its worker once idle so
 * resting boards hold 0 WebGL contexts.
 */
export function captureMotionStill(
  options: CaptureMotionStillOptions,
): Promise<CaptureMotionStillResult> {
  const dpr = Math.max(1, Math.min(4, options.dpr ?? 2));
  const stillAt = options.stillAt ?? options.motion.stillAt ?? 0;
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const timeoutMs = Math.max(50, options.timeoutMs ?? DEFAULT_MOTION_CAPTURE_TIMEOUT_MS);
  const motionId = options.motionId ?? options.motion.name;
  const cacheKey = motionStillKey({
    codeHash: hashMotionCode(options.motion.code),
    width,
    height,
    dpr,
    mode: options.mode,
    light: options.light,
    tokens: options.tokens,
    params: options.params,
    stillAt,
  });

  const hit = options.pool?.getStill(cacheKey);
  if (hit) return Promise.resolve({ ok: true, png: hit });

  pendingCount += 1;
  const run = async (): Promise<CaptureMotionStillResult> => {
    try {
      // Re-check cache in case an earlier queued task populated the same key.
      const recheck = options.pool?.getStill(cacheKey);
      if (recheck) return { ok: true, png: recheck };

      const payload: MotionRenderPayload = {
        width,
        height,
        dpr,
        mode: options.mode,
        light: options.light,
        tokens: options.tokens,
        params: options.params,
        playing: false,
        still: true,
        t: stillAt,
        fps: options.motion.fps ?? 30,
      };

      const res = await sharedSandbox.capture(motionId, options.motion, payload, timeoutMs);
      if (res.ok) {
        options.pool?.setStill(cacheKey, res.png);
        return { ok: true, png: res.png };
      }
      return { ok: false, error: res.error };
    } finally {
      pendingCount -= 1;
      if (pendingCount === 0) sharedSandbox.dispose();
    }
  };

  const resultPromise = queueTail.then(run, run);
  queueTail = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  return resultPromise;
}

/**
 * Capture deterministic still frames (`t = node.stillAt ?? motion.stillAt ?? 0`) at `dpr = scale`
 * for every `[data-motion-id]` element inside `surfaces`, injecting each PNG into
 * `<img data-motion-still>` before `freeze()` clones into `<foreignObject>`.
 * Returns a `Map<layerId, string[]>` of structured errors for `look`'s `report.cases[i].problems`.
 */
export async function settleMotions(
  surfaces: readonly HTMLElement[],
  file: Pick<DesignFile, "motions" | "tokens">,
  options: SettleMotionsOptions = {},
): Promise<Map<string, string[]>> {
  const errors = new Map<string, string[]>();
  const targets: HTMLElement[] = [];
  for (const surface of surfaces) {
    if (surface.matches("[data-motion-id]")) targets.push(surface);
    for (const el of surface.querySelectorAll<HTMLElement>("[data-motion-id]")) targets.push(el);
  }
  if (targets.length === 0) return errors;

  const motions = options.motions ?? file.motions ?? {};
  const scale = Math.max(1, Math.min(4, options.scale ?? 2));
  const timeoutMs = Math.max(50, options.timeoutMs ?? DEFAULT_MOTION_CAPTURE_TIMEOUT_MS);
  const pool = options.pool;
  const sandbox = new CaptureSandbox();

  try {
    for (const el of targets) {
      const layerId = el.getAttribute("data-layer") ?? "";
      const motionId = el.getAttribute("data-motion-id") ?? "";
      const motion = motions[motionId];
      if (!motion) {
        addError(errors, layerId, `Motion "${motionId}" isn't in the file.`);
        continue;
      }

      const mode = el.getAttribute("data-motion-mode") ?? file.tokens.modes[0] ?? "light";
      const lightAttr = el.getAttribute("data-motion-light");
      const light = lightAttr !== null ? lightAttr === "true" : mode === "light";
      const stillAtRaw = el.getAttribute("data-motion-still-at");
      const parsedStillAt = stillAtRaw !== null ? Number(stillAtRaw) : Number.NaN;
      const stillAt = Number.isFinite(parsedStillAt) ? parsedStillAt : (motion.stillAt ?? 0);

      const rawParams = parseJsonObject(el.getAttribute("data-motion-params"));
      const params: Readonly<Record<string, MotionParamValue>> = resolveMotionParams(
        motion,
        rawParams,
      );

      const rawTokens = parseJsonObject(el.getAttribute("data-motion-tokens"));
      const tokens: Readonly<Record<string, string>> = rawTokens
        ? Object.fromEntries(
            Object.entries(rawTokens).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string",
            ),
          )
        : resolveMotionTokens(motion, makeResolver(file.tokens, mode));

      const { width, height } = measureBox(el);
      const cacheKey = motionStillKey({
        codeHash: hashMotionCode(motion.code),
        width,
        height,
        dpr: scale,
        mode,
        light,
        tokens,
        params,
        stillAt,
      });

      const cached = pool?.getStill(cacheKey);
      if (cached) {
        await injectStillImage(el, cached);
        continue;
      }

      const payload: MotionRenderPayload = {
        width,
        height,
        dpr: scale,
        mode,
        light,
        tokens,
        params,
        playing: false,
        still: true,
        t: stillAt,
        fps: motion.fps ?? 30,
      };

      const result = await sandbox.capture(motionId, motion, payload, timeoutMs);
      if (result.ok) {
        pool?.setStill(cacheKey, result.png);
        await injectStillImage(el, result.png);
      } else {
        addError(errors, layerId, result.message);
      }
    }
  } finally {
    sandbox.dispose();
  }

  return errors;
}
