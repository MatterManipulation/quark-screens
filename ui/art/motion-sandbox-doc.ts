// Null-origin WebGL2 / Canvas sandbox document builder and strict postMessage bridge validator.
// Security invariants (NON-NEGOTIABLE):
// 1. `<iframe sandbox="allow-scripts" allowtransparency="true" srcdoc={...} />` — NEVER allow-same-origin.
// 2. First tag in `<head>`: zero-network CSP whose `script-src` allows only the SHA-256 hashes of the
//    document's own two scripts — never `'unsafe-inline'` — so a child `<iframe srcdoc>` (which
//    inherits the policy) cannot run any inline script but those two.
// 3. One `<script type="module">` holds everything that runs with user code: its first statement
//    non-configurably shadows network, WebRTC and frame globals and guards `createElement`, then
//    the kit, the runtime, and the user module. Re-running it anywhere re-runs the shadowing first.
//    A tiny classic script before it only reports a module that fails to parse (it holds no user code).
// 4. No `eval`, `new Function`, or `blob:` URLs — runs natively via the inline module
//    after neutralizing `</script` and `<!--` sequences.
// 5. Parent verifies `event.origin === "null"` AND `event.source === iframe.contentWindow`,
//    validates strict message shapes, and validates PNG header magic + IHDR dimensions <= 8192×8192.
import type { MotionParamValue } from "../../src/model/types.js";
import { MOTION_KIT_SOURCE } from "./motion-kit.js";
import { sha256Base64 } from "./sha256.js";

/** Exact `sandbox` attribute for motion iframes — NEVER `allow-same-origin`. */
export const MOTION_SANDBOX_ATTR = "allow-scripts";

/** Exact zero-network CSP (first tag in `<head>`): only the given base64 SHA-256 script hashes run. */
export function motionSandboxCsp(scriptHashes: readonly string[]): string {
  const scripts = scriptHashes.map((hash) => `'sha256-${hash}'`).join(" ");
  return `default-src 'none'; script-src ${scripts}; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; child-src 'none'; worker-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none';`;
}

/**
 * The text a browser hashes for an inline script is the parsed text: the HTML parser turns CR LF
 * and lone CR into LF and NUL into U+FFFD. Normalize first so the CSP hash matches exactly.
 */
function parsedScriptText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replaceAll("\0", "\uFFFD");
}

export const MAX_MOTION_ERROR_CHARS = 1024;
export const MAX_MOTION_PNG_CHARS = 4_000_000;
/** 2× stills of wide desktop canvases (up to 4096 CSS px across) fit. */
export const MAX_MOTION_PNG_DIMENSION = 8192;
const PNG_DATA_URI_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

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

export type ParentToMotionMessage =
  | { readonly type: "init"; readonly state: MotionRenderPayload }
  | { readonly type: "update"; readonly state: MotionRenderPayload }
  | { readonly type: "capture"; readonly reqId: string; readonly state: MotionRenderPayload };

export type MotionToParentMessage =
  | { readonly type: "ready" }
  | ({ readonly type: "error" } & MotionError)
  | { readonly type: "captured"; readonly reqId: string; readonly png: string };

/** Neutralize HTML script-tag breakout sequences (`</script` and `<!--`) without changing valid JS strings/comments. */
export function escapeInlineScript(code: string): string {
  return code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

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

const isIdentStart = (ch: string) => /[A-Za-z_$]/.test(ch);
const isIdentPart = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

const REGEX_PREV_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "else",
  "do",
]);

const CONTROL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

/**
 * Rewrite a top-level `export default` or `export { mount as default }` in a motion ES module
 * so an inline `<script type="module">` can hand the default export directly to
 * `window.__screensRuntime(...)` without `eval`, `new Function`, or `blob:` URLs.
 * Preserves exact line numbers of the original user source.
 */
