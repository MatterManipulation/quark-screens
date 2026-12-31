// Writes a Bundle as a `.screens` archive. Pictures are stored as they are (already
// compressed); the JSON parts are deflated.
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { allScreens } from "../model/edit.js";
import {
  ARCHIVE_FORMAT,
  assetPathIn,
  type Bundle,
  type Manifest,
  type ManifestAsset,
  sha256,
  versionPathIn,
} from "./format.js";
import { atOnce, type Steps } from "./steps.js";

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

type Packed = { readonly bytes: Uint8Array; readonly manifest: Manifest };

/** One part of the archive a step. */
export function* packSteps(bundle: Bundle, screens: string, saved: Date): Steps<Packed> {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });
  const put = (name: string, bytes: Uint8Array) => {
    const file = new ZipDeflate(name, { level: 6 });
    zip.add(file);
    file.push(bytes, true);
  };
  // The manifest goes first, so a reader learns what to expect before anything else. It
  // names every part's hash, so it is filled last: the archive holds back what follows it.
  const first = new ZipDeflate("manifest.json", { level: 6 });
  zip.add(first);
  const doc = text(bundle.doc);
  put("doc.json", doc);
  const assets: ManifestAsset[] = [];
  for (const [id, asset] of [...bundle.assets.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    yield;
    const file = new ZipPassThrough(assetPathIn(id, asset.type));
    zip.add(file);
    file.push(asset.bytes, true);
    assets.push({
      id,
      type: asset.type,
      bytes: asset.bytes.byteLength,
      sha256: sha256(asset.bytes),
    });
  }
  const versions: Manifest["versions"][number][] = [];
  for (const version of [...bundle.versions].sort((a, b) => a.rev - b.rev)) {
    yield;
    const bytes = text({ ...version, doc: JSON.parse(version.doc.toString()) });
    put(versionPathIn(version.rev), bytes);
    versions.push({ rev: version.rev, sha256: sha256(bytes) });
  }
  const notes = bundle.notes.length ? text(bundle.notes) : undefined;
  if (notes) put("notes.json", notes);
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
  first.push(text(manifest), true);
  zip.end();
  return { bytes: Buffer.concat(chunks), manifest };
}

export const packBundle = (bundle: Bundle, screens: string, saved: Date): Packed =>
  atOnce(packSteps(bundle, screens, saved));
