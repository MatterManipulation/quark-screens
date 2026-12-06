// Small helpers for carrying files: what an archive holds in words, where it opens, and
// whether a path is one Matter itself handed over (an attachment the person gave).
import { realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { allScreens } from "../model/edit.js";
import type { DesignFile } from "../model/types.js";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "27 screens, 218 pictures, 23 Versions": what a person checks before opening a copy. */
export function holdsWords(counts: Readonly<Record<string, number>>): string {
  const parts = [plural(counts.screens ?? 0, "screen")];
  if (counts.pictures) parts.push(plural(counts.pictures, "picture"));
  if (counts.versions) parts.push(plural(counts.versions, "Version"));
  if (counts.notes) parts.push(plural(counts.notes, "note"));
  return parts.join(", ");
}

/** The screen a file opens on: its start, else its first. */
export function startScreen(doc: DesignFile): string | undefined {
  return doc.start?.screen ?? allScreens(doc)[0]?.id;
}

/** A path with its links followed, or as given when it can't be. */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * A file the person handed over through Matter: an attachment (`agent/attachments`) or a file
 * sent from another device (`received`), in the Matter home that holds this quark's data
 * (`<home>/quarks/<id>`). Reading one needs no further yes; any other path the person sees
 * first. Links are followed, so a link inside those folders to elsewhere still asks.
 */
export function handedOver(path: string, dataDir: string): boolean {
  const home = dirname(dirname(real(dataDir)));
  const full = real(path);
  return [join(home, "agent", "attachments"), join(home, "received")].some((place) =>
    full.startsWith(place + sep),
  );
}
