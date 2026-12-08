// A motion is one self-contained module: it never imports. This guard reads the raw source, not
// a token stream, on purpose: telling a regex from a division needs a full parser, and a
// tokenizer that guesses wrong could be steered into reading a real `import("/…")` as text
// inside a fake string. So any `import` or `export … from` written the way code would run it is
// refused wherever it stands; the word alone in a comment ("we import nothing") still passes.
//
// It finds each `import` / `export` keyword on its own, so nothing a skipped keyword is followed
// by (a fake comment, a fake export clause) can hide a later one, and it reads what follows each
// keyword with a forward scan that never backtracks: the whole check is linear in the code.

const KEYWORD = /\b(?:import|export)\b/g;
const SAME_LINE_SPACE = /[^\S\n\r\u2028\u2029]/;
const SPACE = /\s/;
const LINE_END = /[\n\r\u2028\u2029]/g;
const ASCII_NAME_START = /[A-Za-z_$]/;
const ASCII_NAME_PART = /[A-Za-z0-9_$]/;
const HEX = /[0-9A-Fa-f]/;

/** The word before `import` makes it a property (`kit.import(…)`), never the keyword. */
function isPropertyName(code: string, at: number): boolean {
  // Only spaces on the same line: `// a.` ending a comment line never makes the next line's
  // `import(…)` a property.
  let i = at - 1;
  while (i >= 0 && SAME_LINE_SPACE.test(code[i] ?? "")) i--;
  if (code[i] !== ".") return false;
  // `1.\nimport(…)` is the number `1.` then a new statement; `...import(…)` spreads a call.
  const before = code[i - 1] ?? "";
  return /[A-Za-z_$)\]?]/.test(before) && !(before === "." || /\d/.test(before));
}

/** Non-ASCII that isn't whitespace may be part of a name (`π`), generously. */
const isWideNameChar = (ch: string) => ch.charCodeAt(0) > 0x7f && !SPACE.test(ch);

/** An identifier character glued before `import`/`export` makes it part of another word. A
 * non-ASCII one counts too: `\b` sees `π` as a boundary, and `πimportπimport…` read as one
 * keyword after another would rescan the same long name for each, in quadratic time. */
const gluedBefore = (code: string, at: number) => {
  const ch = code[at - 1] ?? "";
  return /[\w$\\]/.test(ch) || (ch !== "" && isWideNameChar(ch));
};

/**
 * Forward scanning over one code string. Comment ends are remembered, so keywords that share
 * one long comment (`import /* import /* …`) never scan it again: every step stays linear.
 */
class Scanner {
  private blockFrom = -1;
  private blockEnd = -1;
  private lineFrom = -1;
  private lineEnd = -1;

  private readonly code: string;

  constructor(code: string) {
    this.code = code;
  }

  /** Index of the first `*\/` at or after `from`, or the code's length. */
  private blockClose(from: number): number {
    if (from >= this.blockFrom && from <= this.blockEnd) return this.blockEnd;
    const found = this.code.indexOf("*/", from);
    this.blockFrom = from;
    this.blockEnd = found < 0 ? this.code.length : found;
    return this.blockEnd;
  }

  /** Index of the first line terminator at or after `from`, or the code's length. */
  private lineClose(from: number): number {
    if (from >= this.lineFrom && from <= this.lineEnd) return this.lineEnd;
    LINE_END.lastIndex = from;
    const found = LINE_END.exec(this.code);
    this.lineFrom = from;
    this.lineEnd = found ? found.index : this.code.length;
    return this.lineEnd;
  }

  /** Past whitespace and `//…` / `/*…*\/` comments. */
  skipGap(from: number): number {
    const { code } = this;
    let p = from;
    while (p < code.length) {
      const ch = code[p] ?? "";
      if (SPACE.test(ch)) p++;
      else if (ch === "/" && code[p + 1] === "*")
        p = Math.min(code.length, this.blockClose(p + 2) + 2);
      else if (ch === "/" && code[p + 1] === "/") p = this.lineClose(p + 2);
      else break;
    }
    return p;
  }

