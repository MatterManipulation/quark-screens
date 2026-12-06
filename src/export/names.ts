// Names the packet prints: CSS variables, class names, component and file names. Each is
// derived the same way everywhere, so tokens/css, the app's CSS and spec.json agree.

/** A token's CSS variable: `color.text` → `--color-text`. */
export function cssVar(token: string): string {
  return `--${token.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "")}`;
}

const words = (text: string): string[] => text.split(/[^A-Za-z0-9]+/).filter(Boolean);

/** A PascalCase identifier for a screen's component, never starting with a digit. */
export function componentName(name: string, fallback: string): string {
  const joined = words(name)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join("");
  const base = joined || words(fallback).join("") || "Screen";
  return /^[0-9]/.test(base) ? `Screen${base}` : base;
}

/** Names made unique in the order asked: a second "Welcome" becomes "Welcome2". */
export function uniqueNames(): (wanted: string) => string {
  const taken = new Set<string>();
  return (wanted) => {
    let name = wanted;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted}${n}`;
    taken.add(name.toLowerCase());
    return name;
  };
}

/** A class-name-safe slug of a layer or screen ID. */
export function slug(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "layer";
}

/** A file or folder name from a person's title: no path separators or control characters. */
export function fileName(title: string, fallback = "Screens"): string {
  const clean = Array.from(title, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 || /[/\\:*?"<>|]/.test(ch) ? " " : ch;
  })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  return [...(clean || fallback)].slice(0, 80).join("");
}

/** A JS string literal. */
export const literal = (value: string): string => JSON.stringify(value);

/** Words safe inside a generated comment: one line, and no comment end. */
export const commentText = (value: string): string =>
  value.replace(/\s+/g, " ").replace(/\*\//g, "* /").trim();
