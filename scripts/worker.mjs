// Builds the comparison's worker. Run it after changing what ui/art/measured.ts reaches.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

export const options = {
  entryPoints: ["ui/art/measured-worker.ts"],
  bundle: true,
  format: "iife",
  target: "es2023",
  minify: true,
  // Its one package. Matter's build lists only what the window's own bundle holds.
  banner: { js: `/*! pixelmatch\n\n${readFileSync("node_modules/pixelmatch/LICENSE", "utf8")}*/` },
  outfile: "assets/measured-worker.js",
};
if (import.meta.main) await build(options);