  /** End of a binding name starting at `from` (letters, digits, `$`, `_`, non-ASCII and
   * `\u0061` / `\u{61}` escapes), or `from` itself when none starts there. */
  nameEnd(from: number): number {
    const { code } = this;
    let p = from;
    while (p < code.length) {
      const ch = code[p] ?? "";
      if (p === from ? ASCII_NAME_START.test(ch) : ASCII_NAME_PART.test(ch)) p++;
      else if (isWideNameChar(ch)) p++;
      else if (ch === "\\") {
        p++;
        if (code[p] === "u") p++;
        if (code[p] === "{") {
          p++;
          while (p < code.length && HEX.test(code[p] ?? "")) p++;
          if (code[p] === "}") p++;
        }
      } else break;
    }
    return p;
  }

  /** Whether `from`, past any gap, starts a name that is (or may be, escaped) `from`. */
  fromAt(at: number): boolean {
    const end = this.nameEnd(at);
    const word = this.code.slice(at, end);
    return word === "from" || (end > at && word.includes("\\"));
  }

  /** Past a quoted string starting at `from` (its quote), ending at its quote or line end. */
  stringEnd(from: number): number {
    const { code } = this;
    const quote = code[from];
    let p = from + 1;
    while (p < code.length) {
      const ch = code[p] ?? "";
      if (ch === quote) return p + 1;
      if (ch === "\\") p += code[p + 1] === "\r" && code[p + 2] === "\n" ? 3 : 2;
      else if (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029") return p;
      else p++;
    }
    return p;
  }
}

/** `import` written as code: `import(…)`, `import.meta`, `import "x"`, `import {…}`,
 * `import * as`, `import x from`, `import x, {…}`, `import defer * as`, `import source x from`. */
function importForm(scan: Scanner, code: string, after: number): boolean {
  const p = scan.skipGap(after);
  const ch = code[p] ?? "";
  if (ch === "") return false;
  // `\` starts an escaped name (`import \u{61} from …`), never prose.
  if ("(.\"'*{\\".includes(ch)) return true;
  const end = scan.nameEnd(p);
  if (end === p) return false;
  // A name follows: an import binds it only when `,`, `*`, `from` or a second name and `from`
  // comes next; the prose of a comment ("we import nothing here") passes.
  const q = scan.skipGap(end);
  const next = code[q] ?? "";
  if (next === "," || next === "*") return true;
  if (scan.fromAt(q)) return true;
  const end2 = scan.nameEnd(q);
  if (end2 === q) return false;
  return scan.fromAt(scan.skipGap(end2));
}

/** `export` written as a re-export: `export * …` or `export { … } from`. The clause never runs
 * past a `;`, `{`, `(`, `)` or `=` outside its comments and string names. */
function exportForm(scan: Scanner, code: string, after: number): boolean {
  let p = scan.skipGap(after);
  if (code[p] === "*") return true;
  if (code[p] !== "{") return false;
  p++;
  while (p < code.length) {
    p = scan.skipGap(p);
    const ch = code[p] ?? "";
    if (ch === "}") return scan.fromAt(scan.skipGap(p + 1));
    if (ch === '"' || ch === "'") p = scan.stringEnd(p);
    else if (ch === ",") p++;
    else {
      const end = scan.nameEnd(p);
      if (end === p) return false;
      p = end;
    }
  }
  return false;
}

/** 1-based line of the first import (static, dynamic, `import.*` or `export … from`), if any. */
export function motionImportLine(code: string): number | undefined {
  const scan = new Scanner(code);
  KEYWORD.lastIndex = 0;
  for (let match = KEYWORD.exec(code); match; match = KEYWORD.exec(code)) {
    const at = match.index;
    if (gluedBefore(code, at) || isPropertyName(code, at)) continue;
    const after = at + match[0].length;
    const refused =
      match[0] === "import" ? importForm(scan, code, after) : exportForm(scan, code, after);
    if (refused) return code.slice(0, at).split("\n").length;
  }
  return undefined;
}

/** The problem to report for a motion that imports, or undefined for a self-contained one. */
export function motionImportProblem(code: string): string | undefined {
  const line = motionImportLine(code);
  return line === undefined
    ? undefined
    : `code: line ${line} imports another module. A motion is one self-contained module: inline what it needs (no import, import() or export … from).`;
}
