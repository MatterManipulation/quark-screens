// The code packet's motions type-check as printed: a canvas whose states switch between motions
// with different params, a screen pinned to one mode, and a screen named MotionCanvas. Also the
// packet's MotionCanvas keeps its pixels when its box hasn't changed.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPacket, type Packet } from "../src/export/packet.js";
import type { DesignFile, Motion } from "../src/model/types.js";
import { checked } from "./export-fixture.js";

const NUCLEUS_CODE = `export default function mount(canvas, initial, kit) {
  const ctx = canvas.getContext("2d");
  return {
    frame(state) {
      ctx.fillStyle = state.tokens["color.accent"] || "#6366f1";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    },
  };
}
`;

const ORBIT_CODE = `export default function mount(canvas) {
  const ctx = canvas.getContext("2d");
  let turns = 0;
  return {
    frame(state) {
      turns += state.dt * Number(state.params.speed);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
    dispose() {
      turns = 0;
    },
  };
}
`;

const nucleus: Motion = {
  name: "Nucleus",
  code: NUCLEUS_CODE,
  fps: 24,
  tokens: ["color.accent"],
  params: {
    shape: { kind: "choice", options: ["galaxy", "blackHole"], default: "galaxy" },
    voice: { kind: "number", min: 0, max: 1, default: 0 },
  },
};

const orbit: Motion = {
  name: "Orbit",
  code: ORBIT_CODE,
  fps: 60,
  params: {
    speed: { kind: "number", min: 0, max: 4, default: 1 },
    spin: { kind: "toggle", default: true },
  },
};

const tokens = {
  modes: ["light", "dark"],
  set: {
    "color.accent": { type: "color", modes: { light: "#4f46e5", dark: "#818cf8" } },
    "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#101010" } },
  },
};

const screen = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root: {
    id: "root",
    type: "frame",
    fill: "{color.ground}",
    children: [{ id: "mark", type: "canvas", motion: "nucleus", w: 120, h: 120 }],
  },
  states: [
    {
      id: "orbiting",
      name: "Orbiting",
      delta: {
        edit: [{ id: "mark", delta: { set: { motion: "orbit", params: { speed: 2 } } } }],
      },
    },
  ],
  ...extra,
});

const fileWith = (screens: readonly unknown[]): DesignFile =>
  checked({
    format: 2,
    tokens,
    motions: { nucleus, orbit },
    pages: [{ id: "p1", name: "Main", screens }],
  });

const font = (name: string) => {
  const path = `assets/fonts/${name}`;
  return existsSync(path) ? readFileSync(path) : undefined;
};
const packetOf = (doc: DesignFile) =>
  buildPacket({ doc, title: "Motion", version: 1, picture: () => undefined, font });
const text = (packet: Packet, path: string) => {
  const file = packet.files.find((item) => item.path === path);
  return typeof file?.data === "string" ? file.data : undefined;
};

const TSC = resolve("node_modules/typescript/bin/tsc");

/**
 * The packet's app/src through a real `tsc --noEmit` (strict, as its tsconfig), with React's
 * types from this quark; Vite's own client types stand in as a one-line declaration.
 */
function typecheck(packet: Packet): { readonly status: number | null; readonly output: string } {
  const root = mkdtempSync(join(tmpdir(), "screens-packet-tsc-"));
  try {
    for (const file of packet.files) {
      if (!file.path.startsWith("app/") || typeof file.data !== "string") continue;
      const path = join(root, file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file.data);
    }
    const app = join(root, "app");
    const config = JSON.parse(readFileSync(join(app, "tsconfig.json"), "utf8")) as {
      compilerOptions: Record<string, unknown>;
    };
    config.compilerOptions.types = [];
    config.compilerOptions.noUncheckedSideEffectImports = false;
    writeFileSync(join(app, "tsconfig.json"), JSON.stringify(config));
    writeFileSync(join(app, "src", "vite-env.d.ts"), 'declare module "*.css";\n');
    symlinkSync(resolve("node_modules"), join(app, "node_modules"), "dir");
    const run = spawnSync(TSC, ["--noEmit", "-p", app], { encoding: "utf8" });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("code packet motions type-check", () => {
  it("passes tsc --noEmit when a canvas's states switch between motions and params", async () => {
    const packet = await packetOf(fileWith([screen("home", "Home")]));
    const home = text(packet, "app/src/screens/Home.tsx") ?? "";
    expect(home).toContain('mount={at<MotionMount>({ "orbiting": motionOrbit }, motionNucleus)}');
    expect(home).toContain("params={at<Readonly<Record<string, MotionValue>>>(");
    expect(home).toContain("tokens={at<Readonly<Record<string, string>>>(");
    expect(home).toContain(
      'import { MotionCanvas, type MotionMount, type MotionValue } from "../MotionCanvas";',
    );
    const result = typecheck(packet);
    expect(result.output).toBe("");
    expect(result.status).toBe(0);
  }, 120_000);

  it("plays a pinned screen's motion in its own mode, and aliases MotionCanvas beside a screen of that name", async () => {
    const packet = await packetOf(
      fileWith([
        screen("night", "Night", { mode: "dark" }),
        screen("canvas", "Motion canvas", { states: [] }),
      ]),
    );
    const night = text(packet, "app/src/screens/Night.tsx") ?? "";
    expect(night).toContain('mode="dark"');
    expect(night).not.toContain("mode={mode}");
    // A pinned screen's tokens and ground are the pinned mode's.
    expect(night).toContain('{"color.accent":"#818cf8"}');
    expect(night).toContain("light={false}");

    const named = text(packet, "app/src/screens/MotionCanvas.tsx") ?? "";
    expect(named).toContain('import { MotionCanvas as _MotionCanvas } from "../MotionCanvas";');
    expect(named).toContain("export function MotionCanvas(");
    expect(named).toContain("<_MotionCanvas ");
    const result = typecheck(packet);
    expect(result.output).toBe("");
    expect(result.status).toBe(0);
  }, 120_000);

  it("sizes the packet's canvas only when its pixels change, so a first resize keeps the frame", async () => {
    const packet = await packetOf(fileWith([screen("home", "Home")]));
    const canvas = text(packet, "app/src/MotionCanvas.tsx") ?? "";
    expect(canvas).toContain("if (canvas.width !== width) canvas.width = width;");
    expect(canvas).toContain("if (canvas.height !== height) canvas.height = height;");
    expect(canvas).not.toMatch(/^\s*canvas\.width = Math/m);
  });
});
