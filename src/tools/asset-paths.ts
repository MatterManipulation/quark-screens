// Pictures by reference: the asset op's `path` names a picture file on this computer, so an
// agent's call never carries megabytes of base64. A file Matter handed over (an attachment) is
// read as it is; for any other, the person sees the batch's files once and says yes.
import { open, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import { Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { handedOver } from "../archive/words.js";
import { assetId, assetRefusal, maxAssetBytes, sniff } from "../assets.js";
import { plainBytes } from "../export/still.js";
import { expandHome } from "../export/write.js";
import { motionLimits } from "../model/motions.js";
import { EditRejected } from "../service.js";
import { maxFontBytes } from "../woff2.js";

/** The most one batch reads from files. */
export const MAX_BATCH_BYTES = 256 * 1024 * 1024;

const isWoff2Header = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0x77 &&
  bytes[1] === 0x4f &&
  bytes[2] === 0x46 &&
  bytes[3] === 0x32;

/** A picture's bytes named by their content, or the words that refuse it. */
export function pictureOf(bytes: Buffer):
  | { readonly refused: string }
  | {
      readonly bytes: Buffer;
      readonly found: NonNullable<ReturnType<typeof sniff>>;
      readonly id: string;
    } {
  if (isWoff2Header(bytes) && bytes.length > maxFontBytes)
    return { refused: "Use a WOFF2 font of up to 4 MB." };
  if (!bytes.length || bytes.length > maxAssetBytes)
    return { refused: "Use a picture of up to 8 MB." };
  const found = sniff(bytes);
  if (!found) return { refused: assetRefusal };
  const stored = found.clean ? Buffer.from(found.clean) : bytes;
  return { bytes: stored, found, id: assetId(stored) };
}

/** Picture or motion files read for a batch, by each op's index in it. */
export type PathFiles = ReadonlyMap<
  number,
  { readonly name: string; readonly bytes: Buffer; readonly text?: string }
>;

const fatalUtf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * TOCTOU-safe bounded read for a motion file: opens the canonical path once, checks `fstat`
 * on that handle, reads at most `motionLimits.codeBytes + 1` bytes from that same handle,
 * refuses files > 64 KB or binary/non-UTF-8 content with an explicit `motion:` error.
 */
export async function readBoundedMotionFile(
  canonicalPath: string,
): Promise<
  | { readonly ok: true; readonly name: string; readonly bytes: Buffer; readonly text: string }
  | { readonly ok: false; readonly reason: string }
> {
  const name = basename(canonicalPath);
  const maxBytes = motionLimits.codeBytes;
  const fh = await open(canonicalPath, "r");
  try {
    const info = await fh.stat();
    if (!info.isFile()) return { ok: false, reason: `there's no file ${canonicalPath}.` };
    if (info.size > maxBytes)
      return { ok: false, reason: `${name} is over ${plainBytes(maxBytes)} (64 KB).` };
    const buf = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total < buf.length) {
      const { bytesRead } = await fh.read(buf, total, buf.length - total, null);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    if (total > maxBytes)
      return { ok: false, reason: `${name} is over ${plainBytes(maxBytes)} (64 KB).` };
    const slice = buf.subarray(0, total);
    if (slice.includes(0))
      return { ok: false, reason: `${name} looks binary; give UTF-8 ES module source.` };
    let text: string;
    try {
      text = fatalUtf8.decode(slice);
    } catch {
      return { ok: false, reason: `${name} isn't valid UTF-8.` };
    }
    return { ok: true, name, bytes: Buffer.from(slice), text };
  } finally {
    await fh.close();
  }
}

type Wanted = {
  readonly index: number;
  readonly kind: "asset" | "motion";
  readonly path: string;
  readonly size: number;
};

/** Names for a confirmation: the first few, then how many more. */
function listed(names: readonly string[], shown = 12): string {
  const head = names.slice(0, shown).join(", ");
  return names.length > shown ? `${head} and ${names.length - shown} more` : head;
}

/** Each asset or motion op's file, read by its index in `ops`; refused as a step when it can't be. */
export const readPaths = (ops: readonly unknown[], offset: number, dataDir: string) =>
  Effect.gen(function* () {
    const reject = (index: number, kind: "asset" | "motion", problems: string) =>
      new EditRejected({ step: offset + index + 1, problems: `${kind}: ${problems}` });
    const wanted: Wanted[] = [];
    for (const [index, raw] of ops.entries()) {
      const op = raw as Record<string, unknown>;
      if (op?.op === "asset" && op.path !== undefined) {
        if (typeof op.path !== "string" || op.data !== undefined)
          return yield* reject(
            index,
            "asset",
            "give either data or path, a full path to a picture file.",
          );
        const path = expandHome(op.path);
        if (!isAbsolute(path))
          return yield* reject(index, "asset", `give a full path, not ${op.path}.`);
        const info = yield* Effect.promise(() => stat(path).catch(() => undefined));
        if (!info?.isFile()) return yield* reject(index, "asset", `there's no file ${path}.`);
        if (info.size > maxAssetBytes)
          return yield* reject(index, "asset", `${basename(path)} is over 8 MB.`);
        wanted.push({ index, kind: "asset", path, size: info.size });
        continue;
      }
      if (op?.op === "motion" && op.path !== undefined) {
        if (typeof op.path !== "string" || op.code !== undefined)
          return yield* reject(
            index,
            "motion",
            "give either code or path, a full path to a motion file.",
          );
        const expanded = expandHome(op.path);
        if (!isAbsolute(expanded))
          return yield* reject(index, "motion", `give a full path, not ${op.path}.`);
        const canonical = yield* Effect.promise(() => realpath(expanded).catch(() => undefined));
        if (!canonical) return yield* reject(index, "motion", `there's no file ${expanded}.`);
        const info = yield* Effect.promise(() => stat(canonical).catch(() => undefined));
        if (!info?.isFile()) return yield* reject(index, "motion", `there's no file ${canonical}.`);
        if (info.size > motionLimits.codeBytes)
          return yield* reject(
            index,
            "motion",
            `${basename(canonical)} is over ${plainBytes(motionLimits.codeBytes)} (64 KB).`,
          );
        wanted.push({ index, kind: "motion", path: canonical, size: info.size });
      }
    }
    const total = wanted.reduce((sum, item) => sum + item.size, 0);
    if (total > MAX_BATCH_BYTES) {
      const onlyMotions = wanted.length > 0 && wanted.every((item) => item.kind === "motion");
      return yield* new EditRejected({
        step: offset + 1,
        problems: `${onlyMotions ? "motion" : "asset"}: one batch reads up to ${plainBytes(MAX_BATCH_BYTES)} of files; split it.`,
      });
    }
    const outside = wanted.filter((item) => !handedOver(item.path, dataDir));
    if (outside.length) {
      const folders = [...new Set(outside.map((item) => dirname(item.path)))];
      const names = outside.map((item) => basename(item.path));
      const onlyPictures = outside.every((item) => item.kind === "asset");
      const onlyMotions = outside.every((item) => item.kind === "motion");
      const noun = onlyPictures ? "pictures" : onlyMotions ? "motion files" : "files";
      yield* Person.confirm({
        title:
          outside.length === 1
            ? `Add ${names[0]} to the design?`
            : `Add ${outside.length} ${noun} to the design?`,
        rows: [
          { label: folders.length === 1 ? "Folder" : "Folders", value: listed(folders, 4) },
          ...(outside.length > 1 ? [{ label: "Files", value: listed(names) }] : []),
          { label: "Size", value: plainBytes(outside.reduce((sum, item) => sum + item.size, 0)) },
        ],
        confirmLabel: "Add",
      });
    }
    const files = new Map<
      number,
      { readonly name: string; readonly bytes: Buffer; readonly text?: string }
    >();
    for (const item of wanted) {
      if (item.kind === "motion") {
        const result = yield* Effect.tryPromise({
          try: () => readBoundedMotionFile(item.path),
          catch: () => reject(item.index, "motion", `Screens couldn't read ${item.path}.`),
        });
        if (!result.ok) return yield* reject(item.index, "motion", result.reason);
        files.set(item.index, { name: result.name, bytes: result.bytes, text: result.text });
        continue;
      }
      const bytes = yield* Effect.tryPromise({
        try: () => readFile(item.path),
        catch: () => reject(item.index, item.kind, `Screens couldn't read ${item.path}.`),
      });
      files.set(item.index, { name: basename(item.path), bytes });
    }
    return files as PathFiles;
  });
