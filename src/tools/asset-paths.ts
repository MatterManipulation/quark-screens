// Pictures by reference: the asset op's `path` names a picture file on this computer, so an
// agent's call never carries megabytes of base64. A file Matter handed over (an attachment) is
// read as it is; for any other, the person sees the batch's files once and says yes.
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import { Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { handedOver } from "../archive/words.js";
import { assetId, assetRefusal, maxAssetBytes, sniff } from "../assets.js";
import { plainBytes } from "../export/still.js";
import { expandHome } from "../export/write.js";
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

/** Picture files read for a batch, by each asset op's index in it. */
export type PathFiles = ReadonlyMap<number, { readonly name: string; readonly bytes: Buffer }>;

type Wanted = { readonly index: number; readonly path: string; readonly size: number };

/** Names for a confirmation: the first few, then how many more. */
function listed(names: readonly string[], shown = 12): string {
  const head = names.slice(0, shown).join(", ");
  return names.length > shown ? `${head} and ${names.length - shown} more` : head;
}

/** Each asset op's file, read by its index in `ops`; refused as a step when it can't be. */
export const readPaths = (ops: readonly unknown[], offset: number, dataDir: string) =>
  Effect.gen(function* () {
    const reject = (index: number, problems: string) =>
      new EditRejected({ step: offset + index + 1, problems: `asset: ${problems}` });
    const wanted: Wanted[] = [];
    for (const [index, raw] of ops.entries()) {
      const op = raw as Record<string, unknown>;
      if (op?.op !== "asset" || op.path === undefined) continue;
      if (typeof op.path !== "string" || op.data !== undefined)
        return yield* reject(index, "give either data or path, a full path to a picture file.");
      const path = expandHome(op.path);
      if (!isAbsolute(path)) return yield* reject(index, `give a full path, not ${op.path}.`);
      const info = yield* Effect.promise(() => stat(path).catch(() => undefined));
      if (!info?.isFile()) return yield* reject(index, `there's no file ${path}.`);
      if (info.size > maxAssetBytes) return yield* reject(index, `${basename(path)} is over 8 MB.`);
      wanted.push({ index, path, size: info.size });
    }
    const total = wanted.reduce((sum, item) => sum + item.size, 0);
    if (total > MAX_BATCH_BYTES)
      return yield* new EditRejected({
        step: offset + 1,
        problems: `asset: one batch reads up to ${plainBytes(MAX_BATCH_BYTES)} of pictures; split it.`,
      });
    const outside = wanted.filter((item) => !handedOver(item.path, dataDir));
    if (outside.length) {
      const folders = [...new Set(outside.map((item) => dirname(item.path)))];
      const names = outside.map((item) => basename(item.path));
      yield* Person.confirm({
        title:
          outside.length === 1
            ? `Add ${names[0]} to the design?`
            : `Add ${outside.length} pictures to the design?`,
        rows: [
          { label: folders.length === 1 ? "Folder" : "Folders", value: listed(folders, 4) },
          ...(outside.length > 1 ? [{ label: "Files", value: listed(names) }] : []),
          { label: "Size", value: plainBytes(outside.reduce((sum, item) => sum + item.size, 0)) },
        ],
        confirmLabel: "Add",
      });
    }
    const files = new Map<number, { readonly name: string; readonly bytes: Buffer }>();
    for (const item of wanted) {
      const bytes = yield* Effect.tryPromise({
        try: () => readFile(item.path),
        catch: () => reject(item.index, `Screens couldn't read ${item.path}.`),
      });
      files.set(item.index, { name: basename(item.path), bytes });
    }
    return files as PathFiles;
  });
