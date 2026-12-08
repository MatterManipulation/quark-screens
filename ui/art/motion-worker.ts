// The motion worker: one module Worker per live canvas or still capture, drawing on an
// OffscreenCanvas. Security invariants (NON-NEGOTIABLE):
// 1. A dedicated module Worker has no DOM, no `window`/`document`/`parent`/`top`, no cookies,
//    no localStorage and no Matter SDK; it inherits the window's CSP (no `eval`, no foreign script).
// 2. The worker's first statement, before the kit, the runtime or any user code, removes every
//    network, storage, IPC and nested-worker global from the global object and its prototypes,
//    then pins `undefined` in their place non-configurably (`MOTION_SEALED_GLOBALS`). It reads
//    every global through the real global object (`host`), never by bare name: a motion's
//    top-level `function navigator() {}` is hoisted above the prelude in the same module, and
//    would otherwise stand in for the real one.
// 3. The motion never imports (`motionImportLine`): no static `import`, `import(…)`, `import.*`
//    or `export … from`, so it can't load another script, even the window's own.
// 4. The host checks every message's shape and every captured PNG's bytes, and `terminate()`s the
//    worker on a timeout, so even `while (true) {}` never holds the window.
import { motionImportLine } from "../../src/model/motion-imports.js";
import type { MotionParamValue } from "../../src/model/types.js";
import { MOTION_KIT_SOURCE } from "./motion-kit.js";
import { rewriteMotionModule } from "./motion-module.js";

export const MAX_MOTION_ERROR_CHARS = 1024;
export const MAX_MOTION_PNG_CHARS = 4_000_000;
/** The most PNG bytes a capture may post: their base64 data URI fits `MAX_MOTION_PNG_CHARS`. */
export const MAX_MOTION_PNG_BYTES = Math.floor(
  ((MAX_MOTION_PNG_CHARS - "data:image/png;base64,".length) / 4) * 3,
);
/** 2× stills of wide desktop canvases (up to 4096 CSS px across) fit. */
export const MAX_MOTION_PNG_DIMENSION = 8192;
const PNG_DATA_URI_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** Globals the worker removes before any motion code runs. */
export const MOTION_SEALED_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "WebSocketStream",
  "WebTransport",
  "EventSource",
  "FontFace",
  "indexedDB",
  "caches",
  "BroadcastChannel",
  "Worker",
  "SharedWorker",
  "importScripts",
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "mozRTCPeerConnection",
  "RTCDataChannel",
  "StorageBucketManager",
  "StorageBucket",
  "Cache",
  "CacheStorage",
  "IDBFactory",
  "IDBDatabase",
  "webkitRequestFileSystem",
  "webkitRequestFileSystemSync",
  "webkitResolveLocalFileSystemURL",
  "webkitResolveLocalFileSystemSyncURL",
  "Notification",
  "fonts",
  "FileSystemSyncAccessHandle",
  "FileSystemFileHandle",
] as const;

/** `navigator` members the worker removes as well. */
export const MOTION_SEALED_NAVIGATOR = [
  "sendBeacon",
  "storage",
  "storageBuckets",
  "locks",
  "serviceWorker",
  "hid",
  "usb",
  "serial",
  "connection",
  "permissions",
] as const;

export type MotionErrorPhase = "compile" | "init" | "frame";

export type MotionError = {
  readonly phase: MotionErrorPhase;
  readonly message: string;
  readonly line?: number;
};

export type MotionRenderPayload = {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly mode: string;
  readonly light: boolean;
  readonly tokens: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, MotionParamValue>>;
  readonly playing: boolean;
  readonly still: boolean;
  readonly t: number;
  readonly fps?: number;
};

/** What the host posts to a motion worker. `init` hands over the live canvas's OffscreenCanvas. */
export type HostToMotionMessage =
  | {
      readonly type: "init";
      readonly state: MotionRenderPayload;
      readonly canvas?: OffscreenCanvas;
    }
  | { readonly type: "update"; readonly state: MotionRenderPayload }
  | { readonly type: "capture"; readonly reqId: string; readonly state: MotionRenderPayload };

/** What a motion worker posts back. A capture's PNG arrives as transferred bytes. */
export type MotionToHostMessage =
  | { readonly type: "ready" }
  /** A live `init` mounted and drew its first frame. */
  | { readonly type: "started" }
  | ({ readonly type: "error" } & MotionError)
  | { readonly type: "captured"; readonly reqId: string; readonly png: ArrayBuffer };

