// The code packet carries motions: a module per motion the screens draw (the file's own and
// its linked libraries'), the kit, and MotionCanvas, and the screens play them.
import { existsSync, readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";
import { motionFiles } from "../src/export/app-motion.js";
import { buildPacket, type Packet } from "../src/export/packet.js";
import type { DesignFile, Motion } from "../src/model/types.js";
import { checked, studio } from "./export-fixture.js";

const NUCLEUS_CODE = `export default function mount(canvas, initial, kit) {
  const ctx = canvas.getContext("2d");
  return {
    frame(state) {
      const [r, g, b] = kit.rgb(state.tokens["color.accent"] || "#6366f1");
      ctx.fillStyle = \`rgb(\${r} \${g} \${b})\`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    },
    dispose() {},
  };
}
`;

const nucleus: Motion = {
  name: "Matter Nucleus",
  code: NUCLEUS_CODE,
  fps: 24,
  stillAt: 1.5,
  tokens: ["color.accent"],
  params: {
    shape: { kind: "choice", options: ["galaxy", "blackHole"], default: "galaxy" },
    voice: { kind: "number", min: 0, max: 1, default: 0 },
  },
};

const tokens = {
  modes: ["light", "dark"],
  set: {
    "color.accent": { type: "color", modes: { light: "#4f46e5", dark: "#818cf8" } },
    "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#101010" } },
  },
};

const fileWith = (
  root: Readonly<Record<string, unknown>>,
  extra: Record<string, unknown> = {},
): DesignFile =>
  checked({
    format: 2,
    tokens,
    pages: [
      {
        id: "p1",
        name: "Main",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: { id: "root", type: "frame", fill: "{color.ground}", ...root },
            states: [
              {
                id: "deep",
                name: "Deep",
                delta: {
                  edit: [{ id: "mark", delta: { set: { params: { shape: "blackHole" } } } }],
                },
              },
            ],
          },
        ],
      },
    ],
    ...extra,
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
const compiles = (packet: Packet) => {
  for (const file of packet.files)
    if (/\.tsx?$/.test(file.path) && typeof file.data === "string")
      expect(
        () => transformSync(file.data as string, { loader: "tsx", jsx: "automatic" }),
        file.path,
      ).not.toThrow();
};

describe("code packet motions", () => {
  it("writes the kit, MotionCanvas and a local motion's code as it is, and the screen plays it", async () => {
    const doc = fileWith(
      {
        children: [
          {
            id: "mark",
            type: "canvas",
            motion: "nucleus",
            w: 120,
            h: 80,
            blend: "plus-lighter",
            params: { voice: 0.5 },
          },
        ],
      },
      { motions: { nucleus } },
    );
    const packet = await packetOf(doc);
    const paths = packet.files.map((file) => file.path);
    expect(paths).toContain("app/src/motions/kit.ts");
    expect(paths).toContain("app/src/MotionCanvas.tsx");
    const module = text(packet, "app/src/motions/nucleus.ts") ?? "";
    expect(module.startsWith("// @ts-nocheck\n")).toBe(true);
    expect(module).toContain(NUCLEUS_CODE);

    const kit = text(packet, "app/src/motions/kit.ts") ?? "";
    expect(kit).toContain("function createMotionKit()");
    expect(kit).toContain("export type MotionKit = {");
    expect(kit).toContain("export const motionKit: MotionKit = createMotionKit();");

    const canvas = text(packet, "app/src/MotionCanvas.tsx") ?? "";
    for (const part of [
      "ResizeObserver",
      "devicePixelRatio",
      "prefers-reduced-motion",
      "requestAnimationFrame",
      "instance.dispose?.()",
    ])
      expect(canvas, part).toContain(part);
    expect(canvas).not.toMatch(/\bfetch\(|\beval\(|new Function/);

    const screen = text(packet, "app/src/screens/Home.tsx") ?? "";
    expect(screen).toContain('import { MotionCanvas, type MotionValue } from "../MotionCanvas";');
    expect(screen).toContain('import motionNucleus from "../motions/nucleus";');
    expect(screen).toContain("<MotionCanvas ");
    expect(screen).toContain("mount={motionNucleus}");
    expect(screen).toContain("width={120} height={80} fps={24} stillAt={1.5} mode={mode}");
    // Tokens as the mode's values, light from the ground per mode.
    expect(screen).toContain('"light": {"color.accent":"#4f46e5"}');
    expect(screen).toContain('"dark": {"color.accent":"#818cf8"}');
    expect(screen).toContain('({ "light": true, "dark": false } as Record<string, boolean>)[mode]');
    // Params over the defaults, per state (a state's params replace the layer's).
    expect(screen).toContain('"deep": {"shape":"blackHole","voice":0}');
    expect(screen).toContain('{"shape":"galaxy","voice":0.5}');
    expect(screen).not.toContain('data-motion={"nucleus"}');
    // The layer's CSS carries the blend.
    expect(text(packet, "app/src/screens/Home.css")).toContain("mix-blend-mode: plus-lighter");
    compiles(packet);
  });

  it("writes a linked library's motion its components draw", async () => {
    const doc = fileWith(
      { children: [{ id: "orb-1", type: "instance", of: "matter.orb" }] },
      {
        libraries: {
          matter: {
            file: "f-matter",
            title: "Matter Design System",
            rev: 3,
            motions: { nucleus },
            components: {
              orb: {
                name: "Orb",
                root: {
                  id: "root",
                  type: "frame",
                  children: [
                    { id: "mark", type: "canvas", motion: "matter.nucleus", w: 64, h: 64 },
                  ],
                },
              },
            },
          },
        },
      },
    );
    const packet = await packetOf(doc);
    expect(text(packet, "app/src/motions/matter-nucleus.ts")).toContain(NUCLEUS_CODE);
    expect(text(packet, "app/src/motions/kit.ts")).toBeDefined();
    const screen = text(packet, "app/src/screens/Home.tsx") ?? "";
    expect(screen).toContain('import motionMatterNucleus from "../motions/matter-nucleus";');
    expect(screen).toContain("mount={motionMatterNucleus}");
    compiles(packet);
  });

  it("writes nothing for motions when no screen draws one", async () => {
    const packet = await packetOf(studio());
    const paths = packet.files.map((file) => file.path);
    expect(paths.some((path) => path.includes("motions/") || path.includes("MotionCanvas"))).toBe(
      false,
    );
    for (const file of packet.files)
      if (typeof file.data === "string") expect(file.data, file.path).not.toContain("MotionCanvas");
  });

  it("names motion files apart, never as the kit", () => {
    const files = motionFiles(["kit", "matter.nucleus", "matter-nucleus", "9lives"]);
    expect(files.get("kit")?.file).toBe("kit2");
    expect(files.get("matter.nucleus")).toEqual({
      file: "matter-nucleus",
      name: "motionMatterNucleus",
    });
    expect(files.get("matter-nucleus")).toEqual({
      file: "matter-nucleus2",
      name: "motionMatterNucleus2",
    });
    expect(files.get("9lives")?.name).toBe("motion9lives");
  });
});
