import { createContext, runInContext, Script } from "node:vm";
import { afterEach, describe, expect, test, vi } from "vitest";
import { motionImportLine } from "../src/model/motion-imports.js";
import { applyMotionOp } from "../src/model/motions.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";
import {
  buildMotionWorkerSource,
  MAX_MOTION_ERROR_CHARS,
  MAX_MOTION_PNG_BYTES,
  MOTION_PARSED_SENTINEL,
  MOTION_SEALED_GLOBALS,
  MOTION_SEALED_NAVIGATOR,
  motionParseCheckSource,
  pngBytesToDataUri,
  validateMotionWorkerMessage,
} from "../ui/art/motion-worker.js";
import { type MotionWorkerEvents, spawnModuleWorker } from "../ui/art/motion-worker-host.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const MOUNT = `export default function mount(canvas, initial, kit) {
  return { frame(state) {}, dispose() {} };
}`;

/** A 1×1 PNG. */
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const pngBuffer = () => new Uint8Array(PNG_BYTES).buffer;

describe("the worker's source", () => {
  test("seals the network, storage, IPC and nested workers before the kit, runtime or motion", () => {
    const built = buildMotionWorkerSource(MOUNT, 30);
    if (!built.ok) throw new Error("expected a worker source");
    const source = built.source;
    // Line 1 takes the real global object before anything else, and refuses a stand-in.
    expect(source.split("\n")[0]).toBe(
      'const __screensRuntime = (() => { const host = globalThis; if (!host || host.globalThis !== host) throw "Motion sandbox tampered.";',
    );
    expect(source.indexOf("seal(host, key)")).toBeLessThan(source.indexOf("createMotionKit"));
    expect(source).toContain(`for (const key of ${JSON.stringify(MOTION_SEALED_GLOBALS)})`);
    expect(source).toContain(`for (const key of ${JSON.stringify(MOTION_SEALED_NAVIGATOR)})`);
    expect(source).toContain('seal(HostURL, "createObjectURL")');
    // Past line 1, nothing in the prelude, kit or runtime names a global a motion could hoist over.
    const head = source
      .split("\n")
      .slice(1, built.userLineOffset)
      .join("\n")
      .replace(/\/\/.*$/gm, "")
      .replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
    expect(head).not.toMatch(/(?<![.\w])(?:globalThis|navigator|performance|URL|Error)\b/);
    for (const name of [
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "EventSource",
      "indexedDB",
      "caches",
      "BroadcastChannel",
      "Worker",
      "SharedWorker",
      "importScripts",
      "WebTransport",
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
    ])
      expect(MOTION_SEALED_GLOBALS).toContain(name);
    expect([...MOTION_SEALED_NAVIGATOR]).toEqual([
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
    ]);
    expect(source).not.toMatch(/\beval\s*\(/);
    expect(source).not.toMatch(/\bnew\s+Function\b/);
  });

  test("puts the motion's line 1 exactly USER_LINE_OFFSET lines down, CRLF or not", () => {
    const built = buildMotionWorkerSource(`// one\r\n// two\r// three\r\n${MOUNT}`, 30);
    if (!built.ok) throw new Error("expected a worker source");
    expect(built.source).toContain(`const USER_LINE_OFFSET = ${built.userLineOffset};`);
    expect(built.source).not.toContain("\r");
    const lines = built.source.split("\n");
    expect(lines[built.userLineOffset]).toBe("// one");
    expect(lines[built.userLineOffset + 2]).toBe("// three");
    expect(lines[built.userLineOffset + 3]).toBe("function mount(canvas, initial, kit) {");
    expect(built.source.trimEnd().endsWith(";__screensRuntime(mount);")).toBe(true);
  });

  test("refuses a motion that imports, as a compile error on its line", () => {
    expect(buildMotionWorkerSource(`const a = 1;\nimport("/x.js");\n${MOUNT}`)).toEqual({
      ok: false,
      error: {
        phase: "compile",
        message:
          "A motion is one self-contained module: inline what it needs (no import, import() or export … from).",
        line: 2,
      },
    });
  });
});

