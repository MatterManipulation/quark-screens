// How the library says when a safety copy was made and why, and how long ago a file was deleted.
import { describe, expect, test } from "vitest";
import { archiveName, deletedWords, reasonWords, whenWords } from "../ui/editor/library-words.js";

const now = new Date(2026, 11, 6, 11, 30).getTime();
const at = (days: number, hour = 9) => new Date(2026, 11, 6 - days, hour, 5).getTime();

describe("the library's words", () => {
  test("a copy's time: today, yesterday, then the date", () => {
    expect(whenWords(at(0), now)).toMatch(/^Today, /);
    expect(whenWords(at(1, 23), now)).toMatch(/^Yesterday, /);
    expect(whenWords(at(5), now)).not.toMatch(/^Today|^Yesterday/);
  });
  test("how long ago a file went to Deleted", () => {
    expect(deletedWords(at(0), now)).toBe("Deleted today");
    expect(deletedWords(at(1), now)).toBe("Deleted yesterday");
    expect(deletedWords(at(12), now)).toBe("Deleted 12 days ago");
  });
  test("why a copy was made, naming the file the act was about", () => {
    expect(reasonWords({ reason: "timer" })).toBe("Made while you worked");
    expect(reasonWords({ reason: "delete", about: "Studio desk" })).toBe(
      "Before deleting Studio desk for good",
    );
    expect(reasonWords({ reason: "import", about: "Mira's app" })).toBe(
      "Before opening Mira's app",
    );
    expect(reasonWords({ reason: "update" })).toBe("Before Screens updated its files");
  });
  test("a saved copy is named after the file, safe for any folder", () => {
    expect(archiveName("Studio desk: v2/final")).toBe("Studio desk v2 final.screens");
    expect(archiveName("   ")).toBe("Design.screens");
  });
});
