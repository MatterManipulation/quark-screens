// Builds the comparison's worker. Run it after changing what ui/art/measured.ts reaches.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

export const file = "assets/measured-worker.js";

/** The worker's text, and `from`: a hash of every source it reaches, pixelmatch's too. Not of
 * the output, which a new esbuild may word differently from the same source. */
export async function worker() {
  const { metafile, outputFiles } = await build({
    entryPoints: ["ui/art/measured-worker.ts"],
    bundle: true,
    format: "iife",
    target: "es2023",
    minify: true,
    metafile: true,
    write: false,
  });
  const sources = Object.keys(metafile.inputs).map((path) => readFileSync(path, "utf8"));
  const from = createHash("sha256").update(sources.sort().join("\0")).digest("hex");
  // Its one package. Matter's build lists only what the window's own bundle holds.
  const licence = readFileSync("node_modules/pixelmatch/LICENSE", "utf8");
  return {
    from,
    text: `/*! pixelmatch\n\n${licence}*/\n// Built from ${from}\n${outputFiles[0].text}`,
  };
}
if (import.meta.main) writeFileSync(file, (await worker()).text);
