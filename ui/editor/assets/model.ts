// Project asset metadata and usage counts across layers, states, components, and screen refs.
import type { Asset, DesignFile } from "../../../src/model/types.js";
import { findUses } from "../../../src/model/uses.js";

export type AssetEntry = {
  readonly id: string;
  readonly asset: Asset;
  readonly label: string;
  readonly kind: string;
  readonly uses: number;
  readonly refs: number;
};

export function assetKindLabel(mime: string): string {
  switch (mime) {
    case "image/svg+xml":
      return "SVG";
    case "image/gif":
      return "GIF";
    case "image/webp":
      return "WebP";
    case "image/jpeg":
      return "JPEG";
    default:
      return "PNG";
  }
}

/** Counts layer uses (via the shared reference index) and reference pins for every asset. */
export function assetCatalog(doc: DesignFile): AssetEntry[] {
  const refCounts = new Map<string, number>();
  const bumpRef = (id: string) => refCounts.set(id, (refCounts.get(id) ?? 0) + 1);
  for (const page of doc.pages) {
    for (const screen of page.screens) {
      if (screen.ref) bumpRef(screen.ref);
      for (const id of Object.values(screen.refs ?? {})) bumpRef(id);
    }
  }

  return Object.entries(doc.assets ?? {})
    .map(([id, asset]) => ({
      id,
      asset,
      label: asset.alias ?? asset.name,
      kind: assetKindLabel(asset.type),
      uses: findUses(doc, { kind: "picture", key: id }).length,
      refs: refCounts.get(id) ?? 0,
    }))
    .sort((a, b) => {
      // Art assets used on layers first, then unused art, then reference-only pictures.
      const rank = (e: AssetEntry) => (e.uses > 0 ? 0 : e.refs === 0 ? 1 : 2);
      const diff = rank(a) - rank(b);
      return diff !== 0 ? diff : a.label.localeCompare(b.label);
    });
}

export function filterAssets(entries: readonly AssetEntry[], query: string): AssetEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter(
    (entry) =>
      entry.label.toLowerCase().includes(q) ||
      entry.asset.name.toLowerCase().includes(q) ||
      entry.kind.toLowerCase().includes(q),
  );
}
