// Safe inline SVG for `vector` layers: strict ASCII-whitespace parser into an allowlisted AST,
// canonical re-serialization (raw input is never emitted), post-resolution paint/URL checking
// against IDs declared in the same vector, and collision-free per-layer ID scoping.
import type { Resolver } from "./tokens.js";

const maxSvgChars = 16_000;

const allowedTags = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "g",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
]);

const allowedAttrs = new Set([
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "width",
  "height",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "stroke-opacity",
  "opacity",
  "transform",
  "id",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform",
  "spreadMethod",
  "clip-path",
  "clip-rule",
  "vector-effect",
]);

const refAttrs = new Set(["fill", "stroke", "clip-path"]);
const localId = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const forbiddenValue = /(?:javascript|vbscript|data|http|https):|\/\/|expression\s*\(|[<>\\&]/i;

/** Rejects XML 1.0 forbidden control characters (0x00–0x08, 0x0B, 0x0C, 0x0E–0x1F, 0x7F). */
function hasXmlControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    )
      return true;
  }
  return false;
}
const tokenPattern = /\{([a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*)\}/gi;
const isAsciiSpace = (ch: string | undefined) =>
  ch === " " || ch === "\t" || ch === "\n" || ch === "\r";

type VNode = {
  readonly tag: string;
  readonly attrs: [string, string][];
  readonly children: VNode[];
};

/** Four finite numbers "x y w h" with positive width and height. */
export function validateViewBox(value: unknown): string | undefined {
  if (typeof value !== "string") return 'is "x y w h" (four numbers, like "0 0 240 48")';
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4) return 'is "x y w h" (four numbers, like "0 0 240 48")';
  const nums = parts.map(Number);
  if (!nums.every((n) => Number.isFinite(n)) || (nums[2] ?? 0) <= 0 || (nums[3] ?? 0) <= 0)
    return 'is "x y w h" with positive width and height';
  return undefined;
}

