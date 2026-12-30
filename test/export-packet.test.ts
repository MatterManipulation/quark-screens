import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";
import { buildPacket, packetBytes } from "../src/export/packet.js";
import { exportTree } from "../src/export/screen-css.js";
import { specJson } from "../src/export/spec.js";
import {
  freePath,
  packetRefusal,
  stillRefusal,
  writePacket,
  writeStill,
} from "../src/export/write.js";
import type { Node } from "../src/model/types.js";
import { sprout, studio } from "./export-fixture.js";

const font = (name: string) => {
  const path = `assets/fonts/${name}`;
  return existsSync(path) ? readFileSync(path) : undefined;
};
const text = (packet: Awaited<ReturnType<typeof buildPacket>>, path: string) => {
  const file = packet.files.find((item) => item.path === path);
  return typeof file?.data === "string" ? file.data : Buffer.from(file?.data ?? "").toString();
};

describe("code packet", () => {
  it("holds the app, a component per screen, tokens, fonts with licences and a spec", async () => {
    const packet = await buildPacket({
      doc: sprout(),
      title: "Sprout",
      version: 4,
      picture: () => undefined,
      font,
    });
    const paths = packet.files.map((file) => file.path);
    for (const path of [
      "README.md",
      "spec.json",
      "app/package.json",
      "app/src/App.tsx",
      "app/src/flow.ts",
      "app/src/screens/Welcome.tsx",
      "app/src/screens/Welcome.css",
      "tokens/light.tokens.json",
      "tokens/dark.tokens.json",
      "tokens/css/tokens.css",
      "tokens/android/values-night/colors.xml",
      "tokens/ios/Tokens.swift",
      "assets/fonts/inter.woff2",
      "assets/fonts/inter-OFL.txt",
    ])
      expect(paths, path).toContain(path);
    expect(packet.screens).toBe(5);
    // Every TypeScript file the app holds compiles.
    for (const file of packet.files)
      if (/\.tsx?$/.test(file.path) && typeof file.data === "string")
        expect(
          () => transformSync(file.data as string, { loader: "tsx", jsx: "automatic" }),
          file.path,
        ).not.toThrow();
    expect(packetBytes(packet)).toBeGreaterThan(100_000);
  });

  it("tells the implementer the events, timers and endings to supply", async () => {
    const packet = await buildPacket({
      doc: sprout(),
      title: "Sprout",
      version: 4,
      picture: () => undefined,
      font,
    });
    const readme = text(packet, "README.md");
    expect(readme).toContain("Printed by Screens from Sprout, Version 4");
    expect(readme).toContain("**No connection**: Today · Loading → Today · Failed");
    expect(readme).toContain("Done · Default: after 2.4 s → Today · Default");
    expect(readme).toContain('new CustomEvent("screens:event"');
    expect(readme).toContain("cd app");
    const flow = text(packet, "app/src/flow.ts");
    expect(flow).toContain('"today:loading"');
    expect(flow).toContain('"words": "No connection"');
    const spec = JSON.parse(text(packet, "spec.json"));
    expect(spec.screens[1].states.map((state: { id: string }) => state.id)).toEqual([
      "default",
      "loading",
      "empty",
      "failed",
    ]);
    expect(spec.events.map((event: { what: string }) => event.what)).toEqual([
      "Nothing due",
      "No connection",
    ]);
  });

  it("prints a deep design's spec without filling it with spaces, a screen's odd name kept", () => {
    let node: Node = { id: "deep", type: "text", text: "Fern" };
    for (let depth = 0; depth < 20; depth++)
      node = {
        id: `f${depth}`,
        type: "frame",
        children: [node, { id: `t${depth}`, type: "text" }],
      };
    const [page] = sprout().pages;
    const [first] = page?.screens ?? [];
    if (!page || !first) throw new Error("no screen");
    // Words that look like a stand-in for a tree are still the screen's name.
    const name = "\u0000tree 0";
    const screen = { ...first, name, root: { ...first.root, children: [node] } };
    const doc = { ...sprout(), pages: [{ ...page, screens: [screen] }] };
    const spec = specJson(doc, { title: "Deep", version: 1, steps: [] }).toString();
    const read = JSON.parse(spec);
    expect(read.screens[0].name).toBe(name);
    expect(read.screens[0].states[0].tree).toEqual(exportTree(doc, screen, "default"));
    expect(spec.length).toBeLessThan(1.5 * JSON.stringify(read).length);
  });

  it("names screens apart and says what it couldn't carry", async () => {
    const packet = await buildPacket({
      doc: studio(),
      title: "Studio desk",
      version: 1,
      picture: () => undefined,
      font,
    });
    expect(text(packet, "app/src/fixtures.json")).toContain("Mira's ivy");
    expect(packet.notCarried.join(" ")).toContain("shadow.card");
    expect(text(packet, "README.md")).toContain("## Not carried");
    expect(packet.files.some((file) => file.path === "playwright.config.ts")).toBe(false);
  });
});

