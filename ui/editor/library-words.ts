// How the library says when and why: a safety copy's time and reason, how long ago a file
// went to Deleted. Pure, so the words are tested apart from the window.
import { fileName } from "../../src/export/names.js";
import type { SafetyCopy } from "../../src/service.js";

const DAY = 24 * 60 * 60 * 1000;

function dayStart(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole days between two moments by the calendar, here. */
function daysBetween(at: number, now: number): number {
  return Math.round((dayStart(now) - dayStart(at)) / DAY);
}

const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** "Today, 11:02", "Yesterday, 18:40", "3 Dec, 09:15". */
export function whenWords(at: number, now: number): string {
  const days = daysBetween(at, now);
  if (days <= 0) return `Today, ${time(at)}`;
  if (days === 1) return `Yesterday, ${time(at)}`;
  const day = new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `${day}, ${time(at)}`;
}

/** "Deleted today", "Deleted yesterday", "Deleted 3 days ago". */
export function deletedWords(at: number, now: number): string {
  const days = daysBetween(at, now);
  if (days <= 0) return "Deleted today";
  if (days === 1) return "Deleted yesterday";
  return `Deleted ${days} days ago`;
}

/** Why a safety copy was made, in the person's words. */
export function reasonWords(copy: Pick<SafetyCopy, "reason" | "about">): string {
  const about = copy.about ? ` ${copy.about}` : "";
  switch (copy.reason) {
    case "timer":
      return "Made while you worked";
    case "update":
      return "Before Screens updated its files";
    case "delete":
      return copy.about ? `Before deleting${about} for good` : "Before deleting a file for good";
    case "import":
      return copy.about ? `Before opening${about}` : "Before opening a copy";
    case "cleanup":
      return "Before clearing old files from Deleted";
  }
}

/** A `.screens` file's name for Save a copy. */
export const archiveName = (title: string): string => `${fileName(title, "Design")}.screens`;
