// A portable design file (`.screens`): one ZIP that carries a design whole between Matters.
// Portable `.screens` ZIP archive layout: a manifest that
// names and hashes every part, the design, its pictures, and optionally its Versions and notes.
//
//   manifest.json      format, Screens version, title, counts, every part's sha256
//   doc.json           the design at its current revision
//   assets/<id>.<ext>  every picture: layers, pinned references, note crops, Versions' own
//   versions/<rev>.json  each saved Version: { rev, at, by, note, kind, saved?, doc }
//   notes.json         the notes pinned on it
//
// Format 2 (Screens 0.4): a design may embed linked libraries (doc.libraries, their pictures
// in assets/ like any other) and a Version may say it was saved on purpose. Format 1 still opens.
import { createHash } from "node:crypto";
import type { Asset, DesignFile } from "../model/types.js";
import type { Author, VersionRow } from "../store.js";

/** The archive format this Screens writes. A later Screens migrates an older one on import. */
export const ARCHIVE_FORMAT = 2;
export const ARCHIVE_EXTENSION = "screens";

/** Bounds an archive is read within, so a hostile or broken one can't exhaust the machine; a
 * file past them isn't saved as one either (tools/carry.ts archiveOf). */
export const archiveLimits = {
  /** The archive file itself (the Android app with 23 Versions is about 6 MB). */
  fileBytes: 512 * 1024 * 1024,
  /** Everything inside it, unpacked: opening one takes about this much memory. */
  unpackedBytes: 2 * 1024 * 1024 * 1024,
  /** Aggregate decoded WOFF2 font bytes carried in one archive. */
  fontDecodedBytes: 32 * 1024 * 1024,
  entries: 20_000,
  versions: 5_000,
  notes: 10_000,
  /** The highest revision a file or Version may carry. */
  rev: 1_000_000_000,
} as const;

/** One picture's bytes as the store keeps them. */
export type BundleAsset = { readonly type: Asset["type"]; readonly bytes: Uint8Array };

export type BundleVersion = {
  readonly rev: number;
  readonly at: number;
  readonly by: Author | null;
  readonly note: string;
  readonly kind: VersionRow["kind"];
  /** Saved on purpose (format 2); absent for automatic Versions and format 1. */
  readonly saved?: true;
  /** The Version's design as stored, JSON in bytes: hundreds of them don't fit in memory as
   * text or read, so each is read only while it is used. */
  readonly doc: Buffer;
};

/** A design file whole, as it leaves one store and enters another. */
export type Bundle = {
  readonly title: string;
  readonly rev: number;
  /** A person worked on it, so agent edits stay proposals after it moves too. */
  readonly touched: boolean;
  readonly doc: DesignFile;
  readonly versions: readonly BundleVersion[];
  /** Notes as stored (src/model/comments.ts Note), each with its number `n`. */
  readonly notes: readonly { readonly n: number }[];
  readonly assets: ReadonlyMap<string, BundleAsset>;
};

export type ManifestAsset = {
  readonly id: string;
  readonly type: Asset["type"];
  readonly bytes: number;
  readonly sha256: string;
};

export type Manifest = {
  readonly format: number;
  readonly kind: "screens-file";
  /** The Screens that wrote it. */
  readonly screens: string;
  readonly title: string;
  readonly saved: string;
  readonly rev: number;
  readonly touched: boolean;
  readonly counts: Readonly<Record<string, number>>;
  readonly doc: { readonly sha256: string };
  readonly assets: readonly ManifestAsset[];
  readonly versions: readonly { readonly rev: number; readonly sha256: string }[];
  readonly notes?: { readonly sha256: string };
};

/** A picture's ID is a safe file name part, so `assets/<id>.<ext>` never leaves its folder. */
export const assetIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export const extensionOf: Readonly<Record<Asset["type"], string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "font/woff2": "woff2",
};

export const sha256 = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

export const assetPathIn = (id: string, type: Asset["type"]) => `assets/${id}.${extensionOf[type]}`;
export const versionsFolder = "versions/";
export const versionPathIn = (rev: number) => `${versionsFolder}${rev}.json`;
