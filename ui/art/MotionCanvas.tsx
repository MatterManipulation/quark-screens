// Live motion canvas layer: renders a cached 2× PNG still (`<img data-motion-still>`) at rest
// (0 WebGL contexts at idle), automatically captures a cold 2× still via `captureMotionStill`
// when resting/evicted/reduced-motion with no cached still, and when active & playing hands a
// `<canvas>` to a module Worker as an OffscreenCanvas. The resting still stays up until the worker
// has mounted and drawn its first frame (`started`). It terminates the worker when it hasn't
// started within 2s (a hang in module code, `mount()` or frame 1 included), on its first error,
// eviction or unmount, keeps the same worker across `params`/`tokens`/`mode`/`size` changes so
// motions morph live, renders a clean error badge, and starts afresh once the code changes.
import {
  type CSSProperties,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { hashMotionCode, motionLimits } from "../../src/model/motions.js";
import type { Motion, MotionParamValue } from "../../src/model/types.js";
import type { Press } from "./Art.js";
import { captureMotionStill } from "./motion-capture.js";
import { type MotionPool, motionPool, motionStillKey } from "./motion-pool.js";
import type { MotionError, MotionRenderPayload } from "./motion-worker.js";
import { type MotionWorkerHandle, startMotionWorker } from "./motion-worker-host.js";

/** Hard host-side deadline for a live motion worker to mount and draw its first frame. */
export const LIVE_MOTION_READY_TIMEOUT_MS = 2000;

export type MotionCanvasProps = {
  /** The layer's `data-layer`; absent for a layer drawn beneath another screen. */
  readonly layerId?: string;
  /** The host element too, for a caller that measures it. */
  readonly hostRef?: Ref<HTMLDivElement>;
  readonly motionId: string;
  readonly motion: Motion;
  readonly width: number;
  readonly height: number;
  readonly mode: string;
  readonly light: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionParamValue>>;
  /** Optional deterministic timestamp override in seconds (falls back to `motion.stillAt ?? 0`). */
  readonly stillAt?: number;
  /** True for headless `look`/export stills (`settleMotions` populates `<img data-motion-still>`). */
  readonly still?: boolean;
  /** True when the surrounding surface wants live playback (hover/selected, Components Sheet, Try it, Compare). */
  readonly active?: boolean;
  /** Optional isolated pool (defaults to the shared `motionPool`). */
  readonly pool?: MotionPool;
  /** Optional host-side start deadline in ms (defaults to `LIVE_MOTION_READY_TIMEOUT_MS`). */
  readonly readyTimeoutMs?: number;
  /** The host's layout box. When given it sizes the host alone (fills, stretches and pins
   * included); `width` and `height` then only tell the sandbox how many pixels to draw. */
  readonly style?: CSSProperties;
  readonly className?: string;
  /** A press link while playing (role, focus, label, handlers), on the host. */
  readonly press?: Press;
  readonly onError?: (error: MotionError) => void;
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mql.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mql.addEventListener?.("change", onChange);
    return () => mql.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}

const watchPage = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
/**
 * Whether the page shows at all: a worker goes on drawing while Matter is minimised or behind
 * another app. Not `useWindowInSight`, which knows only Matter's own windows and is false once
 * one overlaps a corner of this: a motion still half seen would stop.
 */
const usePageShown = () =>
  useSyncExternalStore(
    watchPage,
    () => document.visibilityState !== "hidden",
    () => true,
  );

// `contain`: a worker's canvas.style is a stand-in, so a motion that sizes its own canvas (Matter
// Nucleus draws 2:1) can't ask for it; one that fills its box looks the same either way.
const liveCanvasStyle: CSSProperties = {
  position: "absolute",
  objectFit: "contain",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: 0,
  background: "transparent",
  pointerEvents: "none",
  display: "block",
};

const stillImgStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "contain",
  display: "block",
  pointerEvents: "none",
};

const errorBadgeStyle: CSSProperties = {
  position: "absolute",
  inset: 4,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 2,
  padding: "6px 8px",
  borderRadius: 6,
  background: "color-mix(in srgb, var(--matter-danger) 12%, transparent)",
  border: "1px solid color-mix(in srgb, var(--matter-danger) 40%, transparent)",
  color: "var(--matter-danger)",
  fontSize: 11,
  lineHeight: 1.3,
  textAlign: "center",
  overflow: "hidden",
  pointerEvents: "none",
};