describe("saving an export", () => {
  it("writes a packet into a new folder whole, and refuses one that holds files", async () => {
    const root = mkdtempSync(join(tmpdir(), "screens-export-"));
    const folder = join(root, "Sprout packet");
    expect(await packetRefusal("Sprout packet")).toContain("full path");
    expect(await packetRefusal(join(root, "missing", "x"))).toContain("There's no folder");
    expect(await packetRefusal(folder)).toBeUndefined();
    await writePacket(folder, [
      { path: "README.md", data: "# Mira" },
      { path: "app/src/a.ts", data: new Uint8Array([1, 2]) },
    ]);
    expect(readFileSync(join(folder, "app/src/a.ts"))).toEqual(Buffer.from([1, 2]));
    expect(readdirSync(root)).toEqual(["Sprout packet"]);
    expect(await packetRefusal(folder)).toContain("already holds files");
    await expect(
      writePacket(join(root, "Out"), [{ path: "../escape.txt", data: "x" }]),
    ).rejects.toThrow();
    expect(existsSync(join(root, "escape.txt"))).toBe(false);
    expect(readdirSync(root)).toEqual(["Sprout packet"]);
  });

  it("writes a still in place of a file, never into a folder, and finds free names", async () => {
    const root = mkdtempSync(join(tmpdir(), "screens-still-"));
    const path = join(root, "Sprout.png");
    writeFileSync(path, "old");
    await writeStill(path, new Uint8Array([137, 80]));
    expect(readFileSync(path)).toEqual(Buffer.from([137, 80]));
    expect(readdirSync(root)).toEqual(["Sprout.png"]);
    mkdirSync(join(root, "Folder.png"));
    expect(await stillRefusal(join(root, "Folder.png"))).toContain("is a folder");
    expect(freePath(root, "Sprout.png")).toBe(join(root, "Sprout 2.png"));
    expect(freePath(root, "Tomas packet")).toBe(join(root, "Tomas packet"));
  });
});

describe("the printed app", () => {
  it("bundles offline: every import, stylesheet, font and picture resolves", async () => {
    const { buildSync } = await import("esbuild");
    const { mkdirSync: mkdir, writeFileSync: write } = await import("node:fs");
    const { dirname } = await import("node:path");
    for (const doc of [sprout(), studio()]) {
      const packet = await buildPacket({
        doc,
        title: "Mira's plants",
        version: 2,
        picture: () => undefined,
        font,
      });
      const root = mkdtempSync(join(tmpdir(), "screens-app-"));
      for (const file of packet.files) {
        mkdir(dirname(join(root, file.path)), { recursive: true });
        write(join(root, file.path), file.data);
      }
      const built = buildSync({
        entryPoints: [join(root, "app/src/main.tsx")],
        bundle: true,
        write: false,
        outdir: join(root, "out"),
        jsx: "automatic",
        external: ["react", "react-dom", "react/jsx-runtime", "react-dom/client"],
        loader: { ".woff2": "file", ".png": "file", ".jpg": "file", ".webp": "file" },
        logLevel: "silent",
      });
      expect(built.errors).toEqual([]);
      const css = built.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
      expect(css).toContain("--color-text");
      expect(css).toContain("@font-face");
    }
  });
});
