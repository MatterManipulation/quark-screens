// Live motion modules (WebGL2 / Canvas ES modules): limits, validation, pure token/param
// resolvers, deterministic code hashing for still cache keys, and edit ops.
import { type Problem, record } from "./check-context.js";
import { fields } from "./fields.js";
import { motionImportProblem } from "./motion-imports.js";
import { stateTree } from "./states.js";
import type { Resolver } from "./tokens.js";
import {
  type DesignFile,
  limits,
  type Motion,
  type MotionParam,
  type MotionParamValue,
  type Node,
  type Tokens,
} from "./types.js";

export const motionLimits = {
  count: limits.motions,
  codeBytes: limits.motionCodeBytes,
  minFps: 1,
  maxFps: 60,
  defaultFps: 30,
  maxParams: 32,
  maxOptions: 24,
  maxTokens: 64,
  maxStillAt: 3600,
} as const;

export const motionIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Local motion ID (`nucleus`) or library-qualified ID (`matter.nucleus`). */
export const motionRefPattern =
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}(?:\.[A-Za-z0-9][A-Za-z0-9_-]{0,63})?$/;
export const motionParamNamePattern = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const motionParamKinds = ["choice", "number", "toggle"] as const;
const motionKeys = new Set(["name", "code", "fps", "stillAt", "tokens", "params"]);
const tokenNameRe = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*$/i;

const encoder = new TextEncoder();

export function isValidMotionId(id: string): boolean {
  return motionIdPattern.test(id);
}

export function isValidMotionRef(id: string): boolean {
  return motionRefPattern.test(id);
}

export function motionCodeBytes(code: string): number {
  return encoder.encode(code).byteLength;
}

const isFiniteNum = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function checkMotionParam(
  name: string,
  param: unknown,
  at: string,
  report: (at: string, message: string) => void,
): void {
  const where = `${at}/params/${name}`;
  if (!motionParamNamePattern.test(name)) {
    report(where, "Name a motion param with a letter, then up to 39 letters, digits, - or _.");
    return;
  }
  if (!record(param) || !(motionParamKinds as readonly unknown[]).includes(param.kind)) {
    report(where, "kind: use choice, number or toggle.");
    return;
  }
  if (param.kind === "choice") {
    const options = param.options;
    if (
      !Array.isArray(options) ||
      options.length === 0 ||
      options.length > motionLimits.maxOptions ||
      new Set(options).size !== options.length ||
      !options.every((opt) => typeof opt === "string" && opt.length > 0 && opt.length <= 64)
    ) {
      report(where, `options: give 1 to ${motionLimits.maxOptions} unique option strings.`);
      return;
    }
    if (typeof param.default !== "string" || !options.includes(param.default))
      report(where, `default: use one of ${options.join(", ")}.`);
    return;
  }
  if (param.kind === "number") {
    if (!isFiniteNum(param.min) || !isFiniteNum(param.max) || param.min > param.max) {
      report(where, "min/max: give finite numbers with min <= max.");
      return;
    }
    if (param.step !== undefined && (!isFiniteNum(param.step) || param.step <= 0))
      report(where, "step: give a positive finite number.");
    if (!isFiniteNum(param.default) || param.default < param.min || param.default > param.max)
      report(where, `default: give a finite number between ${param.min} and ${param.max}.`);
    return;
  }
  if (typeof param.default !== "boolean") report(where, "default: give true or false.");
}

