// Writing an export to the person's disk: a packet as a new folder (made beside its place and
// moved in whole, so an interrupted export leaves nothing half-written), a still as one file.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PacketFile } from "./packet.js";

/** Why a destination can't take the export, in words that say the fix; undefined when it can. */
export async function packetRefusal(folder: string): Promise<string | undefined> {
  if (!isAbsolute(folder)) return "Give a full path, like ~/Downloads/Sprout packet.";
  const parent = await stat(dirname(folder)).catch(() => undefined);
  if (!parent?.isDirectory()) return `There's no folder ${dirname(folder)}.`;
  const here = await stat(folder).catch(() => undefined);
  if (!here) return undefined;
  if (!here.isDirectory()) return `${folder} is a file. Name a new folder.`;
  const inside = await readdir(folder);
  return inside.length ? `${folder} already holds files. Name a new folder.` : undefined;
}

export async function stillRefusal(path: string): Promise<string | undefined> {
  if (!isAbsolute(path)) return "Give a full path, like ~/Downloads/Sprout.png.";
  const parent = await stat(dirname(path)).catch(() => undefined);
  if (!parent?.isDirectory()) return `There's no folder ${dirname(path)}.`;
  const here = await stat(path).catch(() => undefined);
  return here?.isDirectory() ? `${path} is a folder. Name a file.` : undefined;
}

export async function writePacket(folder: string, files: readonly PacketFile[]): Promise<void> {
  const staging = join(dirname(folder), `.${randomUUID()}.screens-export`);
  try {
    for (const file of files) {
      const target = normalize(join(staging, file.path));
      if (relative(staging, target).startsWith("..")) throw new Error(`Unsafe path ${file.path}`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data);
    }
    // An empty folder the person named is replaced; rmdir refuses one that has filled since.
    if (existsSync(folder)) await rmdir(folder);
    await rename(staging, folder);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function writeStill(path: string, bytes: Uint8Array): Promise<void> {
  const staging = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(staging, bytes);
    await rename(staging, path);
  } finally {
    await rm(staging, { force: true });
  }
}

/** Where an agent's export goes when it names no place: Downloads, else the home folder. */
export function defaultFolder(): string {
  const downloads = join(homedir(), "Downloads");
  return existsSync(downloads) && statSync(downloads).isDirectory() ? downloads : homedir();
}

/** The name itself if free, else "name 2", "name 3"… (before an extension). */
export function freePath(folder: string, name: string): string {
  const dot = name.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 1; ; n++) {
    const path = join(folder, n === 1 ? name : `${stem} ${n}${extension}`);
    if (!existsSync(path)) return path;
  }
}

/** "~/Downloads/x" → the home folder's path; other paths as given. */
export const expandHome = (path: string): string =>
  path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;

/** A bundled font or licence: beside the built backend (files/), or in the source's assets. */
export function bundledFont(name: string): Uint8Array | undefined {
  if (!/^[a-z0-9-]+(\.woff2|-OFL\.txt)$/.test(name)) return undefined;
  const here = dirname(fileURLToPath(import.meta.url));
  for (const path of [join(here, "files", name), resolve(here, "../../assets/fonts", name)])
    if (existsSync(path)) return readFileSync(path);
  return undefined;
}
