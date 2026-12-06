// A Version's words in the window: its title line, the quiet line under it, and the label
// Export's picker shows. Plain values in and out, so they are tested without a window.
import { type VersionFacts, versionWords } from "../../../src/model/versions.js";

const verb = {
  Started: "Started",
  Saved: "Saved by",
  Kept: "Kept by",
  Restored: "Restored by",
} as const;

/** "you" inside a line; anyone else by name. */
const named = (who: string) => (who === "You" ? "you" : who);

/** What made a Version and who: "Kept by you", "Saved by Mira", "Started". */
function madeBy(version: VersionFacts): string {
  const words = versionWords(version);
  // A Keep is the person's act; its title already names whose change it was.
  return words.kind === "Started"
    ? "Started"
    : `${verb[words.kind]} ${version.kind === "keep" ? "you" : named(words.who)}`;
}

/** The quiet line under a Version's title: its number, what made it and who, and when. */
export function versionMeta(version: VersionFacts, when: string): string {
  return [`Version ${version.rev}`, madeBy(version), when].join(" · ");
}

/** The line over the board while a saved Version shows there in place of the file. */
export function versionOnBoard(version: VersionFacts): string {
  return [`Version ${version.rev}`, madeBy(version), "read only"].join(" · ");
}

/** The title line, and the note when the title doesn't say it. */
export function versionLines(version: VersionFacts): {
  readonly title: string;
  readonly note?: string;
} {
  const words = versionWords(version);
  return { title: words.title, ...(words.note && { note: words.note }) };
}

export type VersionChoice = {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
};

/** Export's picker: the file as it is now first, then each saved Version once, newest first.
 * The picked field shows the same words as the Versions list. */
export function versionChoices(
  current: number,
  saved: readonly VersionFacts[],
): readonly VersionChoice[] {
  return [
    { value: String(current), label: `Version ${current} · As it is now` },
    ...saved
      .filter((item) => item.rev !== current)
      .map((item) => {
        const lines = versionLines(item);
        return {
          value: String(item.rev),
          label: `Version ${item.rev} · ${lines.title}`,
          ...(lines.note && { description: lines.note }),
        };
      }),
  ];
}
