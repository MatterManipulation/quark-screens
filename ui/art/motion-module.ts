// Hands a motion module's default export to the worker runtime: rewrites a top-level
// `export default …` or `export { mount as default }` into a call, keeping every line in place.

const isIdentStart = (ch: string) => /[A-Za-z_$]/.test(ch);
const isIdentPart = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

const REGEX_PREV_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "else",
  "do",
]);

const CONTROL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

/**
 * Rewrite a top-level `export default` or `export { mount as default }` in a motion ES module
 * so the worker module hands the default export straight to its runtime (`__screensRuntime(…)`),
 * with no `eval` or `new Function`.
 * Preserves exact line numbers of the original user source.
 */
export function rewriteMotionModule(code: string): {
  readonly code: string;
  readonly hasDefault: boolean;
} {
  const len = code.length;
  let i = 0;
  let braceDepth = 0;
  const templateBraceStack: number[] = [];
  const parenKeywords: string[] = [];
  let prevTokenKind: "ident" | "number" | "close" | "other" = "other";
  let prevKeyword = "";

  const skipWsAndComments = (pos: number): number => {
    let p = pos;
    while (p < len) {
      const ch = code[p] ?? "";
      if (/\s/.test(ch)) {
        p++;
      } else if (ch === "/" && code[p + 1] === "/") {
        p += 2;
        while (p < len && code[p] !== "\n") p++;
      } else if (ch === "/" && code[p + 1] === "*") {
        p += 2;
        while (p + 1 < len && !(code[p] === "*" && code[p + 1] === "/")) p++;
        p = Math.min(len, p + 2);
      } else {
        break;
      }
    }
    return p;
  };

  const readIdent = (pos: number): { readonly word: string; readonly end: number } => {
    let end = pos;
    while (end < len && isIdentPart(code[end] ?? "")) end++;
    return { word: code.slice(pos, end), end };
  };

  while (i < len) {
    const ch = code[i] ?? "";

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Line comment
    if (ch === "/" && code[i + 1] === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i++;
      continue;
    }

    // Block comment
    if (ch === "/" && code[i + 1] === "*") {
      i += 2;
      while (i + 1 < len && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i = Math.min(len, i + 2);
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < len) {
        if (code[i] === "\\") {
          i += 2;
        } else if (code[i] === quote) {
          i++;
          break;
        } else {
          i++;
        }
      }
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    // Template literal start or continuation
    if (ch === "`") {
      i++;
      while (i < len) {
        if (code[i] === "\\") {
          i += 2;
        } else if (code[i] === "$" && code[i + 1] === "{") {
          templateBraceStack.push(braceDepth);
          braceDepth++;
          i += 2;
          prevTokenKind = "other";
          prevKeyword = "";
          break;
        } else if (code[i] === "`") {
          i++;
          prevTokenKind = "close";
          prevKeyword = "";
          break;
        } else {
          i++;
        }
      }
      continue;
    }

    // Regex literal heuristic (handles operators, keywords, and `if (...) /regex/`)
    if (
      ch === "/" &&
      (prevTokenKind === "other" ||
        (prevTokenKind === "ident" && REGEX_PREV_KEYWORDS.has(prevKeyword)))
    ) {
      i++;
      let inClass = false;
      while (i < len) {
        const c = code[i] ?? "";
        if (c === "\\") {
          i += 2;
        } else if (c === "[") {
          inClass = true;
          i++;
        } else if (c === "]") {
          inClass = false;
          i++;
        } else if (c === "/" && !inClass) {
          i++;
          while (i < len && /[a-z]/i.test(code[i] ?? "")) i++;
          break;
        } else if (c === "\n") {
          break;
        } else {
          i++;
        }
      }
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    if (ch === "(") {
      parenKeywords.push(prevTokenKind === "ident" ? prevKeyword : "");
      i++;
      prevTokenKind = "other";
      prevKeyword = "";
      continue;
    }

    if (ch === ")") {
      const opener = parenKeywords.pop() ?? "";
      i++;
      // After `if (...)`, `while (...)`, `for (...)`, `with (...)`, a `/` begins a regex literal.
      prevTokenKind = CONTROL_PAREN_KEYWORDS.has(opener) ? "other" : "close";
      prevKeyword = "";
      continue;
    }

    if (ch === "{") {
      braceDepth++;
      i++;
      prevTokenKind = "other";
      prevKeyword = "";
      continue;
    }

    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      if (
        templateBraceStack.length > 0 &&
        templateBraceStack[templateBraceStack.length - 1] === braceDepth
      ) {
        templateBraceStack.pop();
        i++;
        // Resume scanning the outer template literal
        while (i < len) {
          if (code[i] === "\\") {
            i += 2;
          } else if (code[i] === "$" && code[i + 1] === "{") {
            templateBraceStack.push(braceDepth);
            braceDepth++;
            i += 2;
            prevTokenKind = "other";
            prevKeyword = "";
            break;
          } else if (code[i] === "`") {
            i++;
            prevTokenKind = "close";
            prevKeyword = "";
            break;
          } else {
            i++;
          }
        }
        continue;
      }
      i++;
      prevTokenKind = "close";
      prevKeyword = "";
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      const { word, end } = readIdent(i);
      if (braceDepth === 0 && word === "export") {
        const nextPos = skipWsAndComments(end);
        // Case A: `export { mount as default }` or `export { a, mount as default, b as c }`
        if (code[nextPos] === "{") {
          const closePos = code.indexOf("}", nextPos + 1);
          if (closePos > nextPos) {
            const afterClose = skipWsAndComments(closePos + 1);
            const isReExport =
              afterClose < len &&
              isIdentStart(code[afterClose] ?? "") &&
              readIdent(afterClose).word === "from";
            if (!isReExport) {
              const inside = code.slice(nextPos + 1, closePos);
              const items = inside
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              let defaultLocal: string | undefined;
              const kept: string[] = [];
              for (const item of items) {
                const asMatch =
                  /^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(item);
                if (asMatch) {
                  const local = asMatch[1] ?? "";
                  const exported = asMatch[2] ?? local;
                  if (exported === "default") {
                    defaultLocal = local;
                    continue;
                  }
                }
                kept.push(item);
              }
              if (defaultLocal) {
                const stmtEnd = code[afterClose] === ";" ? afterClose + 1 : closePos + 1;
                // Preserve original newline count inside the replaced export statement so line numbers never shift.
                const nlCount = (code.slice(start, stmtEnd).match(/\n/g) ?? []).length;
                const nlPad = "\n".repeat(nlCount);
                const replacement =
                  kept.length > 0 ? `export { ${kept.join(", ")} };${nlPad}` : `;${nlPad}`;
                const rewritten =
                  code.slice(0, start) +
                  replacement +
                  code.slice(stmtEnd) +
                  `\n;__screensRuntime(${defaultLocal});`;
                return { code: rewritten, hasDefault: true };
              }
            }
          }
        }
        // Case B: `export default ...`
        if (nextPos < len && isIdentStart(code[nextPos] ?? "")) {
          const next = readIdent(nextPos);
          if (next.word === "default") {
            const afterDefault = skipWsAndComments(next.end);
            const maybeDecl =
              afterDefault < len && isIdentStart(code[afterDefault] ?? "")
                ? readIdent(afterDefault)
                : undefined;
            let namedDecl: string | undefined;
            if (maybeDecl?.word === "function" || maybeDecl?.word === "class") {
              const afterKw = skipWsAndComments(maybeDecl.end);
              const afterStar = code[afterKw] === "*" ? skipWsAndComments(afterKw + 1) : afterKw;
              if (afterStar < len && isIdentStart(code[afterStar] ?? "")) {
                const nameTok = readIdent(afterStar);
                if (nameTok.word !== "extends") namedDecl = nameTok.word;
              }
            } else if (maybeDecl?.word === "async") {
              const afterAsync = skipWsAndComments(maybeDecl.end);
              if (afterAsync < len && isIdentStart(code[afterAsync] ?? "")) {
                const fnTok = readIdent(afterAsync);
                if (fnTok.word === "function") {
                  const afterFn = skipWsAndComments(fnTok.end);
                  const afterStar =
                    code[afterFn] === "*" ? skipWsAndComments(afterFn + 1) : afterFn;
                  if (afterStar < len && isIdentStart(code[afterStar] ?? "")) {
                    namedDecl = readIdent(afterStar).word;
                  }
                }
              }
            }
            const prefixNewlines = (code.slice(start, afterDefault).match(/\n/g) ?? []).length;
            const nlPad = "\n".repeat(prefixNewlines);
            if (namedDecl) {
              const rewritten =
                code.slice(0, start) +
                nlPad +
                code.slice(afterDefault) +
                `\n;__screensRuntime(${namedDecl});`;
              return { code: rewritten, hasDefault: true };
            }
            const rewritten =
              code.slice(0, start) +
              "const __screensDefaultMount = " +
              nlPad +
              code.slice(afterDefault) +
              "\n;__screensRuntime(__screensDefaultMount);";
            return { code: rewritten, hasDefault: true };
          }
        }
      }
      i = end;
      prevTokenKind = "ident";
      prevKeyword = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      while (i < len && /[0-9a-fA-FxXoObB._]/.test(code[i] ?? "")) i++;
      prevTokenKind = "number";
      prevKeyword = "";
      continue;
    }

    prevTokenKind = ch === "]" ? "close" : "other";
    prevKeyword = "";
    i++;
  }

  return { code, hasDefault: false };
}