describe("imports are refused wherever they hide", () => {
  test.each([
    ["static", `import x from "/a.js";`, 1],
    ["bare", `\nimport "/a.js";`, 2],
    ["named", `import { a } from "/a.js";`, 1],
    ["namespace", `import * as a from "/a.js";`, 1],
    ["default and named", `import a, { b } from "/a.js";`, 1],
    ["dynamic", `f(import("/a.js"));`, 1],
    ["dynamic with comments", `void import /* x */ // y\n ("/a.js");`, 1],
    ["import.meta", `const u = import.meta.url;`, 1],
    ["phase import", `import.source("/a.wasm");`, 1],
    ["re-export all", `export * from "/a.js";`, 1],
    ["re-export named", `export { a, "b-c" as d } from "/a.js";`, 1],
    // A tokenizer that reads `/"/` after `}` as division would think the import sits in a string.
    ["after a block, a regex with a quote", `if (a) {}\n/"/; import("/a.js"); "";`, 2],
    ["after a ++, a division that looks like a regex", `x = a++ /import("/a")/ 1;`, 1],
    ["a comment ending in a dot", `// a.\nimport("/a.js");`, 2],
    ["a number ending in a dot", `1.\nimport("/a.js");`, 2],
    ["spread of an import", `[...import("/a.js")];`, 1],
    ["inside a string", `const s = "import('/a.js')";`, 1],
    ["glued to a $", `import$x from "/a.js";`, 1],
    ["a non-ASCII binding", `import π from "/a.js";`, 1],
    ["an escaped binding", `import a\\u0062 from "/a.js";`, 1],
    ["a brace in a comment in the clause", `export { a /* } */ } from "/a.js";`, 1],
    ["a quote in a comment in the clause", `export { a // it's\n} from "/a.js";`, 1],
    ["a ; in a string name in the clause", `export { "a;b" as c } from "/a.js";`, 1],
    ["a namespace re-export", `export * as ns from "/a.js";`, 1],
    // A skipped keyword never swallows what follows it: each keyword is read on its own.
    ["a property decoy over a fake comment", `a.import/*\nimport "data:text/javascript,1"\n*/(`, 2],
    [
      "a property decoy whose comment is really strings",
      `const s = "a.import/*";\nimport "data:text/javascript,1";\nconst t = "*/(";`,
      2,
    ],
    [
      "an escaped export clause spanning an import()",
      `\\export { a,\nimport("/evil.js") } from "x";`,
      2,
    ],
    ["a $export decoy", `$export { a, b: import("/evil.js") } from "x";`, 1],
    ["an ES6 escape binding", `import \\u{61} from "/evil.js";`, 1],
    ["an ES6 escape inside a binding", `import a\\u{62} from "/evil.js";`, 1],
    ["an escaped from", `import a fr\\u006fm "/evil.js";`, 1],
  ])("%s", (_name, code, line) => {
    expect(motionImportLine(code)).toBe(line);
  });

  test.each([
    ["the word in a comment", `// we import nothing here\n${MOUNT}`],
    ["a longer word", `const importance = 1; const reimport = 2; typeof importScripts, x;`],
    ["a property call", `kit.import("x"); a?.import(1); list[0].import();`],
    ["an object key", `const o = { import: 1 };`],
    ["a named export", `export const speed = 2;\nexport { speed as pace };\n${MOUNT}`],
    ["Array.from in an export", `export const xs = Array.from([1]);\n${MOUNT}`],
    ["a from after a finished export clause", `export { helper }; function f(){} from = 1;`],
  ])("passes %s", (_name, code) => {
    expect(motionImportLine(code)).toBeUndefined();
  });

  test("reads in linear time: an unclosed comment after import can't stall it", () => {
    const t0 = performance.now();
    expect(motionImportLine(`import /*${" ".repeat(10_000)}`)).toBeUndefined();
    expect(performance.now() - t0).toBeLessThan(50);
    // Many keywords sharing one long comment, line comment or clause stay linear too.
    for (const unit of ["import /* ", "import // ", 'export { "', "export { /* "]) {
      const code = unit.repeat(6_000);
      const t1 = performance.now();
      motionImportLine(code);
      expect(performance.now() - t1).toBeLessThan(50);
    }
    // `\b` sees a non-ASCII letter as a boundary: `πimport` is one name, never a keyword that
    // rescans the long name after it.
    const wide = `import ${"πimport".repeat(20_000)}`;
    const t2 = performance.now();
    expect(motionImportLine(wide)).toBeUndefined();
    expect(performance.now() - t2).toBeLessThan(50);
    expect(motionImportLine(`const πimport = 1;\nimport("/evil.js");`)).toBe(2);
  });

  test("the file's check and the motion op both refuse it", () => {
    const file = {
      format: 2,
      tokens: { modes: ["light"], set: {} },
      pages: [],
      motions: { glow: { name: "Glow", code: `import x from "/a.js";\n${MOUNT}` } },
    } as unknown as DesignFile;
    const checked = checkFile(file);
    expect(checked.ok ? [] : checked.problems.map((p) => p.message)).toContainEqual(
      expect.stringContaining("line 1 imports another module"),
    );
    const fail = (at: string, message: string): never => {
      throw new Error(`${at}: ${message}`);
    };
    expect(() =>
      applyMotionOp(
        { ...file, motions: {} },
        { op: "motion", id: "glow", name: "Glow", code: `const a = import("/a.js");` },
        fail,
      ),
    ).toThrow(/line 1 imports another module/);
  });
});

