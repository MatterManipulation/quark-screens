// Live motion canvas layer: renders a cached 2× PNG still (`<img data-motion-still>`) at rest
// (0 WebGL contexts at idle), automatically captures a cold 2× still via `captureMotionStill`
// when resting/evicted/reduced-motion with no cached still, mounts a null-origin
// `<iframe sandbox="allow-scripts">` when active & playing, enforces a 2s host-side `ready`
// deadline and `load`-count navigation guard, rejects unsolicited `captured` messages, keeps
// the same iframe mounted across `params`/`tokens`/`mode` changes, and renders a clean error badge.
import {
  type CSSProperties,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { hashMotionCode, motionLimits } from "../../src/model/motions.js";
import type { Motion, MotionParamValue } from "../../src/model/types.js";
import type { Press } from "./Art.js";
import { captureMotionStill, verifyCapturedPng } from "./motion-capture.js";
import { type MotionPool, motionPool, motionStillKey } from "./motion-pool.js";
import {
  buildMotionSandboxDoc,
  MOTION_SANDBOX_ATTR,
  type MotionError,
  type MotionRenderPayload,
  type ParentToMotionMessage,
  validateMotionMessage,
} from "./motion-sandbox-doc.js";

/** Hard host-side deadline for a live sandbox iframe to emit `ready` after mount. */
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
  /** Optional host-side `ready` timeout override in ms (defaults to `LIVE_MOTION_READY_TIMEOUT_MS`). */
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

const iframeBaseStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  border: 0,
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
  objectFit: "fill",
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

const allowTransparencyAttr = { allowtransparency: "true" } as Record<string, string>;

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
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const loadCountRef = useRef(0);
  const pendingCaptureReqIdRef = useRef<string | null>(null);
  const reducedMotion = useReducedMotion();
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

  // Acquire / release slot in MotionPool. Re-acquires whenever `wantsLive` becomes true.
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
  }, [wantsLive, pool, slotId]);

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

  // Build srcdoc ONLY when code or default fps changes so params/tokens/mode morph live!
  const srcdoc = useMemo(
    () => (mountedLive ? buildMotionSandboxDoc(motion.code, effectiveFps) : undefined),
    [mountedLive, motion.code, effectiveFps],
  );

  // Reset ready/load-count when srcdoc changes; only clear error when mounting a new non-empty srcdoc
  // so termination errors (navigation guard / ready timeout) remain visible after iframe teardown.
  useEffect(() => {
    loadCountRef.current = 0;
    pendingCaptureReqIdRef.current = null;
    setReady(false);
    if (srcdoc) setError(null);
  }, [srcdoc]);

  // Host-side 2s `ready` liveness deadline on live mount: tears down hung iframes cleanly.
  useEffect(() => {
    if (!mountedLive || !srcdoc || ready) return;
    const deadline = Math.max(50, readyTimeoutMs);
    const timer = setTimeout(() => {
      pool.release(slotId);
      setTerminated(true);
      const err: MotionError = {
        phase: "init",
        message: `Motion sandbox timed out waiting for ready (${deadline}ms).`,
      };
      setError(err);
      onErrorRef.current?.(err);
    }, deadline);
    return () => clearTimeout(timer);
  }, [mountedLive, srcdoc, ready, readyTimeoutMs, pool, slotId]);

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
      playing: mountedLive && inView,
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
      effectiveStillAt,
      effectiveFps,
    ],
  );

  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const lastSentRef = useRef<MotionRenderPayload | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const stillKeyRef = useRef(stillKey);
  stillKeyRef.current = stillKey;

  // Listen for strictly validated postMessage events (`origin === "null"` & `source === iframe.contentWindow`).
  useEffect(() => {
    if (!mountedLive) return;
    lastSentRef.current = null;
    let activeListener = true;
    const onMessage = (event: MessageEvent) => {
      const targetWindow = iframeRef.current?.contentWindow ?? null;
      const msg = validateMotionMessage(event, targetWindow);
      if (!msg) return;
      if (msg.type === "ready") {
        setReady(true);
        setError(null);
        const current = payloadRef.current;
        lastSentRef.current = current;
        const initMsg: ParentToMotionMessage = { type: "init", state: current };
        targetWindow?.postMessage(initMsg, "*");
      } else if (msg.type === "error") {
        const err: MotionError = {
          phase: msg.phase,
          message: msg.message,
          ...(msg.line !== undefined && { line: msg.line }),
        };
        setError(err);
        onErrorRef.current?.(err);
      } else if (msg.type === "captured") {
        // Reject unsolicited `captured` messages unless a matching outstanding reqId exists.
        if (pendingCaptureReqIdRef.current === null || msg.reqId !== pendingCaptureReqIdRef.current)
          return;
        pendingCaptureReqIdRef.current = null;
        const keyAtCapture = stillKeyRef.current;
        void verifyCapturedPng(msg.png).then((verified) => {
          if (!activeListener || !verified.ok) return;
          pool.setStill(keyAtCapture, msg.png);
          setStillSrc(msg.png);
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      activeListener = false;
      window.removeEventListener("message", onMessage);
    };
  }, [mountedLive, pool]);

  // Push live state updates into the already-mounted sandbox without remounting the iframe.
  useEffect(() => {
    if (!mountedLive || !ready) return;
    if (lastSentRef.current === payload) return;
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    lastSentRef.current = payload;
    const updateMsg: ParentToMotionMessage = { type: "update", state: payload };
    targetWindow.postMessage(updateMsg, "*");
  }, [mountedLive, ready, payload]);

  const handleIframeLoad = () => {
    loadCountRef.current += 1;
    if (loadCountRef.current > 1) {
      // Tear down immediately on any second `load` (prevents self-navigation staying connected).
      pool.release(slotId);
      setTerminated(true);
      const err: MotionError = {
        phase: "frame",
        message: "Motion sandbox attempted navigation and was terminated.",
      };
      setError(err);
      onErrorRef.current?.(err);
    }
  };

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
      {(!mountedLive || !ready) && (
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
      {mountedLive && srcdoc && (
        <iframe
          ref={iframeRef}
          title={motion.name}
          sandbox={MOTION_SANDBOX_ATTR}
          {...allowTransparencyAttr}
          srcDoc={srcdoc}
          onLoad={handleIframeLoad}
          style={iframeBaseStyle}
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
