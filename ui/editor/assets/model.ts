// Project asset metadata and usage counts across layers, states, components, tokens, and refs.
import { effectiveComponents, effectiveTokens } from "../../../src/model/library-view.js";
import type { Asset, DesignFile, Node, Typography } from "../../../src/model/types.js";
import { findUses } from "../../../src/model/uses.js";
import { customFontFamily } from "../../art/fonts.js";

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
    case "font/woff2":
      return "Font";
    default:
      return "PNG";
  }
}

function countFontUses(doc: DesignFile, family: string): number {
  let count = 0;
  for (const token of Object.values(effectiveTokens(doc).set)) {
    const vals = token.modes ? Object.values(token.modes) : [token.value];
    if (token.type === "fontFamily" && vals.some((v) => v === family)) count += 1;
    if (
      token.type === "typography" &&
      vals.some((v) => typeof v === "object" && v !== null && (v as Typography).family === family)
    )
      count += 1;
  }
  const visit = (node: Node) => {
    if (node.family === family) count += 1;
    for (const child of node.children ?? []) visit(child);
  };
  for (const page of doc.pages) for (const screen of page.screens) visit(screen.root);
  for (const comp of Object.values(effectiveComponents(doc) ?? {})) visit(comp.root);
  return count;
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
    .map(([id, asset]) => {
      const isFont = asset.type === "font/woff2";
      const label = asset.alias ?? (isFont ? customFontFamily(asset) : asset.name);
      return {
        id,
        asset,
        label,
        kind: assetKindLabel(asset.type),
        uses: isFont
          ? countFontUses(doc, customFontFamily(asset))
          : findUses(doc, { kind: "picture", key: id }).length,
        refs: isFont ? 0 : (refCounts.get(id) ?? 0),
      };
    })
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