export function rewriteMotionModule(code: string): {
  readonly code: string;
  readonly hasDefault: boolean;
} {
  const len = code.length;
  let i = 0;
  let braceDepth = 0;
  const templateBraceStack: number[] = [];
  const parenKeywords: string[] = [];
  let prevTokenKind: "ident" | "number" | "close" | "other" = "other";
  let prevKeyword = "";

  const skipWsAndComments = (pos: number): number => {
    let p = pos;
    while (p < len) {
      const ch = code[p] ?? "";
      if (/\s/.test(ch)) {
        p++;
      } else if (ch === "/" && code[p + 1] === "/") {
        p += 2;
        while (p < len && code[p] !== "\n") p++;
      } else if (ch === "/" && code[p + 1] === "*") {
        p += 2;
        while (p + 1 < len && !(code[p] === "*" && code[p + 1] === "/")) p++;
        p = Math.min(len, p + 2);
      } else {
        break;
      }
    }
    return p;
  };

  const readIdent = (pos: number): { readonly word: string; readonly end: number } => {
    let end = pos;
    while (end < len && isIdentPart(code[end] ?? "")) end++;
    return { word: code.slice(pos, end), end };
  };

  while (i < len) {
    const ch = code[i] ?? "";

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Line comment
    if (ch === "/" && code[i + 1] === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i++;
      continue;
    }

    // Block comment
    if (ch === "/" && code[i + 1] === "*") {
      i += 2;
      while (i + 1 < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i = Math.min(len, i + 2);
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < len) {
        if (code[i] === "\\") {
          i += 2;
        } else if (code[i] === quote) {
          i++;
          break;
        } else {
          i++;
        }
      }
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    // Template literal start or continuation
    if (ch === "`") {
      i++;
      while (i < len) {
        if (code[i] === "\\") {
          i += 2;
        } else if (code[i] === "$" && code[i + 1] === "{") {
          templateBraceStack.push(braceDepth);
          braceDepth++;
          i += 2;
          prevTokenKind = "other";
          prevKeyword = "";
          break;
        } else if (code[i] === "`") {
          i++;
          prevTokenKind = "close";
          prevKeyword = "";
          break;
        } else {
          i++;
        }
      }
      continue;
    }

    // Regex literal heuristic (handles operators, keywords, and `if (...) /regex/`)
    if (
      ch === "/" &&
      (prevTokenKind === "other" ||
        (prevTokenKind === "ident" && REGEX_PREV_KEYWORDS.has(prevKeyword)))
    ) {
      i++;
      let inClass = false;
      while (i < len) {
        const c = code[i] ?? "";
        if (c === "\\") {
          i += 2;
        } else if (c === "[") {
          inClass = true;
          i++;
        } else if (c === "]") {
          inClass = false;
          i++;
        } else if (c === "/" && !inClass) {
          i++;
          while (i < len && /[a-z]/i.test(code[i] ?? "")) i++;
          break;
        } else if (c === "\n") {
          break;
        } else {
          i++;
        }
      }
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    if (ch === "(") {
      parenKeywords.push(prevTokenKind === "ident" ? prevKeyword : "");
      i++;
      prevTokenKind = "other";
      prevKeyword = "";
      continue;
    }

    if (ch === ")") {
      const opener = parenKeywords.pop() ?? "";
      i++;
      // After `if (...)`, `while (...)`, `for (...)`, `with (...)`, a `/` begins a regex literal.
      prevTokenKind = CONTROL_PAREN_KEYWORDS.has(opener) ? "other" : "close";
      prevKeyword = "";
      continue;
    }

    if (ch === "{") {
      braceDepth++;
      i++;
      prevTokenKind = "other";
      prevKeyword = "";
      continue;
    }

    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      if (
        templateBraceStack.length > 0 &&
        templateBraceStack[templateBraceStack.length - 1] === braceDepth
      ) {
        templateBraceStack.pop();
        i++;
        // Resume scanning the outer template literal
        while (i < len) {
          if (code[i] === "\\") {
            i += 2;
          } else if (code[i] === "$" && code[i + 1] === "{") {
            templateBraceStack.push(braceDepth);
            braceDepth++;
            i += 2;
            prevTokenKind = "other";
            prevKeyword = "";
            break;
          } else if (code[i] === "`") {
            i++;
            prevTokenKind = "close";
            prevKeyword = "";
            break;
          } else {
            i++;
          }
        }
        continue;
      }
      i++;
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      const { word, end } = readIdent(i);
      if (braceDepth === 0 && word === "export") {
        const nextPos = skipWsAndComments(end);
        // Case A: `export { mount as default }` or `export { a, mount as default, b as c }`
        if (code[nextPos] === "{") {
          const closePos = code.indexOf("}", nextPos + 1);
          if (closePos > nextPos) {
            const afterClose = skipWsAndComments(closePos + 1);
            const isReExport =
              afterClose < len &&
              isIdentStart(code[afterClose] ?? "") &&
              readIdent(afterClose).word === "from";
            if (!isReExport) {
              const inside = code.slice(nextPos + 1, closePos);
              const items = inside
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              let defaultLocal: string | undefined;
              const kept: string[] = [];
              for (const item of items) {
                const asMatch =
                  /^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(item);
                if (asMatch) {
                  const local = asMatch[1] ?? "";
                  const exported = asMatch[2] ?? local;
                  if (exported === "default") {
                    defaultLocal = local;
                    continue;
                  }
                }
                kept.push(item);
              }
              if (defaultLocal) {
                const stmtEnd = code[afterClose] === ";" ? afterClose + 1 : closePos + 1;
                // Preserve original newline count inside the replaced export statement so line numbers never shift.
                const nlCount = (code.slice(start, stmtEnd).match(/\n/g) ?? []).length;
                const nlPad = "\n".repeat(nlCount);
                const replacement =
                  kept.length > 0 ? `export { ${kept.join(", ")} };${nlPad}` : `;${nlPad}`;
                const rewritten =
                  code.slice(0, start) +
                  replacement +
                  code.slice(stmtEnd) +
                  `\n;window.__screensRuntime(${defaultLocal});`;
                return { code: rewritten, hasDefault: true };
              }
            }
          }
        }
        // Case B: `export default ...`
        if (nextPos < len && isIdentStart(code[nextPos] ?? "")) {
          const next = readIdent(nextPos);
          if (next.word === "default") {
            const afterDefault = skipWsAndComments(next.end);
            const maybeDecl =
              afterDefault < len && isIdentStart(code[afterDefault] ?? "")
                ? readIdent(afterDefault)
                : undefined;
            let namedDecl: string | undefined;
            if (maybeDecl?.word === "function" || maybeDecl?.word === "class") {
              const afterKw = skipWsAndComments(maybeDecl.end);
              const afterStar = code[afterKw] === "*" ? skipWsAndComments(afterKw + 1) : afterKw;
              if (afterStar < len && isIdentStart(code[afterStar] ?? "")) {
                const nameTok = readIdent(afterStar);
                if (nameTok.word !== "extends") namedDecl = nameTok.word;
              }
            } else if (maybeDecl?.word === "async") {
              const afterAsync = skipWsAndComments(maybeDecl.end);
              if (afterAsync < len && isIdentStart(code[afterAsync] ?? "")) {
                const fnTok = readIdent(afterAsync);
                if (fnTok.word === "function") {
                  const afterFn = skipWsAndComments(fnTok.end);
                  const afterStar =
                    code[afterFn] === "*" ? skipWsAndComments(afterFn + 1) : afterFn;
                  if (afterStar < len && isIdentStart(code[afterStar] ?? "")) {
                    namedDecl = readIdent(afterStar).word;
                  }
                }
              }
            }
            const prefixNewlines = (code.slice(start, afterDefault).match(/\n/g) ?? []).length;
            const nlPad = "\n".repeat(prefixNewlines);
            if (namedDecl) {
              const rewritten =
                code.slice(0, start) +
                nlPad +
                code.slice(afterDefault) +
                `\n;window.__screensRuntime(${namedDecl});`;
              return { code: rewritten, hasDefault: true };
            }
            const rewritten =
              code.slice(0, start) +
              "const __screensDefaultMount = " +
              nlPad +
              code.slice(afterDefault) +
              "\n;window.__screensRuntime(__screensDefaultMount);";
            return { code: rewritten, hasDefault: true };
          }
        }
      }
      i = end;
      prevTokenKind = "ident";
      prevKeyword = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      while (i < len && /[0-9a-fA-FxXoObB._]/.test(code[i] ?? "")) i++;
      prevTokenKind = "number";
      prevKeyword = "";
      continue;
    }

    prevTokenKind = ch === "]" ? "close" : "other";
    prevKeyword = "";
    i++;
  }

  return { code, hasDefault: false };
}

/** Shared by both scripts: post a message to the host, clipped to the bridge's error size. */
const POST_SOURCE = `const clip = (v) => String(v == null ? "Unknown error" : v).slice(0, ${MAX_MOTION_ERROR_CHARS});
  const post = (msg) => {
    try { window.parent.postMessage(msg, "*"); } catch {}
  };
  const userLine = (ev) => {
    const rawLine = typeof ev.lineno === "number" && ev.lineno > 0 ? ev.lineno : undefined;
    return rawLine !== undefined
      ? rawLine > USER_LINE_OFFSET
        ? rawLine - USER_LINE_OFFSET
        : rawLine
      : undefined;
  };`;

/**
 * The classic script before the module. A module that fails to parse never runs a line of
 * itself, so this reports its syntax error until the module's first statement says it booted.
 * It holds no user code, so running it again anywhere does nothing harmful.
 */
const REPORTER_TEMPLATE = `(() => {
  const USER_LINE_OFFSET = __USER_LINE_OFFSET__;
  let booted = false;
  ${POST_SOURCE}
  Object.defineProperty(window, "__screensBooted", {
    configurable: true,
    value: () => { booted = true; },
  });
  window.addEventListener("error", (ev) => {
    if (booted) return;
    const error = ev.error;
    const message = clip(error instanceof Error ? error.message || String(error) : ev.message || "Script error");
    const out = { type: "error", phase: "compile", message };
    const line = userLine(ev);
    if (typeof line === "number" && Number.isFinite(line) && line >= 0) out.line = Math.floor(line);
    post(out);
  });
})();`;

/**
 * Line 1 of the module: before anything else, non-configurably shadow every network, WebRTC and
 * frame global and refuse to create frames, so no frame — whose fresh window would carry pristine
 * globals — ever exists. Then tell the reporter the module parsed.
 */
const PRELUDE_SOURCE = `(() => {
  for (const k of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "mozRTCPeerConnection",
    "RTCDataChannel",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "HTMLIFrameElement",
    "HTMLFrameElement",
    "HTMLObjectElement",
    "HTMLEmbedElement",
  ]) {
    try {
      Object.defineProperty(globalThis, k, { value: undefined, configurable: false, writable: false });
    } catch {}
  }
  try {
    if (typeof navigator === "object" && navigator) {
      Object.defineProperty(navigator, "sendBeacon", {
        value: undefined,
        configurable: false,
        writable: false,
      });
    }
  } catch {}
  const FRAME_TAGS = ["iframe", "frame", "object", "embed"];
  const refuse = (name) => {
    const local = name.slice(name.lastIndexOf(":") + 1).toLowerCase();
    if (FRAME_TAGS.includes(local)) throw new TypeError("Motions cannot create <" + local + "> elements.");
  };
  try {
    const proto = Document.prototype;
    const createElement = proto.createElement;
    const createElementNS = proto.createElementNS;
    Object.defineProperty(proto, "createElement", {
      configurable: false,
      writable: false,
      value: function (tagName, options) {
        const name = String(tagName);
        refuse(name);
        return createElement.call(this, name, options);
      },
    });
    Object.defineProperty(proto, "createElementNS", {
      configurable: false,
      writable: false,
      value: function (namespace, qualifiedName, options) {
        const name = String(qualifiedName);
        refuse(name);
        return createElementNS.call(this, namespace, name, options);
      },
    });
  } catch {}
  try {
    const booted = window.__screensBooted;
    delete window.__screensBooted;
    if (typeof booted === "function") booted();
  } catch {}
})();`;

/**
 * Build the complete `srcdoc` HTML string for a null-origin WebGL2 / Canvas motion sandbox.
 * CSP is guaranteed to be the very first tag inside `<head>`.
 */
export function buildMotionSandboxDoc(code: string, defaultFps = 30): string {
  const clampedFps = Math.max(1, Math.min(60, Math.round(defaultFps)));
  const rewritten = rewriteMotionModule(code);
  const safeModuleCode = escapeInlineScript(
    rewritten.hasDefault
      ? rewritten.code
      : `${rewritten.code}\n;window.__screensRuntime(undefined);`,
  );

  const runtimeTemplate = `(() => {
  const USER_LINE_OFFSET = __USER_LINE_OFFSET__;
  let phase = "compile";
  let halted = false;
  ${POST_SOURCE}
  const fail = (p, err, line) => {
    halted = true;
    const message = clip(err instanceof Error ? err.message || String(err) : err);
    const out = { type: "error", phase: p, message };
    if (typeof line === "number" && Number.isFinite(line) && line >= 0) out.line = Math.floor(line);
    post(out);
  };
  window.addEventListener("error", (ev) => {
    fail(phase, ev.error || ev.message || "Script error", userLine(ev));
  });
  window.addEventListener("unhandledrejection", (ev) => {
    fail(phase, ev.reason || "Unhandled rejection");
  });
${MOTION_KIT_SOURCE}
  const kit = createMotionKit();
  let canvas = document.getElementById("c");
  // A capture draws on a fresh canvas: an equal-sized one would keep the last still's pixels
  // wherever the next frame leaves them untouched.
  const freshCanvas = () => {
    const next = document.createElement("canvas");
    next.id = "c";
    canvas.replaceWith(next);
    canvas = next;
  };
  let mountFn = null;
  let instance = null;
  let state = null;
  let rafId = 0;
  let lastDrawMs = 0;
  let simTime = 0;
  let slowFrames = 0;

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
  const disposeInstance = () => {
    stopLoop();
    if (instance && typeof instance.dispose === "function") {
      try { instance.dispose(); } catch {}
    }
    instance = null;
  };
  const sizeCanvas = (w, h, dpr) => {
    const cssW = Math.max(1, Number(w) || 1);
    const cssH = Math.max(1, Number(h) || 1);
    const ratio = Math.max(1, Math.min(4, Number(dpr) || 1));
    const pxW = Math.max(1, Math.round(cssW * ratio));
    const pxH = Math.max(1, Math.round(cssH * ratio));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    return { width: cssW, height: cssH, dpr: ratio };
  };
  const makeFrameState = (s, t, dt, still) => ({
    t,
    dt,
    still,
    width: s.width,
    height: s.height,
    dpr: s.dpr,
    mode: s.mode,
    light: Boolean(s.light),
    tokens: s.tokens || {},
    params: s.params || {},
  });
  const ensureMounted = (s, t, still) => {
    if (instance) return true;
    phase = "init";
    try {
      const sized = sizeCanvas(s.width, s.height, s.dpr);
      const next = { ...s, ...sized };
      const mounted = mountFn(canvas, makeFrameState(next, t, 0, still), kit);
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
  const drawFrame = (s, t, dt, still) => {
    if (halted || !instance) return false;
    phase = "frame";
    const sized = sizeCanvas(s.width, s.height, s.dpr);
    const fs = makeFrameState({ ...s, ...sized }, t, dt, still);
    const t0 = performance.now();
    try {
      instance.frame(fs);
    } catch (err) {
      stopLoop();
      fail("frame", err);
      return false;
    }
    const dur = performance.now() - t0;
    if (dur > 32) {
      slowFrames += 1;
      if (slowFrames >= 10) {
        stopLoop();
        fail("frame", "Motion halted: 10 consecutive frames exceeded 32ms.");
        return false;
      }
    } else {
      slowFrames = 0;
    }
    return true;
  };
  const startLoop = () => {
    if (halted || rafId || !state || !state.playing || state.still) return;
    lastDrawMs = performance.now();
    const tick = (now) => {
      rafId = 0;
      if (halted || !state || !state.playing || state.still) return;
      const fps = Math.max(1, Math.min(60, Number(state.fps) || ${clampedFps}));
      const minInterval = 1000 / fps;
      const elapsed = now - lastDrawMs;
      if (elapsed >= minInterval - 0.5) {
        const dt = Math.min(0.1, Math.max(0, elapsed / 1000));
        lastDrawMs = now;
        simTime += dt;
        if (!drawFrame(state, simTime, dt, false)) return;
      }
      if (!halted && state && state.playing && !state.still) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  window.addEventListener("message", (ev) => {
    if (ev.source !== window.parent) return;
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "init" && msg.state && mountFn) {
      halted = false;
      slowFrames = 0;
      disposeInstance();
      state = msg.state;
      simTime = Number(state.t) || 0;
      if (!ensureMounted(state, simTime, Boolean(state.still))) return;
      if (!drawFrame(state, simTime, 0, Boolean(state.still))) return;
      if (state.playing && !state.still) startLoop();
    } else if (msg.type === "update" && msg.state && mountFn) {
      state = msg.state;
      if (halted) return;
      if (!ensureMounted(state, simTime, Boolean(state.still))) return;
      if (state.still) {
        stopLoop();
        simTime = Number(state.t) || 0;
        drawFrame(state, simTime, 0, true);
      } else if (state.playing) {
        drawFrame(state, simTime, 0, false);
        startLoop();
      } else {
        stopLoop();
        drawFrame(state, simTime, 0, false);
      }
    } else if (msg.type === "capture" && msg.state && typeof msg.reqId === "string" && mountFn) {
      // Always dispose & remount afresh per capture so modules reading initial.params never leak state.
      halted = false;
      slowFrames = 0;
      disposeInstance();
      freshCanvas();
      state = msg.state;
      const t = Number(state.t) || 0;
      simTime = t;
      if (!ensureMounted(state, t, true)) return;
      if (!drawFrame(state, t, 0, true)) return;
      try {
        const png = canvas.toDataURL("image/png");
        post({ type: "captured", reqId: msg.reqId, png });
      } catch (err) {
        fail("frame", err);
      }
    }
  });

  window.__screensRuntime = (fn) => {
    try { delete window.__screensRuntime; } catch {}
    if (typeof fn !== "function") {
      fail("compile", "Motion must export a default mount(canvas, initial, kit) function.");
      return;
    }
    mountFn = fn;
    phase = "init";
    post({ type: "ready" });
  };
})();`;

  // The module is one script: prelude on its first line, then kit + runtime, then user code.
  const moduleHead = `\n${PRELUDE_SOURCE}\n${runtimeTemplate}\n`;
  const docHead = (csp: string, reporter: string) =>
    [
      "<!DOCTYPE html>",
      "<html>",
      "<head>",
      `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
      "<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;}canvas{display:block;width:100%;height:100%;}</style>",
      "</head>",
      "<body>",
      '<canvas id="c"></canvas>',
      `<script>${reporter}</script>`,
      '<script type="module">',
    ].join("");

  // Exact number of document lines before line 1 of the user's code (browsers number inline
  // script lines from the top of the document); filling the placeholder adds no newline.
  const userLineOffset = (`${docHead("", REPORTER_TEMPLATE)}${moduleHead}`.match(/\n/g) ?? [])
    .length;
  const fill = (text: string) => text.replaceAll("__USER_LINE_OFFSET__", String(userLineOffset));
  const reporter = parsedScriptText(fill(REPORTER_TEMPLATE));
  const moduleScript = parsedScriptText(`${fill(moduleHead)}${safeModuleCode}\n`);
  const csp = motionSandboxCsp([sha256Base64(reporter), sha256Base64(moduleScript)]);
  return `${docHead(csp, reporter)}${moduleScript}</script></body></html>`;
}

/**
 * Strictly validate an incoming `MessageEvent` from a motion sandbox iframe.
 * Verifies `event.origin === "null"` AND `event.source === expectedSource`, validates payload shape,
 * and validates PNG magic bytes + IHDR pixel bounds (`<= 8192×8192`).
 */
export function validateMotionMessage(
  event: Pick<MessageEvent, "source" | "origin" | "data">,
  expectedSource: MessageEventSource | null,
): MotionToParentMessage | null {
  if (event.origin !== "null") return null;
  if (expectedSource === null || event.source !== expectedSource) return null;
  const data = event.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const rec = data as Record<string, unknown>;
  if (rec.type === "ready") return { type: "ready" };
  if (rec.type === "error") {
    const phase = rec.phase;
    if (phase !== "compile" && phase !== "init" && phase !== "frame") return null;
    if (typeof rec.message !== "string" || rec.message.length > MAX_MOTION_ERROR_CHARS) return null;
    if (rec.line !== undefined) {
      if (
        typeof rec.line !== "number" ||
        !Number.isInteger(rec.line) ||
        rec.line < 0 ||
        rec.line > 1_000_000
      )
        return null;
      return { type: "error", phase, message: rec.message, line: rec.line };
    }
    return { type: "error", phase, message: rec.message };
  }
  if (rec.type === "captured") {
    if (typeof rec.reqId !== "string" || rec.reqId.length === 0 || rec.reqId.length > 128)
      return null;
    if (typeof rec.png !== "string" || !validatePngDataUri(rec.png).ok) return null;
    return { type: "captured", reqId: rec.reqId, png: rec.png };
  }
  return null;
}