function decodeBase64Prefix(b64: string, maxBytes: number): Uint8Array | null {
  // Base64 encodes 3 bytes per 4 chars; take a 4-char aligned prefix enough for `maxBytes`.
  const neededChars = Math.min(b64.length, Math.ceil(maxBytes / 3) * 4);
  if (neededChars === 0 || b64.length % 4 !== 0) return null;
  const slice = b64.slice(0, neededChars);
  try {
    if (typeof atob === "function") {
      const bin = atob(slice);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(slice, "base64"));
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Validate a captured `data:image/png;base64,...` URI: enforces max length, strict base64,
 * 8-byte PNG signature, valid IHDR chunk, and pixel bounds `1..8192 × 1..8192`.
 */
export function validatePngDataUri(
  png: string,
):
  | { readonly ok: true; readonly width: number; readonly height: number }
  | { readonly ok: false; readonly reason: string } {
  if (typeof png !== "string" || png.length > MAX_MOTION_PNG_CHARS)
    return { ok: false, reason: "PNG exceeds size limit." };
  const match = PNG_DATA_URI_RE.exec(png);
  if (!match) return { ok: false, reason: "Not a valid base64 PNG data URI." };
  const b64 = match[1] ?? "";
  // PNG signature (8) + IHDR length (4) + "IHDR" (4) + width (4) + height (4) = 24 bytes minimum
  const bytes = decodeBase64Prefix(b64, 33);
  if (!bytes || bytes.length < 24) return { ok: false, reason: "Truncated PNG header." };
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return { ok: false, reason: "Invalid PNG magic bytes." };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrLen = view.getUint32(8, false);
  const ihdrType = String.fromCharCode(
    bytes[12] ?? 0,
    bytes[13] ?? 0,
    bytes[14] ?? 0,
    bytes[15] ?? 0,
  );
  if (ihdrLen !== 13 || ihdrType !== "IHDR")
    return { ok: false, reason: "Missing or malformed PNG IHDR chunk." };
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (
    width < 1 ||
    height < 1 ||
    width > MAX_MOTION_PNG_DIMENSION ||
    height > MAX_MOTION_PNG_DIMENSION
  ) {
    return {
      ok: false,
      reason: `PNG dimensions ${width}×${height} exceed ${MAX_MOTION_PNG_DIMENSION}×${MAX_MOTION_PNG_DIMENSION}.`,
    };
  }
  return { ok: true, width, height };
}
/**
 * The worker's first statement. It removes each sealed global from the global object and every
 * prototype above it (`fetch` lives on `WorkerGlobalScope.prototype`, so shadowing the global
 * alone would leave `WorkerGlobalScope.prototype.fetch.call(self, …)` open), then pins
 * `undefined` in its place. It also gives the motion a `document` that only makes canvases, for
 * code that probes for WebGL with `document.createElement("canvas")`.
 */
const PRELUDE_SOURCE = `const __screensRuntime = (() => { const host = globalThis; if (!host || host.globalThis !== host) throw "Motion sandbox tampered.";
  // Every global below is read off the real global object and bound here, so the kit and the
  // runtime see the real ones: a motion's top-level \`function navigator() {}\`, \`var URL\` or
  // \`function Object() {}\` is hoisted above this line in the same module.
  const undefined = void 0;
  const {
    Object,
    Reflect,
    String,
    Number,
    Boolean,
    Math,
    WeakMap,
    OffscreenCanvas,
    setTimeout,
    clearTimeout,
    isFinite,
    parseFloat,
    parseInt,
  } = host;
  // Not bound as \`Error\` here: line 1 would then fall into that binding's TDZ.
  const HostError = host.Error;
  const seal = (target, key) => {
    for (let at = target; at; at = Object.getPrototypeOf(at)) {
      try {
        if (Object.getOwnPropertyDescriptor(at, key)) delete at[key];
      } catch {}
    }
    try {
      Object.defineProperty(target, key, { value: undefined, configurable: false, writable: false });
    } catch {}
  };
  // Sealed means pinned \`undefined\` on the target itself, for good, and on no prototype above
  // it: \`WorkerGlobalScope.prototype.fetch.call(self, …)\` would bypass a shadow alone.
  const sealedOn = (target, key) => {
    const own = Object.getOwnPropertyDescriptor(target, key);
    if (!own || own.configurable || own.writable || own.get || own.set || own.value !== undefined)
      return false;
    for (let at = Object.getPrototypeOf(target); at; at = Object.getPrototypeOf(at)) {
      if (Object.getOwnPropertyDescriptor(at, key)) return false;
    }
    return true;
  };
  const nav = host.navigator && typeof host.navigator === "object" ? host.navigator : null;
  const HostURL = typeof host.URL === "function" ? host.URL : null;
  for (const key of __SEALED_GLOBALS__) seal(host, key);
  if (nav) for (const key of __SEALED_NAVIGATOR__) seal(nav, key);
  if (HostURL) seal(HostURL, "createObjectURL");
  // Stack formatting stays V8's own: a motion can't install a throwing prepareStackTrace that
  // turns reading its error's line into a second error.
  try {
    Object.defineProperty(HostError, "prepareStackTrace", { value: undefined, configurable: false, writable: false });
  } catch {}
  try {
    Object.defineProperty(HostError, "captureStackTrace", {
      value: HostError.captureStackTrace,
      configurable: false,
      writable: false,
    });
  } catch {}
  // Fail closed: if any seal didn't take, no motion code runs at all.
  const open = [];
  for (const key of __SEALED_GLOBALS__) if (!sealedOn(host, key)) open.push(key);
  if (nav) for (const key of __SEALED_NAVIGATOR__) if (!sealedOn(nav, key)) open.push("navigator." + key);
  if (HostURL && !sealedOn(HostURL, "createObjectURL")) open.push("URL.createObjectURL");
  if (open.length > 0) throw new HostError("Motion sandbox couldn't seal " + open.join(", ") + ".");
  // Motion code may write canvas.style.width as it would on a page: give every canvas a harmless one.
  const styled = (canvas) => {
    if (canvas && typeof canvas === "object" && !("style" in canvas)) {
      try {
        Object.defineProperty(canvas, "style", { value: {}, configurable: false, writable: false });
      } catch {}
    }
    return canvas;
  };
  const shimDocument = Object.freeze({
    createElement(tag) {
      return String(tag).toLowerCase() === "canvas" ? styled(new OffscreenCanvas(1, 1)) : null;
    },
  });
  try {
    Object.defineProperty(host, "document", {
      value: shimDocument,
      configurable: false,
      writable: false,
    });
  } catch {}`;

/** The runtime: kit, mount/frame loop, live updates and still captures. Ends the IIFE begun by
 * the prelude and returns the function the user's default export is handed to. */
const RUNTIME_SOURCE = `  const USER_LINE_OFFSET = __USER_LINE_OFFSET__;
  const DEFAULT_FPS = __DEFAULT_FPS__;
  // Held now, before motion code could replace any of them.
  const post = host.postMessage.bind(host);
  const listen = host.addEventListener.bind(host);
  const perf = host.performance;
  const now = perf.now.bind(perf);
  const nextFrame =
    typeof host.requestAnimationFrame === "function"
      ? host.requestAnimationFrame.bind(host)
      : (cb) => setTimeout(() => cb(now()), 16);
  const cancelFrame =
    typeof host.cancelAnimationFrame === "function"
      ? host.cancelAnimationFrame.bind(host)
      : clearTimeout;
  const scriptUrl = String(host.location && host.location.href);
  const clip = (v) => String(v == null ? "Unknown error" : v).slice(0, __MAX_ERROR_CHARS__);
  const toUserLine = (raw) =>
    typeof raw === "number" && raw > USER_LINE_OFFSET ? raw - USER_LINE_OFFSET : undefined;
  // The first stack frame in this script names the user's line for errors caught in mount/frame.
  const lineOf = (err) => {
    const stack = err && typeof err.stack === "string" ? err.stack : "";
    let at = stack.indexOf(scriptUrl + ":");
    while (scriptUrl && at >= 0) {
      const m = /^:(\\d+):\\d+/.exec(stack.slice(at + scriptUrl.length));
      const line = m ? toUserLine(Number(m[1])) : undefined;
      if (line !== undefined) return line;
      at = stack.indexOf(scriptUrl + ":", at + 1);
    }
    return undefined;
  };
  const messageOf = (err) =>
    clip(err instanceof HostError ? err.message || String(err) : err);
${MOTION_KIT_SOURCE}
  const kit = createMotionKit();
  let phase = "compile";
  let halted = false;
  let mountFn = null;
  let instance = null;
  let state = null;
  let liveCanvas = null;
  let frameId = 0;
  let lastDrawMs = 0;
  let simTime = 0;
  let slowFrames = 0;
  const sizes = new WeakMap();

  const stopLoop = () => {
    if (frameId) {
      cancelFrame(frameId);
      frameId = 0;
    }
  };
  // Reports the motion's error; true once posted. Reading what it threw runs its code (getters,
  // toString, a stack), so nothing read here can throw past this and swallow the report.
  const fail = (p, err, line) => {
    halted = true;
    try {
      stopLoop();
    } catch {}
    let message = "Motion threw a value that couldn't be read.";
    try {
      message = messageOf(err);
    } catch {}
    let at;
    try {
      at = typeof line === "function" ? line() : line;
      if (at === undefined) at = lineOf(err);
    } catch {}
    const out = { type: "error", phase: p, message };
    if (typeof at === "number" && isFinite(at) && at >= 0) out.line = Math.floor(at);
    try {
      post(out);
      return true;
    } catch {
      return false;
    }
  };
  // Only a reported error is kept from the host: one that couldn't be posted still reaches it.
  listen("error", (ev) => {
    const reported = fail(phase, ev.error || ev.message || "Script error", () =>
      toUserLine(ev.lineno) ?? lineOf(ev.error),
    );
    if (reported) ev.preventDefault();
  });
  listen("unhandledrejection", (ev) => {
    if (fail(phase, ev.reason || "Unhandled rejection")) ev.preventDefault();
  });

  const disposeInstance = () => {
    stopLoop();
    if (instance && typeof instance.dispose === "function") {
      try { instance.dispose(); } catch {}
    }
    instance = null;
  };
  const pixels = (s) => {
    const width = Math.max(1, Number(s.width) || 1);
    const height = Math.max(1, Number(s.height) || 1);
    const dpr = Math.max(1, Math.min(4, Number(s.dpr) || 1));
    return { width, height, dpr, pxW: Math.max(1, Math.round(width * dpr)), pxH: Math.max(1, Math.round(height * dpr)) };
  };
  // Resize only when the box or ratio changes: a motion that sizes its own canvas keeps it.
  const sizeCanvas = (canvas, s) => {
    const px = pixels(s);
    const key = px.pxW + "x" + px.pxH;
    if (sizes.get(canvas) !== key) {
      sizes.set(canvas, key);
      canvas.width = px.pxW;
      canvas.height = px.pxH;
    }
    return px;
  };
  const frameState = (s, px, t, dt, still) => ({
    t,
    dt,
    still,
    width: px.width,
    height: px.height,
    dpr: px.dpr,
    mode: s.mode,
    light: Boolean(s.light),
    tokens: s.tokens || {},
    params: s.params || {},
  });
  const ensureMounted = (canvas, s, t, still) => {
    if (instance) return true;
    phase = "init";
    try {
      const px = sizeCanvas(canvas, s);
      const mounted = mountFn(canvas, frameState(s, px, t, 0, still), kit);
      if (!mounted || typeof mounted.frame !== "function") {
        fail("init", "mount() must return an object with a frame(state) function.");
        return false;
      }
      instance = mounted;
      return true;
    } catch (err) {
      fail("init", err);
      return false;
    }
  };
  const drawFrame = (canvas, s, t, dt, still) => {
    if (halted || !instance) return false;
    phase = "frame";
    const px = sizeCanvas(canvas, s);
    const t0 = now();
    try {
      instance.frame(frameState(s, px, t, dt, still));
    } catch (err) {
      fail("frame", err);
      return false;
    }
    if (now() - t0 > 32) {
      slowFrames += 1;
      if (slowFrames >= 10) {
        fail("frame", "Motion halted: 10 consecutive frames exceeded 32ms.");
        return false;
      }
    } else {
      slowFrames = 0;
    }
    return true;
  };
  const startLoop = () => {
    if (halted || frameId || !state || !state.playing || state.still || !liveCanvas) return;
    lastDrawMs = now();
    const tick = (at) => {
      frameId = 0;
      if (halted || !state || !state.playing || state.still) return;
      const fps = Math.max(1, Math.min(60, Number(state.fps) || DEFAULT_FPS));
      const elapsed = at - lastDrawMs;
      if (elapsed >= 1000 / fps - 0.5) {
        const dt = Math.min(0.1, Math.max(0, elapsed / 1000));
        lastDrawMs = at;
        simTime += dt;
        if (!drawFrame(liveCanvas, state, simTime, dt, false)) return;
      }
      if (!halted && state && state.playing && !state.still) frameId = nextFrame(tick);
    };
    frameId = nextFrame(tick);
  };
  // A capture's canvas notes each WebGL context it hands out, so the capture can free them at
  // once: Chromium keeps only 16 live, and a run of stills would otherwise evict the oldest,
  // a live canvas's included.
  const trackContexts = (canvas, contexts) => {
    const getContext = canvas.getContext;
    if (typeof getContext !== "function") return;
    try {
      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        writable: true,
        value: (...args) => {
          const ctx = Reflect.apply(getContext, canvas, args);
          if (ctx && typeof ctx.getExtension === "function") contexts.push(ctx);
          return ctx;
        },
      });
    } catch {}
  };
  const releaseCanvas = (canvas, contexts) => {
    for (const gl of contexts) {
      try {
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      } catch {}
    }
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {}
  };
  const capture = async (reqId, s) => {
    // Every still mounts afresh on a brand-new canvas: nothing of the last one shows through.
    halted = false;
    slowFrames = 0;
    disposeInstance();
    const px = pixels(s);
    const canvas = styled(new OffscreenCanvas(px.pxW, px.pxH));
    const contexts = [];
    trackContexts(canvas, contexts);
    sizes.set(canvas, px.pxW + "x" + px.pxH);
    const t = Number(s.t) || 0;
    simTime = t;
    let png = null;
    try {
      if (!ensureMounted(canvas, s, t, true)) return;
      if (!drawFrame(canvas, s, t, 0, true)) return;
      const blob = await canvas.convertToBlob({ type: "image/png" });
      png = await blob.arrayBuffer();
    } catch (err) {
      fail("frame", err);
      return;
    } finally {
      disposeInstance();
      releaseCanvas(canvas, contexts);
    }
    post({ type: "captured", reqId, png }, [png]);
  };

  listen("message", (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== "object" || !mountFn || !msg.state) return;
    if (msg.type === "init") {
      const canvas = msg.canvas;
      if (!canvas || typeof canvas.getContext !== "function") {
        fail("init", "No canvas reached the motion.");
        return;
      }
      halted = false;
      slowFrames = 0;
      disposeInstance();
      liveCanvas = styled(canvas);
      state = msg.state;
      simTime = Number(state.t) || 0;
      if (!ensureMounted(liveCanvas, state, simTime, Boolean(state.still))) return;
      if (!drawFrame(liveCanvas, state, simTime, 0, Boolean(state.still))) return;
      // Mounted and drew its first frame: the host's live deadline ends here.
      post({ type: "started" });
      if (state.playing && !state.still) startLoop();
    } else if (msg.type === "update") {
      state = msg.state;
      if (halted || !liveCanvas) return;
      if (!ensureMounted(liveCanvas, state, simTime, Boolean(state.still))) return;
      if (state.still) {
        stopLoop();
        simTime = Number(state.t) || 0;
        drawFrame(liveCanvas, state, simTime, 0, true);
      } else if (state.playing) {
        drawFrame(liveCanvas, state, simTime, 0, false);
        startLoop();
      } else {
        stopLoop();
        drawFrame(liveCanvas, state, simTime, 0, false);
      }
    } else if (msg.type === "capture" && typeof msg.reqId === "string") {
      void capture(msg.reqId, msg.state);
    }
  });

  let handed = false;
  return (fn) => {
    if (handed) return;
    handed = true;
    if (typeof fn !== "function") {
      fail("compile", "Motion must export a default mount(canvas, initial, kit) function.");
      return;
    }
    mountFn = fn;
    phase = "init";
    post({ type: "ready" });
  };
})();`;

/** One line ending for the user's code, so the lines a browser counts are the lines they wrote. */
const normalizeLines = (code: string) => code.replace(/\r\n?/g, "\n");

export type MotionWorkerSource =
  | { readonly ok: true; readonly source: string; readonly userLineOffset: number }
  | { readonly ok: false; readonly error: MotionError };

/**
 * Build the module Worker's source for a motion: the sealing prelude, the kit and runtime, then
 * the user's code with its default export handed to the runtime. A motion that imports is refused
 * here too, as a compile error on its line.
 */
export function buildMotionWorkerSource(code: string, defaultFps = 30): MotionWorkerSource {
  const source = normalizeLines(code);
  const importLine = motionImportLine(source);
  if (importLine !== undefined) {
    return {
      ok: false,
      error: {
        phase: "compile",
        message:
          "A motion is one self-contained module: inline what it needs (no import, import() or export … from).",
        line: importLine,
      },
    };
  }
  const fps = Math.max(1, Math.min(60, Math.round(defaultFps) || 30));
  const rewritten = rewriteMotionModule(source);
  const userCode = rewritten.hasDefault
    ? rewritten.code
    : `${rewritten.code}\n;__screensRuntime(undefined);`;
  const head = `${PRELUDE_SOURCE}\n${RUNTIME_SOURCE}\n`
    .replaceAll("__SEALED_GLOBALS__", JSON.stringify(MOTION_SEALED_GLOBALS))
    .replaceAll("__SEALED_NAVIGATOR__", JSON.stringify(MOTION_SEALED_NAVIGATOR))
    .replace("__MAX_ERROR_CHARS__", String(MAX_MOTION_ERROR_CHARS))
    .replace("__DEFAULT_FPS__", String(fps));
  // Filling the offset adds no newline, so count it with the placeholder still in.
  const userLineOffset = (head.match(/\n/g) ?? []).length;
  return {
    ok: true,
    source: `${head.replace("__USER_LINE_OFFSET__", String(userLineOffset))}${userCode}\n`,
    userLineOffset,
  };
}

const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** What the parse check throws when the code parsed: its first statement, before any user code. */
export const MOTION_PARSED_SENTINEL = "screens-motion-parsed";

/**
 * A classic script that only parses the user's code, for the one case a module Worker can't
 * explain: a syntax error reaches its host as a bare `error` event, with no message and no line.
 * Its first statement throws, so nothing after it ever runs, even code that closes the wrapper
 * early. Exports become plain code on the same lines; the body sits in a strict async function
 * (a module's top level allows `await`) that starts on line 1.
 */
export function motionParseCheckSource(code: string): string {
  const body = normalizeLines(code)
    // A binding, not `void`: `void (canvas) => …` doesn't parse; `const __p = (canvas) => …` does.
    .replace(/\bexport\s+default\b/g, (m) => `const __p =${m.replace(/[^\n]/g, "")}`)
    .replace(/\bexport\s*\{[^}]*\}\s*;?/g, blank)
    .replace(/\bexport\b/g, blank);
  return `throw ${JSON.stringify(MOTION_PARSED_SENTINEL)}; void (async function () {"use strict";${body}\n});\n`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Strictly check a message a motion worker posted; anything else is dropped. */
export function validateMotionWorkerMessage(data: unknown): MotionToHostMessage | null {
  if (!isRecord(data)) return null;
  if (data.type === "ready") return { type: "ready" };
  if (data.type === "started") return { type: "started" };
  if (data.type === "error") {
    const phase = data.phase;
    if (phase !== "compile" && phase !== "init" && phase !== "frame") return null;
    if (typeof data.message !== "string" || data.message.length > MAX_MOTION_ERROR_CHARS)
      return null;
    if (data.line === undefined) return { type: "error", phase, message: data.message };
    if (
      typeof data.line !== "number" ||
      !Number.isInteger(data.line) ||
      data.line < 0 ||
      data.line > 1_000_000
    )
      return null;
    return { type: "error", phase, message: data.message, line: data.line };
  }
  if (data.type === "captured") {
    if (typeof data.reqId !== "string" || data.reqId.length === 0 || data.reqId.length > 128)
      return null;
    if (!(data.png instanceof ArrayBuffer)) return null;
    if (data.png.byteLength === 0 || data.png.byteLength > MAX_MOTION_PNG_BYTES) return null;
    return { type: "captured", reqId: data.reqId, png: data.png };
  }
  return null;
}

/** PNG bytes as a `data:image/png;base64,…` URI, or null when they aren't a PNG within bounds. */
export function pngBytesToDataUri(bytes: ArrayBuffer): string | null {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_MOTION_PNG_BYTES) return null;
  const view = new Uint8Array(bytes);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  const uri = `data:image/png;base64,${btoa(binary)}`;
  return validatePngDataUri(uri).ok ? uri : null;
}
