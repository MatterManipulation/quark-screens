// Where a file's pictures live: one file per picture, named by its content hash and type.
import type { Asset, DesignFile } from "./types.js";

/** The most a picture may weigh; the window says so before it sends one. */
export const maxAssetBytes = 8 * 1024 * 1024;

export const assetExtensions: Readonly<Record<Asset["type"], string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "font/woff2": "woff2",
};

export function assetPath(dir: string, id: string, type: Asset["type"]): string {
  return `${dir}/${id}.${assetExtensions[type]}`;
}

/** A picture's address for a window, or undefined when the file doesn't hold it. */
export function assetUrlIn(
  doc: Pick<DesignFile, "assets">,
  dir: string,
  fileUrl: (path: string) => string,
): (id: string) => string | undefined {
  return (id) => {
    const asset = doc.assets?.[id];
    return asset ? fileUrl(assetPath(dir, id, asset.type)) : undefined;
  };
}
