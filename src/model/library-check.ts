// A file's linked libraries read as a whole: kit IDs, where each came from, its tokens' names,
// types and values, its motions, and the pictures it carried. Its components' trees are checked with the
// file's own (validate.ts), against the tokens and components the file draws with.
import { type Context, record, report } from "./check-context.js";
import { tokenNamePattern } from "./field-check.js";
import { kitIdPattern } from "./library-parts.js";
import { checkMotionsInto } from "./motions.js";
import { tokenValueProblem } from "./token-check.js";
import { type LinkedLibrary, limits, tokenTypes } from "./types.js";

const libraryKeys = ["file", "title", "rev", "note", "tokens", "components", "motions", "assets"];

function checkLibraryTokens(context: Context, tokens: unknown, at: string) {
  if (!record(tokens)) return report(context, at, "tokens: give { name: token }.");
  const entries = Object.entries(tokens);
  if (entries.length > limits.tokens)
    return report(context, at, `A library holds up to ${limits.tokens} tokens.`);
  for (const [name, token] of entries) {
    const where = `${at}/${name}`;
    if (!tokenNamePattern.test(name) || name.length > 120) {
      report(context, where, "Name tokens with dotted lowercase words, like color.text.");
      continue;
    }
    if (!record(token) || !(tokenTypes as readonly string[]).includes(String(token.type))) {
      report(context, where, `type: use one of ${tokenTypes.join(", ")}.`);
      continue;
    }
    const modes = record(token.modes) ? Object.values(token.modes) : [];
    if (token.value === undefined && !modes.length) {
      report(context, where, "Give value, or modes with a value per mode.");
      continue;
    }
    for (const value of [token.value, ...modes]) {
      if (value === undefined) continue;
      const problem = tokenValueProblem(token.type as (typeof tokenTypes)[number], value);
      if (problem) report(context, where, problem);
    }
  }
}

/**
 * Each linked library's own shape; the libraries that read, by kit, or undefined when there
 * are none. `assets` are the file's pictures: everything a library carried must be there.
 */
export function checkLibraries(
  context: Context,
  value: unknown,
  assets: Readonly<Record<string, unknown>>,
): Readonly<Record<string, LinkedLibrary>> | undefined {
  if (value === undefined) return undefined;
  if (!record(value)) {
    report(context, "libraries", "libraries: give { kit: library }.");
    return undefined;
  }
  const entries = Object.entries(value);
  if (entries.length > limits.libraries)
    report(context, "libraries", `A file links up to ${limits.libraries} libraries.`);
  const ok: Record<string, LinkedLibrary> = {};
  for (const [kit, library] of entries) {
    const at = `libraries/${kit}`;
    const ahead = context.problems.length;
    if (!kitIdPattern.test(kit)) {
      report(context, at, "Name a library with lowercase letters, digits or -, like matter.");
      continue;
    }
    if (!record(library)) {
      report(context, at, "Give { file, title, rev, tokens?, components?, motions?, assets? }.");
      continue;
    }
    const extra = Object.keys(library).find((key) => !libraryKeys.includes(key));
    if (extra) report(context, at, `${extra} isn't part of a linked library.`);
    if (typeof library.file !== "string" || !library.file || library.file.length > 64)
      report(context, at, "file: give the library's file ID.");
    if (typeof library.title !== "string" || !library.title.trim() || library.title.length > 120)
      report(context, at, "title: give the library's title.");
    if (!Number.isInteger(library.rev) || (library.rev as number) < 1)
      report(context, at, "rev: give the saved Version it pins.");
    if (library.note !== undefined && typeof library.note !== "string")
      report(context, at, "note: give the Version's note as text.");
    if (library.tokens !== undefined) checkLibraryTokens(context, library.tokens, `${at}/tokens`);
    if (library.components !== undefined && !record(library.components))
      report(context, at, "components: give { id: component }.");
    if (library.motions !== undefined)
      checkMotionsInto(library.motions, (where, message) =>
        report(context, `${at}/${where}`, message),
      );
    const carried = library.assets;
    if (
      carried !== undefined &&
      !(
        Array.isArray(carried) &&
        carried.every((id) => typeof id === "string" && Object.hasOwn(assets, id))
      )
    )
      report(context, at, "assets: name pictures this file holds.");
    if (context.problems.length === ahead) ok[kit] = library as LinkedLibrary;
  }
  const read = Object.keys(ok).length;
  // The file's own object when all of them read: then the check draws with the very set of
  // components the file does, and what either drew is there for both.
  if (read === entries.length) return read ? (value as typeof ok) : undefined;
  return read ? ok : undefined;
}

/** Breakpoint names a library's layers use: a library's width changes draw only where the file has them. */
export function libraryBreakpoints(
  libraries: Readonly<Record<string, LinkedLibrary>>,
): Set<string> {
  const names = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) for (const item of value) walk(item);
    else if (record(value)) {
      if (record(value.at)) for (const name of Object.keys(value.at)) names.add(name);
      for (const inner of Object.values(value)) walk(inner);
    }
  };
  walk(Object.values(libraries).map((library) => library.components));
  return names;
}
