// Writes a Bundle as a `.screens` archive. Pictures are stored as they are (already
// compressed); the JSON parts are deflated.
import { strToU8, type Zippable, zipSync } from "fflate";
import { allScreens } from "../model/edit.js";
import {
  ARCHIVE_FORMAT,
  assetPathIn,
  type Bundle,
  type Manifest,
  sha256,
  versionPathIn,
} from "./format.js";

/** What the file holds, counted the way a person reads it. */
export function countsOf(bundle: Bundle): Readonly<Record<string, number>> {
  const screens = allScreens(bundle.doc);
  return {
    pages: bundle.doc.pages.length,
    screens: screens.length,
    states: screens.reduce((sum, screen) => sum + (screen.states?.length ?? 0), 0),
    components: Object.keys(bundle.doc.components ?? {}).length,
    links: bundle.doc.links?.length ?? 0,
    pictures: bundle.assets.size,
    versions: bundle.versions.length,
    notes: bundle.notes.length,
  };
}

const text = (value: unknown) => strToU8(JSON.stringify(value));

export function packBundle(
  bundle: Bundle,
  screens: string,
  saved: Date,
): { readonly bytes: Uint8Array; readonly manifest: Manifest } {
  const files: Zippable = {};
  const doc = text(bundle.doc);
  files["doc.json"] = doc;
  const assets = [...bundle.assets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, asset]) => {
      files[assetPathIn(id, asset.type)] = [asset.bytes, { level: 0 }];
      return { id, type: asset.type, bytes: asset.bytes.byteLength, sha256: sha256(asset.bytes) };
    });
  const versions = [...bundle.versions]
    .sort((a, b) => a.rev - b.rev)
    .map((version) => {
      const bytes = text(version);
      files[versionPathIn(version.rev)] = bytes;
      return { rev: version.rev, sha256: sha256(bytes) };
    });
  const notes = bundle.notes.length ? text(bundle.notes) : undefined;
  if (notes) files["notes.json"] = notes;
  const manifest: Manifest = {
    format: ARCHIVE_FORMAT,
    kind: "screens-file",
    screens,
    title: bundle.title,
    saved: saved.toISOString(),
    rev: bundle.rev,
    touched: bundle.touched,
    counts: countsOf(bundle),
    doc: { sha256: sha256(doc) },
    assets,
    versions,
    ...(notes && { notes: { sha256: sha256(notes) } }),
  };
  // The manifest goes first, so a reader learns what to expect before anything else.
  const bytes = zipSync({ "manifest.json": text(manifest), ...files }, { level: 6 });
  return { bytes, manifest };
}