export function checkMotion(
  id: string,
  value: unknown,
  report: (at: string, message: string) => void,
  tokens?: Tokens,
): void {
  const at = `motions/${id}`;
  if (!isValidMotionId(id)) {
    report(at, "id: use 1 to 64 letters, digits, - or _, starting with a letter or digit.");
    return;
  }
  if (!record(value)) {
    report(at, "Give { name, code, fps?, stillAt?, tokens?, params? }.");
    return;
  }
  const extra = Object.keys(value).find((key) => !motionKeys.has(key));
  if (extra) report(at, `${extra} isn't part of a motion.`);
  if (typeof value.name !== "string" || !value.name.trim() || [...value.name].length > limits.name)
    report(at, `name: give a motion name of up to ${limits.name} characters.`);
  if (typeof value.code !== "string" || !value.code.trim()) {
    report(at, "code: give non-empty ES module source code.");
  } else if (motionCodeBytes(value.code) > motionLimits.codeBytes) {
    report(at, `code: motion source may be at most ${motionLimits.codeBytes} UTF-8 bytes (64 KB).`);
  } else {
    const imports = motionImportProblem(value.code);
    if (imports) report(at, imports);
  }
  if (value.fps !== undefined) {
    if (
      typeof value.fps !== "number" ||
      !Number.isInteger(value.fps) ||
      value.fps < motionLimits.minFps ||
      value.fps > motionLimits.maxFps
    )
      report(at, `fps: give an integer from ${motionLimits.minFps} to ${motionLimits.maxFps}.`);
  }
  if (value.stillAt !== undefined) {
    if (!isFiniteNum(value.stillAt) || value.stillAt < 0 || value.stillAt > motionLimits.maxStillAt)
      report(at, `stillAt: give a finite number from 0 to ${motionLimits.maxStillAt} seconds.`);
  }
  if (value.tokens !== undefined) {
    if (
      !Array.isArray(value.tokens) ||
      value.tokens.length > motionLimits.maxTokens ||
      new Set(value.tokens).size !== value.tokens.length ||
      !value.tokens.every((t) => typeof t === "string" && tokenNameRe.test(t))
    ) {
      report(at, `tokens: give up to ${motionLimits.maxTokens} unique token names.`);
    } else if (tokens) {
      for (const name of value.tokens as string[]) {
        if (!Object.hasOwn(tokens.set, name))
          report(at, `tokens: token {${name}} isn't in the file.`);
      }
    }
  }
  if (value.params !== undefined) {
    if (!record(value.params) || Object.keys(value.params).length > motionLimits.maxParams) {
      report(at, `params: give up to ${motionLimits.maxParams} parameter definitions by name.`);
    } else {
      for (const [name, param] of Object.entries(value.params))
        checkMotionParam(name, param, at, report);
    }
  }
}

export function checkMotionsInto(
  value: unknown,
  report: (at: string, message: string) => void,
  tokens?: Tokens,
): void {
  if (value === undefined) return;
  if (!record(value)) {
    report("motions", "motions: give { id: motion }.");
    return;
  }
  const entries = Object.entries(value);
  if (entries.length > motionLimits.count)
    report("motions", `A file holds up to ${motionLimits.count} motions.`);
  for (const [id, motion] of entries) checkMotion(id, motion, report, tokens);
}

/** Validate `doc.motions` as a standalone check; returns all problems found. */
export function checkMotions(doc: {
  readonly motions?: unknown;
  readonly tokens?: Tokens;
}): readonly Problem[] {
  const problems: Problem[] = [];
  checkMotionsInto(
    doc.motions,
    (at, message) => {
      problems.push({ at, message });
    },
    doc.tokens,
  );
  return problems;
}

/** Validate a canvas layer's `params` override object against a motion's declared `params`. */
export function motionParamsProblems(
  motion: Pick<Motion, "params">,
  nodeParams: Readonly<Record<string, unknown>>,
): readonly string[] {
  const declared = motion.params;
  if (!record(declared)) return [];
  const problems: string[] = [];
  const known = Object.keys(declared);
  for (const [key, value] of Object.entries(nodeParams)) {
    const spec = declared[key];
    if (!record(spec)) {
      problems.push(
        `params.${key}: isn't a declared param of this motion${known.length ? ` (${known.join(", ")})` : ""}.`,
      );
      continue;
    }
    if (spec.kind === "choice") {
      const options = Array.isArray(spec.options) ? spec.options : [];
      if (typeof value !== "string" || !options.includes(value))
        problems.push(
          options.length
            ? `params.${key}: use one of ${options.join(", ")}.`
            : `params.${key}: choice param has no valid options.`,
        );
    } else if (spec.kind === "number") {
      const min = isFiniteNum(spec.min) ? spec.min : Number.NaN;
      const max = isFiniteNum(spec.max) ? spec.max : Number.NaN;
      if (
        !isFiniteNum(value) ||
        !isFiniteNum(min) ||
        !isFiniteNum(max) ||
        value < min ||
        value > max
      )
        problems.push(
          `params.${key}: give a number from ${String(spec.min)} to ${String(spec.max)}.`,
        );
    } else if (spec.kind === "toggle") {
      if (typeof value !== "boolean") problems.push(`params.${key}: give true or false.`);
    }
  }
  return problems;
}