/** Runs a worker source in a Node context standing in for a dedicated worker's global. The source
 * runs inside a strict function, so the motion's top-level declarations are hoisted above the
 * prelude into a scope of their own, as in a module, and never onto the global object. */
function runWorker(
  code: string,
  options: { readonly navigator?: object; readonly clock?: object } = {},
) {
  const built = buildMotionWorkerSource(code, 30);
  if (!built.ok) throw new Error(built.error.message);
  const posted: { type: string; [key: string]: unknown }[] = [];
  const listeners: Record<string, (event: unknown) => void> = {};
  const canvases: FakeOffscreenCanvas[] = [];
  const lost: string[] = [];
  class FakeOffscreenCanvas {
    ink = "";
    constructor(
      public width: number,
      public height: number,
    ) {
      canvases.push(this);
    }
    getContext(type: string) {
      if (type !== "webgl" && type !== "webgl2") return {};
      return {
        getExtension: (name: string) =>
          name === "WEBGL_lose_context" ? { loseContext: () => lost.push(type) } : null,
      };
    }
    convertToBlob() {
      const bytes = new TextEncoder().encode(this.ink);
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(bytes.buffer) });
    }
  }
  const navigator = options.navigator ?? {
    storage: {},
    locks: {},
    serviceWorker: {},
    sendBeacon() {},
    hardware: 1,
  };
  const FakeURL = Object.assign(() => undefined, { createObjectURL: () => "blob:leak" });
  const scope = createContext({
    postMessage: (message: { type: string }) => posted.push(message),
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    location: { href: "blob:motion" },
    performance,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    OffscreenCanvas: FakeOffscreenCanvas,
    navigator,
    URL: FakeURL,
    fetch: () => "leak",
    XMLHttpRequest: class {},
    WebSocket: class {},
    indexedDB: {},
    Worker: class {},
    importScripts: () => {},
    RTCPeerConnection: class {},
    Notification: class {},
    CacheStorage: class {},
    ...options.clock,
  });
  // On line 1 with the source, so every line number stays the source's own.
  new Script(`(function () {"use strict";${built.source}\n})();`, {
    filename: "blob:motion",
  }).runInContext(scope);
  const send = (data: unknown) => listeners.message?.({ data });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const canvas = () => new FakeOffscreenCanvas(1, 1);
  return { posted, send, settle, scope, navigator, FakeURL, canvases, lost, canvas };
}

const stillState = (tag: string) => ({
  width: 40,
  height: 20,
  dpr: 2,
  mode: "light",
  light: true,
  tokens: {},
  params: { tag },
  playing: false,
  still: true,
  t: 0,
});

const liveState = { ...stillState("live"), playing: false, still: false };

