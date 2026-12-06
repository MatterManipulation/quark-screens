// Gathers one design file whole from a store (the live one or a safety copy): its design,
// every saved Version, its notes, and every picture any of them uses.
import { readNote } from "../model/comments.js";
import { isIcon } from "../model/icons.js";
import type { DesignFile } from "../model/types.js";
import { checkFile } from "../model/validate.js";
import type { Author, VersionRow } from "../store.js";
import type { Bundle, BundleAsset, BundleVersion } from "./format.js";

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
    /** As stored: JSON text. */
    readonly doc: string;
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

export function collectBundle(source: Source): Collected {
  const assets = new Map<string, BundleAsset>();
  for (const [id, asset] of Object.entries(source.doc.assets ?? {})) {
    const found = source.asset(id);
    if (!found) return { ok: false, reason: `A picture it uses is missing: ${asset.name}.` };
    assets.set(id, found);
  }
  // Versions and notes may name pictures the design no longer draws: carried when kept.
  // What an archive can't carry whole is left out and named, so every archive Screens
  // writes is one it opens (src/archive/unpack.ts checks the same).
  const notCarried: string[] = [];
  const carried = (id: string) => {
    if (assets.has(id)) return true;
    const found = source.asset(id);
    if (found) assets.set(id, found);
    return found !== undefined;
  };
  const versions: BundleVersion[] = [];
  for (const version of source.versions) {
    const doc = parse(version.doc);
    const design = checkFile(doc, { icon: isIcon });
    if (!design.ok || !Object.keys(design.value.assets ?? {}).every(carried)) {
      notCarried.push(`Version ${version.rev}`);
      continue;
    }
    versions.push({ ...version, doc });
  }
  const notes: { readonly n: number }[] = [];
  for (const text of source.notes) {
    const note = readNote(parse(text));
    if (!note) continue;
    if (note.crop === undefined || carried(note.crop)) notes.push(note);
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