/** Resolve a motion's declared `tokens` for the current mode via `resolve`. */
export function resolveMotionTokens(
  motion: Pick<Motion, "tokens">,
  resolve: Pick<Resolver, "value">,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of motion.tokens ?? []) {
    const resolved = resolve.value(`{${name}}`);
    if (typeof resolved === "string" && !resolved.startsWith("{")) out[name] = resolved;
    else if (typeof resolved === "number" && Number.isFinite(resolved))
      out[name] = String(resolved);
  }
  return out;
}

/** Merge a motion's parameter defaults with validated node-level overrides. */
export function resolveMotionParams(
  motion: Pick<Motion, "params">,
  nodeParams?: Readonly<Record<string, unknown>>,
): Record<string, MotionParamValue> {
  const out: Record<string, MotionParamValue> = {};
  const declared = motion.params;
  if (!declared) {
    for (const [key, value] of Object.entries(nodeParams ?? {})) {
      if (
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
      )
        out[key] = value;
    }
    return out;
  }
  for (const [key, spec] of Object.entries(declared)) {
    if (!record(spec)) continue;
    const raw = nodeParams?.[key];
    if (spec.kind === "choice") {
      const options = Array.isArray(spec.options) ? spec.options : [];
      const fallback = typeof spec.default === "string" ? spec.default : (options[0] ?? "");
      out[key] = typeof raw === "string" && options.includes(raw) ? raw : fallback;
    } else if (spec.kind === "number") {
      const min = isFiniteNum(spec.min) ? spec.min : -Infinity;
      const max = isFiniteNum(spec.max) ? spec.max : Infinity;
      const fallback = isFiniteNum(spec.default) ? spec.default : 0;
      out[key] = isFiniteNum(raw) ? Math.min(max, Math.max(min, raw)) : fallback;
    } else if (spec.kind === "toggle") {
      out[key] = typeof raw === "boolean" ? raw : Boolean(spec.default);
    }
  }
  return out;
}

/** Fast deterministic 64-bit FNV-1a hex hash of motion code for still cache keys. */
export function hashMotionCode(code: string): string {
  // Two independent 32-bit FNV-1a lanes (forward + salted) -> 16 hex chars, zero deps.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i);
    h1 ^= c & 0xff;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c >>> 8) ^ (c & 0xff) ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  // Final avalanche mix
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;
  h2 ^= h2 >>> 16;
  h2 = Math.imul(h2, 0xc2b2ae35);
  h2 ^= h2 >>> 13;
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/** The CSS loops `motion` names on a layer that isn't a canvas; never a motion ID. */
export const cssMotions: ReadonlySet<unknown> = new Set(
  (fields.motion as { readonly values?: readonly string[] }).values ?? [],
);

/**
 * The motion ID a state change or an instance's override sets, if any (the layer's type isn't
 * known there, so a CSS loop's name is never taken for a motion).
 */
function setMotion(change: unknown, into: Set<string>): void {
  if (typeof change !== "object" || change === null) return;
  const motion = (change as Record<string, unknown>).motion;
  if (typeof motion === "string" && !cssMotions.has(motion)) into.add(motion);
}

/**
 * Every motion ID referenced anywhere in `value` (trees, deltas, components): by a `canvas`
 * layer, a state or variant change that sets `motion`, or an instance's override.
 */
export function usedMotions(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) usedMotions(item, into);
  } else if (typeof value === "object" && value !== null) {
    const rec = value as Record<string, unknown>;
    if (rec.type === "canvas" && typeof rec.motion === "string") into.add(rec.motion);
    for (const [key, item] of Object.entries(rec)) {
      if (key === "set") setMotion(item, into);
      else if (key === "over" && record(item))
        for (const change of Object.values(item)) setMotion(change, into);
      else usedMotions(item, into);
    }
  }
  return into;
}

