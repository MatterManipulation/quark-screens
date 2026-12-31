// Gathers one design file whole from a store (the live one or a safety copy): its design,
// every saved Version, its notes, and every picture any of them uses.
import { sniff } from "../assets.js";
import { readNote } from "../model/comments.js";
import { isIcon } from "../model/icons.js";
import { like } from "../model/like.js";
import type { DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import type { Author, VersionRow } from "../store.js";
import { archiveLimits, type Bundle, type BundleAsset, type BundleVersion } from "./format.js";
import { atOnce, type Steps } from "./steps.js";

/** What a store gives for one file. */
export type Source = {
  readonly title: string;
  readonly rev: number;
  readonly touched: boolean;
  readonly doc: DesignFile;
  readonly versions: readonly {
    readonly rev: number;
    readonly at: number;
    readonly by: Author | null;
    readonly note: string;
    readonly kind: VersionRow["kind"];
    readonly saved?: boolean;
    /** As stored: JSON in bytes (BundleVersion). */
    readonly doc: Buffer;
  }[];
  /** As stored: JSON text each. */
  readonly notes: readonly string[];
  readonly asset: (id: string) => BundleAsset | undefined;
};

export type Collected =
  | { readonly ok: true; readonly bundle: Bundle; readonly notCarried: readonly string[] }
  | { readonly ok: false; readonly reason: string };

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** One Version a step. */
export function* collectSteps(source: Source): Steps<Collected> {
  const assets = new Map<string, BundleAsset>();
  let remainingFontDecoded = archiveLimits.fontDecodedBytes;
  const takeAsset = (id: string): { ok: true } | { ok: false; reason: string } => {
    if (assets.has(id)) return { ok: true };
    const found = source.asset(id);
    if (!found) return { ok: false, reason: "missing" };
    if (found.type === "font/woff2") {
      const checked = sniff(found.bytes, { maxFontDecodedBytes: remainingFontDecoded });
      if (checked?.type !== "font/woff2") return { ok: false, reason: "font-budget" };
      remainingFontDecoded -= checked.decompressedBytes ?? 0;
    }
    assets.set(id, found);
    return { ok: true };
  };
  for (const [id, asset] of Object.entries(source.doc.assets ?? {})) {
    const taken = takeAsset(id);
    if (!taken.ok) {
      return {
        ok: false,
        reason:
          taken.reason === "font-budget"
            ? "This file holds more font data than an archive can carry."
            : `A picture it uses is missing: ${asset.name}.`,
      };
    }
  }
  // Versions and notes may name pictures the design no longer draws: carried when kept.
  // What an archive can't carry whole is left out and named, so every archive Screens
  // writes is one it opens (src/archive/unpack.ts checks the same).
  const notCarried: string[] = [];
  const versions: BundleVersion[] = [];
  // Each is read as the one before it but for what differs, so only that is checked again.
  let before: unknown = source.doc;
  for (const version of source.versions) {
    yield;
    const read = like(before, parse(version.doc.toString()));
    const design = checkFile(read, { icon: isIcon });
    if (!design.ok) {
      notCarried.push(`Version ${version.rev}`);
      continue;
    }
    before = read;
    // Check all assets of this version atomically against the remaining font budget before committing.
    const staged: [string, BundleAsset][] = [];
    let budget = remainingFontDecoded;
    let fit = true;
    for (const id of Object.keys(design.value.assets ?? {})) {
      if (assets.has(id) || staged.some(([k]) => k === id)) continue;
      const found = source.asset(id);
      if (!found) {
        fit = false;
        break;
      }
      if (found.type === "font/woff2") {
        const checked = sniff(found.bytes, { maxFontDecodedBytes: budget });
        if (checked?.type !== "font/woff2") {
          fit = false;
          break;
        }
        budget -= checked.decompressedBytes ?? 0;
      }
      staged.push([id, found]);
    }
    if (!fit) {
      notCarried.push(`Version ${version.rev}`);
      continue;
    }
    for (const [id, item] of staged) assets.set(id, item);
    remainingFontDecoded = budget;
    const { saved, ...rest } = version;
    versions.push({ ...rest, ...(saved && { saved: true as const }), doc: version.doc });
  }
  const notes: { readonly n: number }[] = [];
  for (const text of source.notes) {
    const note = readNote(parse(text));
    if (!note) continue;
    if (note.crop === undefined || takeAsset(note.crop).ok) notes.push(note);
    else {
      // The note keeps its words and place; only its still is gone.
      const { crop: _gone, ...rest } = note;
      notes.push(rest);
      notCarried.push(`note ${note.n}'s picture`);
    }
  }
  return {
    ok: true,
    notCarried,
    bundle: {
      title: source.title,
      rev: source.rev,
      touched: source.touched,
      doc: source.doc,
      versions,
      notes,
      assets,
    },
  };
}

export const collectBundle = (source: Source): Collected => atOnce(collectSteps(source));