function checkAttrValue(
  name: string,
  value: string,
  declaredIds?: ReadonlySet<string>,
): string | undefined {
  if (forbiddenValue.test(value) || hasXmlControl(value))
    return `attribute ${name} contains a disallowed value`;
  if (name === "id" && !localId.test(value))
    return `id "${value}" must use letters, digits, - or _`;
  const hasUrl = /url\s*\(/i.test(value);
  if (hasUrl && !refAttrs.has(name)) return `attribute ${name} cannot use url(…)`;
  if (hasUrl) {
    // Only exact `url(#localId)` (with optional ASCII spaces/quotes) is permitted.
    const match = /^\s*url\(\s*(['"]?)#([A-Za-z_][A-Za-z0-9_-]{0,63})\1\s*\)\s*$/i.exec(value);
    if (!match) return `attribute ${name} may only reference a local #id in url(…)`;
    const target = match[2] ?? "";
    if (declaredIds && !declaredIds.has(target))
      return `attribute ${name} references unknown #${target}`;
  }
  return undefined;
}

type ParseResult =
  | { readonly ok: true; readonly nodes: readonly VNode[]; readonly ids: ReadonlySet<string> }
  | { readonly ok: false; readonly error: string };

function parseVectorSvg(value: unknown): ParseResult {
  if (typeof value !== "string" || !value.trim())
    return { ok: false, error: "is safe SVG shapes (<path>, <circle>, <rect>, gradients…)" };
  if (value.length > maxSvgChars)
    return { ok: false, error: `must be at most ${maxSvgChars} characters` };
  if (value.includes("<!") || value.includes("<?"))
    return { ok: false, error: "cannot contain comments, declarations or processing instructions" };

  const root: VNode[] = [];
  const stack: VNode[] = [];
  const ids = new Set<string>();
  let i = 0;
  const n = value.length;

  while (i < n) {
    while (i < n && isAsciiSpace(value[i])) i++;
    if (i >= n) break;
    if (value[i] !== "<")
      return { ok: false, error: "may only contain SVG shape elements (no loose text)" };
    i++;

    // Closing tag </name>
    if (value[i] === "/") {
      i++;
      const start = i;
      while (i < n && /[A-Za-z0-9]/.test(value[i] ?? "")) i++;
      const tag = value.slice(start, i);
      while (i < n && isAsciiSpace(value[i])) i++;
      if (value[i] !== ">") return { ok: false, error: `unclosed </${tag}> tag` };
      i++;
      const open = stack.pop();
      if (!open || open.tag !== tag)
        return {
          ok: false,
          error: open ? `expected </${open.tag}> before </${tag}>` : `unexpected </${tag}>`,
        };
      continue;
    }

    // Opening or self-closing tag
    const start = i;
    while (i < n && /[A-Za-z0-9]/.test(value[i] ?? "")) i++;
    const tag = value.slice(start, i);
    if (!allowedTags.has(tag))
      return {
        ok: false,
        error: `<${tag || "?"}> isn't an allowed vector element (use path, circle, rect, ellipse, line, polyline, polygon, g, defs, linearGradient, radialGradient, stop, clipPath)`,
      };

    const attrs: [string, string][] = [];
    const seen = new Set<string>();
    let selfClosing = false;
    let closed = false;
    while (i < n) {
      while (i < n && isAsciiSpace(value[i])) i++;
      if (value[i] === ">") {
        i++;
        closed = true;
        break;
      }
      if (value[i] === "/" && value[i + 1] === ">") {
        selfClosing = true;
        closed = true;
        i += 2;
        break;
      }
      const attrStart = i;
      while (i < n && /[A-Za-z0-9_-]/.test(value[i] ?? "")) i++;
      const attr = value.slice(attrStart, i);
      if (!attr || !allowedAttrs.has(attr))
        return { ok: false, error: `attribute ${attr || "?"} isn't allowed on <${tag}>` };
      if (seen.has(attr)) return { ok: false, error: `duplicate attribute ${attr} on <${tag}>` };
      seen.add(attr);
      while (i < n && isAsciiSpace(value[i])) i++;
      if (value[i] !== "=")
        return { ok: false, error: `attribute ${attr} on <${tag}> must have a quoted value` };
      i++;
      while (i < n && isAsciiSpace(value[i])) i++;
      const quote = value[i];
      if (quote !== '"' && quote !== "'")
        return { ok: false, error: `attribute ${attr} on <${tag}> must be quoted` };
      i++;
      const valStart = i;
      while (i < n && value[i] !== quote) i++;
      if (i >= n) return { ok: false, error: `unclosed quote on ${attr} in <${tag}>` };
      const attrVal = value.slice(valStart, i);
      i++;
      // Require ASCII whitespace or tag end after closing quote (matches HTML/XML tokenization).
      if (i < n && !isAsciiSpace(value[i]) && value[i] !== ">" && value[i] !== "/")
        return { ok: false, error: `missing space after ${attr} on <${tag}>` };
      const bad = checkAttrValue(attr, attrVal);
      if (bad) return { ok: false, error: bad };
      if (attr === "id") ids.add(attrVal);
      attrs.push([attr, attrVal]);
    }
    if (!closed) return { ok: false, error: `unclosed <${tag}> tag` };
    const node: VNode = { tag, attrs, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else root.push(node);
    if (!selfClosing) stack.push(node);
  }

  if (!root.length) return { ok: false, error: "must contain at least one SVG shape element" };
  if (stack.length)
    return { ok: false, error: `unclosed <${stack[stack.length - 1]?.tag}> element` };
  // Second pass: verify every url(#id) points to an ID declared inside this vector.
  const checkRefs = (nodes: readonly VNode[]): string | undefined => {
    for (const node of nodes) {
      for (const [name, attrVal] of node.attrs) {
        const bad = checkAttrValue(name, attrVal, ids);
        if (bad) return bad;
      }
      const nested = checkRefs(node.children);
      if (nested) return nested;
    }
  };
  const refErr = checkRefs(root);
  if (refErr) return { ok: false, error: refErr };
  return { ok: true, nodes: root, ids };
}

/** Validates inner SVG markup against the safe vector allowlist; undefined when safe. */
export function validateVectorSvg(value: unknown): string | undefined {
  const parsed = parseVectorSvg(value);
  return parsed.ok ? undefined : parsed.error;
}

const escapeAttr = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** Lossless collision-free prefix encoding (`card/icon` vs `cardicon` stay distinct). */
const safePrefix = (scopeKey: string) =>
  `v-${scopeKey.replace(/[^A-Za-z0-9]/g, (ch) => `_${ch.charCodeAt(0).toString(16)}_`)}-`;

/** Safe rendered SVG markup: parsed into AST, tokens resolved & re-validated, IDs scoped, serialized. */
export function renderVectorSvg(svg: string, resolve: Resolver, scopeKey: string): string {
  const parsed = parseVectorSvg(svg);
  if (!parsed.ok) return "";
  const prefix = safePrefix(scopeKey);
  const { ids } = parsed;

  const resolveAttr = (name: string, raw: string): string | undefined => {
    if (name === "id") return `${prefix}${raw}`;
    const resolved = raw.replace(tokenPattern, (whole) => {
      const value = resolve.value(whole);
      return typeof value === "string" || typeof value === "number" ? String(value) : whole;
    });
    if (checkAttrValue(name, resolved, ids)) return undefined;
    const urlMatch = /^\s*url\(\s*(['"]?)#([A-Za-z_][A-Za-z0-9_-]{0,63})\1\s*\)\s*$/i.exec(
      resolved,
    );
    if (urlMatch) return `url(#${prefix}${urlMatch[2]})`;
    return resolved;
  };

  const serialize = (nodes: readonly VNode[]): string =>
    nodes
      .map((node) => {
        const attrs = node.attrs
          .map(([name, raw]) => {
            const next = resolveAttr(name, raw);
            return next === undefined ? "" : ` ${name}="${escapeAttr(next)}"`;
          })
          .join("");
        return node.children.length
          ? `<${node.tag}${attrs}>${serialize(node.children)}</${node.tag}>`
          : `<${node.tag}${attrs}/>`;
      })
      .join("");

  return serialize(parsed.nodes);
}

export function vectorAspectRatio(fit: unknown): string {
  if (fit === "cover") return "xMidYMid slice";
  if (fit === "fill") return "none";
  return "xMidYMid meet";
}

const maxSvgFileBytes = 256 * 1024;
const svgRootAttrs = new Set([
  "xmlns",
  "viewBox",
  "width",
  "height",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "preserveAspectRatio",
]);

function parsePositivePx(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const match = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i.exec(raw);
  if (!match) return undefined;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 && num <= 16384 ? Math.round(num) : undefined;
}

/**
 * Validates and canonically re-serializes a standalone `.svg` file using the strict allowlisted
 * vector AST. Returns canonical UTF-8 bytes and dimensions, or undefined to refuse the upload.
 * Idempotent: feeding its output back in produces identical bytes.
 */
export function sanitizeSvgFile(
  bytes: Uint8Array,
): { readonly bytes: Uint8Array; readonly w: number; readonly h: number } | undefined {
  if (!bytes.length || bytes.length > maxSvgFileBytes) return undefined;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  if (hasXmlControl(text)) return undefined;
  const trimmed = text.trim();
  if (!trimmed.startsWith("<svg") || !trimmed.endsWith("</svg>")) return undefined;
  if (trimmed.includes("<!") || trimmed.includes("<?")) return undefined;

  let i = 4;
  if (i < trimmed.length && !isAsciiSpace(trimmed[i]) && trimmed[i] !== ">") return undefined;
  const rootAttrs = new Map<string, string>();
  let openEnd = -1;
  while (i < trimmed.length) {
    while (i < trimmed.length && isAsciiSpace(trimmed[i])) i++;
    if (trimmed[i] === ">") {
      openEnd = i;
      break;
    }
    const attrStart = i;
    while (i < trimmed.length && /[A-Za-z0-9_-]/.test(trimmed[i] ?? "")) i++;
    const attr = trimmed.slice(attrStart, i);
    if (!attr || !svgRootAttrs.has(attr) || rootAttrs.has(attr)) return undefined;
    while (i < trimmed.length && isAsciiSpace(trimmed[i])) i++;
    if (trimmed[i] !== "=") return undefined;
    i++;
    while (i < trimmed.length && isAsciiSpace(trimmed[i])) i++;
    const quote = trimmed[i];
    if (quote !== '"' && quote !== "'") return undefined;
    i++;
    const valStart = i;
    while (i < trimmed.length && trimmed[i] !== quote) i++;
    if (i >= trimmed.length) return undefined;
    const val = trimmed.slice(valStart, i);
    i++;
    if (i < trimmed.length && !isAsciiSpace(trimmed[i]) && trimmed[i] !== ">") return undefined;
    if (attr === "xmlns") {
      if (val !== "http://www.w3.org/2000/svg") return undefined;
    } else if (attr === "viewBox") {
      if (validateViewBox(val)) return undefined;
    } else if (attr === "preserveAspectRatio") {
      if (!/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?)$/.test(val))
        return undefined;
    } else if (checkAttrValue(attr, val)) {
      return undefined;
    }
    rootAttrs.set(attr, val);
  }
  if (openEnd < 0) return undefined;

  const inner = trimmed.slice(openEnd + 1, trimmed.length - 6);
  const parsed = parseVectorSvg(inner);
  if (!parsed.ok) return undefined;
  // Static SVG assets must not carry unresolved template tokens, quotes or disallowed URLs.
  const normalizeStaticAttr = (name: string, val: string): string | undefined => {
    if (checkAttrValue(name, val, parsed.ids)) return undefined;
    const urlMatch = /^\s*url\(\s*(['"]?)#([A-Za-z_][A-Za-z0-9_-]{0,63})\1\s*\)\s*$/i.exec(val);
    if (urlMatch) return `url(#${urlMatch[2]})`;
    if (val.includes('"') || val.includes("'")) return undefined;
    return val;
  };
  const serializeStatic = (nodes: readonly VNode[]): string | undefined => {
    let out = "";
    for (const node of nodes) {
      let attrs = "";
      for (const [name, raw] of node.attrs) {
        const val = normalizeStaticAttr(name, raw);
        if (val === undefined) return undefined;
        attrs += ` ${name}="${escapeAttr(val)}"`;
      }
      if (node.children.length) {
        const kids = serializeStatic(node.children);
        if (kids === undefined) return undefined;
        out += `<${node.tag}${attrs}>${kids}</${node.tag}>`;
      } else out += `<${node.tag}${attrs}/>`;
    }
    return out;
  };
  const body = serializeStatic(parsed.nodes);
  if (!body) return undefined;

  const vb = rootAttrs.get("viewBox");
  const vbNums = vb
    ? vb
        .trim()
        .split(/[\s,]+/)
        .map(Number)
    : undefined;
  const w = parsePositivePx(rootAttrs.get("width")) ?? (vbNums ? Math.round(vbNums[2] ?? 0) : 0);
  const h = parsePositivePx(rootAttrs.get("height")) ?? (vbNums ? Math.round(vbNums[3] ?? 0) : 0);
  if (w < 1 || h < 1 || w > 16384 || h > 16384) return undefined;
  const canonicalViewBox = vb ?? `0 0 ${w} ${h}`;
  const extras = [
    "fill",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "preserveAspectRatio",
  ]
    .filter((k) => rootAttrs.has(k))
    .map((k) => ` ${k}="${escapeAttr(rootAttrs.get(k) ?? "")}"`)
    .join("");
  const canonical = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeAttr(canonicalViewBox)}" width="${w}" height="${h}"${extras}>${body}</svg>`;
  return { bytes: new TextEncoder().encode(canonical), w, h };
}