export type MotionOp =
  | {
      readonly op: "motion";
      readonly id: string;
      readonly name?: string;
      readonly code?: string;
      readonly path?: string;
      readonly fps?: number | null;
      readonly stillAt?: number | null;
      readonly tokens?: readonly string[] | null;
      readonly params?: Readonly<Record<string, MotionParam>> | null;
    }
  | { readonly op: "remove_motion"; readonly id: string };

function firstMotionUse(file: DesignFile, id: string): string | undefined {
  const findCanvas = (node: Node): Node | undefined =>
    node.type === "canvas" && node.motion === id
      ? node
      : (node.children ?? []).map(findCanvas).find((found) => found !== undefined);
  for (const page of file.pages) {
    for (const screen of page.screens) {
      for (const state of [undefined, ...(screen.states ?? []).map((item) => item.id)]) {
        const found = findCanvas(stateTree(screen, state));
        if (found) return `${screen.name} (${found.id})`;
      }
      // A state change or an instance's override may play it without a canvas layer of its own.
      if (usedMotions([screen.root, screen.states]).has(id)) return screen.name;
    }
  }
  for (const component of Object.values(file.components ?? {})) {
    if (usedMotions([component.root, component.props]).has(id))
      return `component ${component.name}`;
  }
  return undefined;
}

/** Apply `motion` or `remove_motion` op to a DesignFile. */
export function applyMotionOp(
  file: DesignFile,
  op: MotionOp,
  fail: (at: string, message: string) => never,
): DesignFile {
  if (op.op === "remove_motion") {
    const existing = file.motions?.[op.id];
    if (!existing) fail("remove_motion", `id: motion ${op.id} isn't in the file.`);
    const use = firstMotionUse(file, op.id);
    if (use)
      fail(
        "remove_motion",
        `id: ${existing.name} is used on ${use}; remove or retarget its canvas layers first.`,
      );
    const { [op.id]: _gone, ...rest } = file.motions ?? {};
    const { motions: _old, ...fileRest } = file;
    return Object.keys(rest).length > 0 ? { ...fileRest, motions: rest } : fileRest;
  }

  if (!isValidMotionId(op.id))
    fail("motion", "id: use 1 to 64 letters, digits, - or _, starting with a letter or digit.");
  const existing = file.motions?.[op.id];
  if (op.code !== undefined && op.path !== undefined)
    fail(`motions/${op.id}`, "give either code or path, not both.");
  const code = op.code ?? existing?.code;
  if (code === undefined)
    fail(`motions/${op.id}`, "code: give ES module source code (or path via the edit tool).");
  if (motionCodeBytes(code) > motionLimits.codeBytes)
    fail(
      `motions/${op.id}`,
      `code: motion source may be at most ${motionLimits.codeBytes} UTF-8 bytes (64 KB).`,
    );
  const imports = motionImportProblem(code);
  if (imports) fail(`motions/${op.id}`, imports);
  const name = op.name ?? existing?.name;
  if (name === undefined) fail(`motions/${op.id}`, "name: give the motion a name.");

  const fps = op.fps === undefined ? existing?.fps : (op.fps ?? undefined);
  const stillAt = op.stillAt === undefined ? existing?.stillAt : (op.stillAt ?? undefined);
  const tokens = op.tokens === undefined ? existing?.tokens : (op.tokens ?? undefined);
  const params = op.params === undefined ? existing?.params : (op.params ?? undefined);

  const next: Motion = {
    name,
    code,
    ...(fps !== undefined && { fps }),
    ...(stillAt !== undefined && { stillAt }),
    ...(tokens !== undefined && { tokens }),
    ...(params !== undefined && { params }),
  };

  const count = Object.keys(file.motions ?? {}).length + (existing ? 0 : 1);
  if (count > motionLimits.count)
    fail("motion", `A file holds up to ${motionLimits.count} motions.`);

  return {
    ...file,
    motions: {
      ...file.motions,
      [op.id]: next,
    },
  };
}
