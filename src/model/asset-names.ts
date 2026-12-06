// A picture is stored by its content hash, but the agent may name it (`"id":"logo"` on its
// asset op). The name stays with the picture as its alias, so `src`, `ref` and `refs` may use
// it in that batch and every later one; the stored ID is what the file keeps.
import { idPattern } from "./field-check.js";
import type { Asset, DesignFile } from "./types.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Names that stand for stored pictures: the file's aliases, then the batch's own asset ops. */
export function assetNames(file: DesignFile, ops: readonly unknown[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const [id, asset] of Object.entries(file.assets ?? {}))
    if (asset.alias) names.set(asset.alias, id);
  for (const op of ops)
    if (
      record(op) &&
      op.op === "asset" &&
      typeof op.alias === "string" &&
      typeof op.id === "string"
    )
      names.set(op.alias, op.id);
  return names;
}

/**
 * Every `src` (one picture or one per mode), `ref` and `refs` value naming a picture by its
 * name is swapped for the stored ID; asset ops themselves are left as they are.
 */
export function withAssetIds(
  ops: readonly unknown[],
  names: ReadonlyMap<string, string>,
): unknown[] {
  if (!names.size) return [...ops];
  const swap = (value: unknown) =>
    typeof value === "string" ? (names.get(value) ?? value) : value;
  const each = (value: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]));
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!record(value)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        if (key === "ref") return [key, swap(item)];
        if (key === "src") return [key, record(item) ? each(item) : swap(item)];
        if (key === "refs" && record(item)) return [key, each(item)];
        return [key, visit(item)];
      }),
    );
  };
  return ops.map((op) => (record(op) && op.op === "asset" ? op : visit(op)));
}

/**
 * A picture added to the file. Its name moves to it from any picture that had it, and the
 * note says so: layers that showed the older picture keep showing it.
 */
export function putAsset(
  file: DesignFile,
  id: string,
  asset: Asset,
  notes: string[],
  fail: (at: string, message: string) => never,
): DesignFile {
  const alias = asset.alias === id ? undefined : asset.alias;
  if (alias !== undefined && !idPattern.test(alias))
    fail("asset", "id: use 1 to 64 letters, digits, - or _, starting with a letter or digit.");
  if (alias !== undefined && Object.hasOwn(file.assets ?? {}, alias))
    fail("asset", `id: ${alias} is another picture's stored ID; name this one differently.`);
  const assets: Record<string, Asset> = {};
  for (const [key, item] of Object.entries(file.assets ?? {})) {
    if (key === id || alias === undefined || item.alias !== alias) {
      assets[key] = item;
      continue;
    }
    const { alias: _moved, ...rest } = item;
    assets[key] = rest;
    notes.push(
      `${alias} now names the new picture; layers that showed the earlier ${alias} keep it (${key}).`,
    );
  }
  const own = file.assets?.[id];
  const kept = alias ?? own?.alias;
  const { alias: _old, ...plain } = asset;
  assets[id] = { ...plain, ...(kept !== undefined && { alias: kept }) };
  return { ...file, assets };
}