export function MotionCanvas({
  layerId,
  hostRef: outerHostRef,
  motionId,
  motion,
  width,
  height,
  mode,
  light,
  tokens,
  params,
  stillAt,
  still = false,
  active = false,
  pool = motionPool,
  readyTimeoutMs = LIVE_MOTION_READY_TIMEOUT_MS,
  style,
  className,
  press,
  onError,
}: MotionCanvasProps) {
  const slotId = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const setHost = useCallback(
    (el: HTMLDivElement | null) => {
      hostRef.current = el;
      if (typeof outerHostRef === "function") outerHostRef(el);
      else if (outerHostRef) outerHostRef.current = el;
    },
    [outerHostRef],
  );
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<MotionWorkerHandle | null>(null);
  const reducedMotion = useReducedMotion();
  const pageShown = usePageShown();
  const effectiveStillAt = stillAt ?? motion.stillAt ?? 0;
  const effectiveFps = motion.fps ?? motionLimits.defaultFps;
  const codeHash = useMemo(() => hashMotionCode(motion.code), [motion.code]);
  const stillDpr = 2;

  const stillKey = useMemo(
    () =>
      motionStillKey({
        codeHash,
        width,
        height,
        dpr: stillDpr,
        mode,
        light,
        tokens,
        params,
        stillAt: effectiveStillAt,
      }),
    [codeHash, width, height, mode, light, tokens, params, effectiveStillAt],
  );

  const [evicted, setEvicted] = useState(false);
  const [terminated, setTerminated] = useState(false);
  const [inView, setInView] = useState(true);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState<MotionError | null>(null);
  const [stillSrc, setStillSrc] = useState<string | undefined>(() => pool.getStill(stillKey));

  const wantsLive = !still && active && !reducedMotion;
  const mountedLive = wantsLive && !evicted && !terminated;

  // Keep stillSrc synced with MotionPool whenever stillKey changes (retaining prior still while cold-capturing if needed).
  useEffect(() => {
    const hit = pool.getStill(stillKey);
    if (hit !== undefined) setStillSrc(hit);
    else setStillSrc(undefined);
  }, [pool, stillKey]);

  // Acquire / release slot in MotionPool. Re-acquires whenever `wantsLive` becomes true, and
  // when the code or its fps changes, so fixing a motion that failed plays it again at once.
  useEffect(() => {
    if (!wantsLive) {
      pool.release(slotId);
      setEvicted(false);
      setTerminated(false);
      return;
    }
    setEvicted(false);
    setTerminated(false);
    pool.acquire(
      slotId,
      () => setEvicted(true),
      () => setEvicted(false),
    );
    return () => {
      pool.release(slotId);
    };
  }, [wantsLive, pool, slotId, codeHash, effectiveFps]);

  // Cold resting still capture: when not in headless `still` mode and not actively live
  // (resting board, evicted from pool, or `prefers-reduced-motion`) and no still is cached yet,
  // capture a 2× still automatically via the shared serialized queue so it never renders blank.
  useEffect(() => {
    if (still || mountedLive || terminated || stillSrc !== undefined) return;
    let cancelled = false;
    void captureMotionStill({
      motionId,
      motion,
      width,
      height,
      dpr: stillDpr,
      mode,
      light,
      tokens,
      params,
      stillAt: effectiveStillAt,
      pool,
    }).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setStillSrc(res.png);
        setError(null);
      } else {
        setError(res.error);
        onErrorRef.current?.(res.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    still,
    mountedLive,
    terminated,
    stillSrc,
    motionId,
    motion,
    width,
    height,
    mode,
    light,
    tokens,
    params,
    effectiveStillAt,
    pool,
  ]);

  // Pause off-screen live sandboxes via MotionPool's IntersectionObserver.
  useEffect(() => {
    if (!mountedLive || !hostRef.current) return;
    return pool.observe(hostRef.current, setInView);
  }, [mountedLive, pool]);

  const dpr =
    typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
      ? Math.max(1, Math.min(3, window.devicePixelRatio))
      : 2;

  const payload = useMemo<MotionRenderPayload>(
    () => ({
      width: Math.max(1, width),
      height: Math.max(1, height),
      dpr,
      mode,
      light,
      tokens,
      params,
      playing: mountedLive && inView && pageShown,
      still: false,
      t: effectiveStillAt,
      fps: effectiveFps,
    }),
    [
      width,
      height,
      dpr,
      mode,
      light,
      tokens,
      params,
      mountedLive,
      inView,
      pageShown,
      effectiveStillAt,
      effectiveFps,
    ],
  );

  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const lastSentRef = useRef<MotionRenderPayload | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const readyTimeoutRef = useRef(readyTimeoutMs);
  readyTimeoutRef.current = readyTimeoutMs;

  // One worker per live run of this code: it starts when the canvas goes live, morphs through
  // every later state by `update`, and is terminated on unmount, eviction, its first error or
  // the start deadline, even mid `while (true)`.
  useEffect(() => {
    if (!mountedLive) return;
    setReady(false);
    setStarted(false);
    setError(null);
    lastSentRef.current = null;
    // This run's own element, read now: a `ready` arriving late never hands over a canvas
    // committed since for newer code.
    const canvasEl = liveCanvasRef.current;
    let isReady = false;
    let isStarted = false;
    let stopped = false;
    // Set once this run is over: nothing its worker still had queued acts on a later run.
    let over = false;
    let handle: MotionWorkerHandle | undefined;
    const stop = (err: MotionError) => {
      if (stopped || over) return;
      stopped = true;
      clearTimeout(timer);
      handle?.terminate();
      workerRef.current = null;
      pool.release(slotId);
      setTerminated(true);
      setError(err);
      onErrorRef.current?.(err);
    };
    // Until its first frame is drawn: module code, `mount()` and frame 1 all count.
    const deadline = Math.max(50, readyTimeoutRef.current);
    const timer = setTimeout(
      () =>
        stop({ phase: "init", message: `Motion timed out: it didn't start within ${deadline}ms.` }),
      deadline,
    );
    handle = startMotionWorker(motion.code, effectiveFps, {
      onReady: () => {
        if (isReady || over || !handle) return;
        isReady = true;
        let offscreen: OffscreenCanvas | undefined;
        try {
          // jsdom's canvas can't hand itself over; a real one always can, once.
          if (canvasEl && typeof canvasEl.transferControlToOffscreen === "function")
            offscreen = canvasEl.transferControlToOffscreen();
        } catch (err) {
          stop({ phase: "init", message: err instanceof Error ? err.message : String(err) });
          return;
        }
        const state = payloadRef.current;
        lastSentRef.current = state;
        handle.post(
          { type: "init", state, ...(offscreen && { canvas: offscreen }) },
          offscreen ? [offscreen] : [],
        );
        workerRef.current = handle;
        setReady(true);
      },
      onStarted: () => {
        if (!isReady || isStarted || over) return;
        isStarted = true;
        clearTimeout(timer);
        setStarted(true);
      },
      // A motion halts itself at its first error and never draws again: end it and free its slot.
      onError: stop,
    });
    return () => {
      over = true;
      clearTimeout(timer);
      handle?.terminate();
      workerRef.current = null;
    };
  }, [mountedLive, motion.code, effectiveFps, pool, slotId]);

  // Push live state into the running worker: the same particles morph to the new state.
  useEffect(() => {
    if (!mountedLive || !ready) return;
    if (lastSentRef.current === payload) return;
    const worker = workerRef.current;
    if (!worker) return;
    lastSentRef.current = payload;
    worker.post({ type: "update", state: payload });
  }, [mountedLive, ready, payload]);

  const paramsJson = useMemo(() => JSON.stringify(params), [params]);
  const tokensJson = useMemo(() => JSON.stringify(tokens), [tokens]);

  return (
    <div
      ref={setHost}
      data-layer={layerId}
      data-motion-id={motionId}
      data-motion-w={String(Math.round(width))}
      data-motion-h={String(Math.round(height))}
      data-motion-mode={mode}
      data-motion-light={light ? "true" : "false"}
      data-motion-still-at={String(effectiveStillAt)}
      data-motion-params={paramsJson}
      data-motion-tokens={tokensJson}
      className={className}
      {...press}
      style={{
        position: "relative",
        overflow: "hidden",
        ...(style ?? { width, height }),
      }}
    >
      {(!mountedLive || !started) && (
        <img
          data-motion-still=""
          src={stillSrc}
          alt=""
          style={{
            ...stillImgStyle,
            ...(stillSrc ? undefined : { visibility: "hidden" }),
          }}
        />
      )}
      {mountedLive && (
        // A canvas hands itself to a worker only once: new code gets a new element.
        <canvas
          key={`${codeHash}:${effectiveFps}`}
          ref={liveCanvasRef}
          data-motion-live=""
          style={liveCanvasStyle}
        />
      )}
      {error && (
        <div data-motion-error={error.phase} style={errorBadgeStyle}>
          <strong>Motion error ({error.phase})</strong>
          <span>{error.message.slice(0, 140)}</span>
        </div>
      )}
    </div>
  );
}