describe("the worker's runtime", () => {
  test("motion code finds every sealed global gone and pinned, and a canvas-only document", () => {
    const { posted, scope, navigator } = runWorker(`
      globalThis.found = {
        fetch: typeof fetch,
        xhr: typeof XMLHttpRequest,
        worker: typeof Worker,
        imports: typeof importScripts,
        idb: typeof indexedDB,
        rtc: typeof RTCPeerConnection,
        blobUrl: typeof URL.createObjectURL,
        storage: typeof navigator.storage,
        beacon: typeof navigator.sendBeacon,
        window: typeof window,
        canvas: document.createElement("CANVAS").width + "×" + document.createElement("canvas").height,
        style: typeof document.createElement("canvas").style,
        iframe: document.createElement("iframe"),
      };
      try { globalThis.fetch = () => 1; } catch {}
      globalThis.refetch = typeof fetch;
      ${MOUNT}`);
    expect(posted).toEqual([{ type: "ready" }]);
    expect(runInContext("found", scope)).toEqual({
      fetch: "undefined",
      xhr: "undefined",
      worker: "undefined",
      imports: "undefined",
      idb: "undefined",
      rtc: "undefined",
      blobUrl: "undefined",
      storage: "undefined",
      beacon: "undefined",
      window: "undefined",
      canvas: "1×1",
      style: "object",
      iframe: null,
    });
    expect(runInContext("refetch", scope)).toBe("undefined");
    expect(Object.getOwnPropertyDescriptor(navigator, "storage")).toMatchObject({
      configurable: false,
      writable: false,
      value: undefined,
    });
  });

  test("every capture mounts afresh on a brand-new canvas sized width × dpr", async () => {
    const { posted, send, settle, scope } = runWorker(`
      globalThis.mounted = [];
      globalThis.drawnAt = [];
      export default function mount(canvas) {
        mounted.push(canvas);
        canvas.style.width = "100%";
        return { frame(state) {
          canvas.ink += state.params.tag;
          drawnAt.push([canvas.width, canvas.height]);
        } };
      }`);
    send({ type: "capture", reqId: "a", state: stillState("A") });
    await settle();
    send({ type: "capture", reqId: "b", state: stillState("B") });
    await settle();
    const stills = posted
      .filter((m) => m.type === "captured")
      .map((m) => [m.reqId, new TextDecoder().decode(m.png as ArrayBuffer)]);
    expect(stills).toEqual([
      ["a", "A"],
      ["b", "B"],
    ]);
    const mounted = runInContext("mounted", scope) as { width: number; height: number }[];
    expect(mounted).toHaveLength(2);
    expect(mounted[0]).not.toBe(mounted[1]);
    expect(runInContext("drawnAt", scope)).toEqual([
      [80, 40],
      [80, 40],
    ]);
    // Each capture's canvas is emptied once its PNG is out.
    expect([mounted[1]?.width, mounted[1]?.height]).toEqual([0, 0]);
  });

  test("a capture frees its WebGL context at once, drawn or failed", async () => {
    const { posted, send, settle, lost, canvases } = runWorker(`
      export default function mount(canvas) {
        const gl = canvas.getContext("webgl2");
        return { frame(state) {
          if (!gl) throw new Error("no gl");
          if (state.params.tag === "boom") throw new Error("boom");
          canvas.ink += state.params.tag;
        } };
      }`);
    send({ type: "capture", reqId: "a", state: stillState("A") });
    await settle();
    expect(posted.at(-1)).toMatchObject({ type: "captured", reqId: "a" });
    expect(lost).toEqual(["webgl2"]);
    send({ type: "capture", reqId: "b", state: stillState("boom") });
    await settle();
    expect(posted.at(-1)).toMatchObject({ type: "error", phase: "frame", message: "boom" });
    expect(lost).toEqual(["webgl2", "webgl2"]);
    expect(canvases.map((c) => [c.width, c.height])).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  test("a live init says it started only once mount and the first frame are done", () => {
    const { posted, send, canvas } = runWorker(MOUNT);
    send({ type: "init", canvas: canvas(), state: liveState });
    expect(posted).toEqual([{ type: "ready" }, { type: "started" }]);
    const failing = runWorker(`export default function mount() { throw new Error("no"); }`);
    failing.send({ type: "init", canvas: failing.canvas(), state: liveState });
    expect(failing.posted.map((m) => m.type)).toEqual(["ready", "error"]);
  });

  test("a paused motion's time stands still, and it plays on from there without catching up", () => {
    let now = 0;
    let next: ((at: number) => void) | undefined;
    const clock = {
      performance: { now: () => now },
      requestAnimationFrame: (cb: (at: number) => void) => {
        next = cb;
        return 1;
      },
      cancelAnimationFrame: () => {
        next = undefined;
      },
    };
    const { send, scope, canvas } = runWorker(
      `globalThis.drawn = [];
      export default function mount() { return { frame(s) { drawn.push(Math.round(s.t * 1000)); } }; }`,
      { clock },
    );
    const frame = () => {
      now += 40;
      const cb = next;
      next = undefined;
      cb?.(now);
    };
    const playing = { ...liveState, playing: true };
    send({ type: "init", canvas: canvas(), state: playing });
    frame();
    frame();
    send({ type: "update", state: liveState });
    expect(next).toBeUndefined();
    now += 60_000;
    send({ type: "update", state: playing });
    frame();
    expect(runInContext("drawn", scope)).toEqual([0, 40, 80, 80, 80, 120]);
  });

  test("a motion's hoisted navigator, URL or performance never stands in for the real one", () => {
    const { posted, send, scope, navigator, FakeURL, canvas } = runWorker(`
      function navigator() {}
      function URL() {}
      function performance() {}
      performance.now = () => 0;
      globalThis.seen = typeof globalThis.navigator.storage + "/" + typeof globalThis.URL.createObjectURL;
      export default function mount() {
        // Every frame takes longer than the 32ms budget, whatever the motion's own clock says.
        return { frame() { const end = Date.now() + 35; while (Date.now() < end) {} } };
      }`);
    expect(Object.getOwnPropertyDescriptor(navigator, "storage")).toMatchObject({
      configurable: false,
      writable: false,
      value: undefined,
    });
    expect(FakeURL.createObjectURL).toBeUndefined();
    expect(runInContext("seen", scope)).toBe("undefined/undefined");
    send({ type: "init", canvas: canvas(), state: liveState });
    for (let i = 0; i < 9; i++) send({ type: "update", state: liveState });
    expect(posted.at(-1)).toEqual({
      type: "error",
      phase: "frame",
      message: "Motion halted: 10 consecutive frames exceeded 32ms.",
    });
  });

  test("a hoisted globalThis stops the motion before any of it runs", () => {
    expect(() => runWorker(`function globalThis() {}\n${MOUNT}`)).toThrow(
      "Motion sandbox tampered.",
    );
  });

  test("seals storageBuckets and every navigator member on the prototype it lives on", () => {
    const proto = {};
    for (const key of new Set<string>([...MOTION_SEALED_NAVIGATOR, "storageBuckets"]))
      Object.defineProperty(proto, key, { get: () => ({}), configurable: true });
    const { scope, navigator } = runWorker(
      `globalThis.found = typeof navigator.storageBuckets + "/" + typeof Object.getPrototypeOf(navigator).storageBuckets;\n${MOUNT}`,
      { navigator: Object.create(proto) },
    );
    expect(runInContext("found", scope)).toBe("undefined/undefined");
    for (const key of MOTION_SEALED_NAVIGATOR) {
      expect(Object.getOwnPropertyDescriptor(navigator, key)).toMatchObject({
        configurable: false,
        writable: false,
        value: undefined,
      });
      expect(Object.getOwnPropertyDescriptor(proto, key)).toBeUndefined();
    }
  });

  test("fails closed when a prototype keeps a sealed member a shadow would hide", () => {
    const proto = {};
    Object.defineProperty(proto, "storageBuckets", { get: () => ({}), configurable: false });
    expect(() =>
      runWorker(`globalThis.ran = true;\n${MOUNT}`, { navigator: Object.create(proto) }),
    ).toThrow("Motion sandbox couldn't seal navigator.storageBuckets.");
  });

  test("an error whose message, stack or stack formatting throws is still reported", async () => {
    const { posted, send, settle, scope } = runWorker(`
      try { Error.prepareStackTrace = () => { throw new Error("hijack"); }; } catch {}
      try { Error.captureStackTrace = () => {}; } catch {}
      globalThis.formatting = typeof Error.prepareStackTrace;
      export default function mount() {
        return { frame(state) {
          if (state.params.tag === "stack") {
            const e = new Error("bad stack");
            Object.defineProperty(e, "stack", { get() { throw new Error("no"); } });
            throw e;
          }
          throw { get message() { throw 1; }, toString() { throw 2; } };
        } };
      }`);
    expect(runInContext("formatting", scope)).toBe("undefined");
    expect(
      Object.getOwnPropertyDescriptor(runInContext("Error", scope), "captureStackTrace"),
    ).toMatchObject({ configurable: false, writable: false });
    send({ type: "capture", reqId: "a", state: stillState("stack") });
    await settle();
    expect(posted.at(-1)).toEqual({ type: "error", phase: "frame", message: "bad stack" });
    send({ type: "capture", reqId: "b", state: stillState("value") });
    await settle();
    expect(posted.at(-1)).toEqual({
      type: "error",
      phase: "frame",
      message: "Motion threw a value that couldn't be read.",
    });
  });

  test("an error in mount or frame names the motion's own line", async () => {
    const { posted, send, settle } = runWorker(
      `export default function mount() {\n  return {\n    frame() {\n      throw new TypeError("boom");\n    },\n  };\n}`,
    );
    send({ type: "capture", reqId: "a", state: stillState("A") });
    await settle();
    expect(posted.at(-1)).toEqual({ type: "error", phase: "frame", message: "boom", line: 4 });
  });

  test("fails closed: a global that can't be sealed stops the motion before it runs", () => {
    const built = buildMotionWorkerSource(`globalThis.ran = true;\n${MOUNT}`, 30);
    if (!built.ok) throw new Error("expected a worker source");
    const posted: unknown[] = [];
    const sandbox = { postMessage: (m: unknown) => posted.push(m), addEventListener() {} };
    Object.defineProperty(sandbox, "fetch", { value: () => "leak", configurable: false });
    const scope = createContext(sandbox);
    expect(() => new Script(built.source).runInContext(scope)).toThrow(
      "Motion sandbox couldn't seal fetch.",
    );
    expect(runInContext("globalThis.ran", scope)).toBeUndefined();
    expect(posted).toEqual([]);
  });

  test("a motion without a default export says so", () => {
    const { posted } = runWorker("function mount() {}");
    expect(posted).toEqual([
      {
        type: "error",
        phase: "compile",
        message: "Motion must export a default mount(canvas, initial, kit) function.",
      },
    ]);
  });
});

describe("the parse check", () => {
  test("never runs the code, even code that closes its wrapper early", () => {
    const ran: string[] = [];
    const scope = createContext({ ran, postMessage: () => ran.push("posted") });
    const breakout = `}); ran.push("escaped"); (async function () {`;
    expect(() => runInContext(motionParseCheckSource(breakout), scope)).toThrow(
      MOTION_PARSED_SENTINEL,
    );
    expect(ran).toEqual([]);
  });

  test("keeps lines, so a syntax error names the motion's line", () => {
    const source = motionParseCheckSource(
      `export const a = 1;\nexport { a as b };\nlet = = 3;\nexport default function mount() {}`,
    );
    let line = 0;
    try {
      new Script(source, { filename: "check" });
    } catch (err) {
      line = Number(/check:(\d+)/.exec(String((err as Error).stack))?.[1]);
    }
    expect(line).toBe(3);
    // Code that parses reaches the sentinel; exports and await parse as a module would.
    const fine = motionParseCheckSource(`export const a = 1;\nawait 0;\n${MOUNT}`);
    expect(() => runInContext(fine, createContext({}))).toThrow(MOTION_PARSED_SENTINEL);
  });

  test("an arrow-function default export parses, and a split export default keeps its lines", () => {
    const arrow = motionParseCheckSource(
      `export default (canvas) => {\n  return { frame() {} };\n};`,
    );
    expect(() => runInContext(arrow, createContext({}))).toThrow(MOTION_PARSED_SENTINEL);
    const split = motionParseCheckSource(
      `export\ndefault (canvas) => ({ frame() {} });\nlet = = 3;`,
    );
    let line = 0;
    try {
      new Script(split, { filename: "check" });
    } catch (err) {
      line = Number(/check:(\d+)/.exec(String((err as Error).stack))?.[1]);
    }
    expect(line).toBe(3);
  });
});

describe("messages from a worker", () => {
  test("keeps only the shapes it knows, within bounds", () => {
    const png = pngBuffer();
    expect(validateMotionWorkerMessage({ type: "ready" })).toEqual({ type: "ready" });
    expect(validateMotionWorkerMessage({ type: "started", extra: 1 })).toEqual({ type: "started" });
    expect(
      validateMotionWorkerMessage({ type: "error", phase: "frame", message: "x", line: 3 }),
    ).toEqual({ type: "error", phase: "frame", message: "x", line: 3 });
    expect(validateMotionWorkerMessage({ type: "captured", reqId: "a", png })).toEqual({
      type: "captured",
      reqId: "a",
      png,
    });
    for (const bad of [
      null,
      "ready",
      [],
      { type: "exec" },
      { type: "error", phase: "network", message: "x" },
      { type: "error", phase: "frame", message: "x".repeat(MAX_MOTION_ERROR_CHARS + 1) },
      { type: "error", phase: "frame", message: "x", line: -1 },
      { type: "error", phase: "frame", message: "x", line: 1.5 },
      { type: "captured", reqId: "", png },
      { type: "captured", reqId: "a", png: "data:image/png;base64,AAAA" },
      { type: "captured", reqId: "a", png: new ArrayBuffer(0) },
      { type: "captured", reqId: "a", png: new ArrayBuffer(MAX_MOTION_PNG_BYTES + 1) },
    ])
      expect(validateMotionWorkerMessage(bad)).toBeNull();
  });

  test("turns PNG bytes into a data URI, and refuses what isn't a PNG", () => {
    expect(pngBytesToDataUri(pngBuffer())).toBe(
      `data:image/png;base64,${PNG_BYTES.toString("base64")}`,
    );
    expect(pngBytesToDataUri(new TextEncoder().encode("<svg/>").buffer)).toBeNull();
    const bomb = new Uint8Array(PNG_BYTES);
    new DataView(bomb.buffer).setUint32(16, 9000);
    expect(pngBytesToDataUri(bomb.buffer)).toBeNull();
  });
});

describe("the real spawner", () => {
  class FakeWorker {
    static made: FakeWorker[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    posted: unknown[] = [];
    terminated = false;
    constructor(
      readonly url: string,
      readonly options?: WorkerOptions,
    ) {
      FakeWorker.made.push(this);
    }
    postMessage(message: unknown) {
      this.posted.push(message);
    }
    terminate() {
      this.terminated = true;
    }
  }

  function spawn(code = MOUNT) {
    FakeWorker.made = [];
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("OffscreenCanvas", class {});
    const sources: string[] = [];
    const revoked: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      void (blob as Blob).text().then((text) => sources.push(text));
      return `blob:test/${FakeWorker.made.length}`;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revoked.push(url);
    });
    const seen: unknown[] = [];
    const events: MotionWorkerEvents = {
      onReady: () => seen.push("ready"),
      onError: (error) => seen.push(error),
      onCaptured: (reqId, png) => seen.push([reqId, png]),
    };
    const handle = spawnModuleWorker(code, 30, events);
    return { handle, seen, revoked, sources, worker: FakeWorker.made[0] as FakeWorker };
  }

  test("runs a module worker, revokes its URL once ready, and hands over checked stills", () => {
    const { handle, seen, revoked, worker } = spawn();
    expect(worker.options).toEqual({ type: "module", name: "screens-motion" });
    worker.onmessage?.({ data: { type: "ready" } });
    expect(revoked).toEqual([worker.url]);
    handle.post({ type: "capture", reqId: "a", state: stillState("A") });
    expect(worker.posted).toHaveLength(1);
    worker.onmessage?.({ data: { type: "captured", reqId: "a", png: pngBuffer() } });
    worker.onmessage?.({ data: { type: "spoof" } });
    worker.onmessage?.({ data: { type: "captured", reqId: "a", png: new ArrayBuffer(4) } });
    expect(seen).toEqual([
      "ready",
      ["a", `data:image/png;base64,${PNG_BYTES.toString("base64")}`],
      { phase: "frame", message: "The captured still isn't a valid PNG." },
    ]);
    handle.terminate();
    expect(worker.terminated).toBe(true);
    worker.onmessage?.({ data: { type: "ready" } });
    expect(seen).toHaveLength(3);
  });

  test("a still too big to keep is an error at once, not a timeout", () => {
    const { seen, worker } = spawn();
    worker.onmessage?.({
      data: { type: "captured", reqId: "a", png: new ArrayBuffer(MAX_MOTION_PNG_BYTES + 1) },
    });
    expect(seen).toEqual([
      { phase: "frame", message: "The captured still is over 4 MB or isn't a PNG." },
    ]);
  });

  test("a load error with a line is a compile error on the motion's line", () => {
    const built = buildMotionWorkerSource(MOUNT, 30);
    if (!built.ok) throw new Error("expected a worker source");
    const { seen, worker } = spawn();
    const event = Object.assign(new Event("error"), {
      message: "Uncaught SyntaxError: Unexpected token '}'",
      lineno: built.userLineOffset + 2,
    });
    worker.onerror?.(event);
    expect(seen).toEqual([
      { phase: "compile", message: "SyntaxError: Unexpected token '}'", line: 2 },
    ]);
  });

  test("a bare load error asks a classic parse check, which names the line", async () => {
    const { seen, worker, sources } = spawn(`const a = 1;\nlet = = 3;\n${MOUNT}`);
    worker.onerror?.(new Event("error"));
    const check = FakeWorker.made[1] as FakeWorker;
    expect(check.options).toBeUndefined();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sources[1]?.startsWith(`throw "${MOTION_PARSED_SENTINEL}";`)).toBe(true);
    check.onerror?.(
      Object.assign(new Event("error"), {
        message: "Uncaught SyntaxError: Unexpected strict mode reserved word",
        lineno: 2,
      }),
    );
    expect(check.terminated).toBe(true);
    expect(seen).toEqual([
      { phase: "compile", message: "SyntaxError: Unexpected strict mode reserved word", line: 2 },
    ]);
  });

  test("without a module Worker it says so rather than failing silently", async () => {
    vi.stubGlobal("Worker", undefined);
    const seen: unknown[] = [];
    spawnModuleWorker(MOUNT, 30, {
      onReady: () => seen.push("ready"),
      onError: (error) => seen.push(error),
    });
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual([
      { phase: "init", message: "This window can't run motions: no OffscreenCanvas worker." },
    ]);
  });

  test("rejects Unicode brace escapes and CRLF continuations inside export { … } from", () => {
    expect(motionImportLine('export { \\u{61} } from "/evil.js";')).toBe(1);
    expect(motionImportLine('export { a\\u{62} } from "/evil.js";')).toBe(1);
    expect(motionImportLine('export { a as \\u{62} } from "/evil.js";')).toBe(1);
    expect(motionImportLine('export { "a\\\r\n;" as b } from "/evil.js";')).toBe(1);
  });

  test("tamper check on line 1 throws a primitive string without invoking bare Error", () => {
    const built = buildMotionWorkerSource(MOUNT, 30);
    if (!built.ok) throw new Error("expected a worker source");
    const firstLine = built.source.split("\n")[0] ?? "";
    expect(firstLine).toContain('throw "Motion sandbox tampered."');
    expect(firstLine).not.toContain("new Error(");
  });
});
