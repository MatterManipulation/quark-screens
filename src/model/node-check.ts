// A layer tree's checks: each layer's ID, type and fields, the tokens, pictures, icons and
// components they name, its width changes, and a state as the tree it draws.
import { type Context, maxProblems, type Problem, record, report } from "./check-context.js";
import { drawnProblem, instanceProblems } from "./component-check.js";
import { aliases, checkField, idPattern, normalizeNode, runFieldOf } from "./field-check.js";
import {
  type FieldName,
  type FieldSpec,
  fieldAllowed,
  fields,
  isFieldName,
  nodeTypes,
} from "./fields.js";
import { unknownIconMessage } from "./icons.js";
import { motionParamsProblems } from "./motions.js";
import { isPictureByMode, pictureIds, pictureModesProblem } from "./picture-modes.js";
import { joinRuns, type RunStyleKey, runOf } from "./runs.js";
import { applyDelta } from "./states.js";
import { tokenPath, tokenRefsIn, tokenValue } from "./tokens.js";
import {
  limits,
  type Node,
  type NodeDelta,
  type RunValue,
  type Token,
  type Tokens,
} from "./types.js";
import { sameAtEveryWidth } from "./widths.js";

const tokenKinds: Partial<Record<FieldSpec["kind"], readonly Token["type"][]>> = {
  dim: ["dimension", "number"],
  size: ["dimension", "number"],
  pad: ["dimension", "number"],
  margin: ["dimension", "number"],
  radius: ["dimension", "number"],
  color: ["color"],
  paint: ["color"],
  shadow: ["shadow"],
  font: ["typography"],
  family: ["fontFamily"],
  weight: ["fontWeight", "number"],
  number: ["number", "dimension"],
  svg: ["color", "dimension", "number"],
  series: ["color"],
};

/** Tokens a shadow string may hold inside it: its colour per mode, and its lengths. */
const insideShadow: readonly Token["type"][] = ["color", "dimension", "number"];

function nearestToken(tokens: Tokens, path: string) {
  const tail = path.split(".").at(-1) ?? path;
  return Object.keys(tokens.set)
    .filter((name) => name.endsWith(`.${tail}`) || name.includes(tail))
    .slice(0, 3);
}

function checkRefs(
  context: Context,
  at: string,
  name: FieldName,
  value: unknown,
  said: string = name,
) {
  const tokens = context.tokens;
  if (!tokens) return;
  const spec: FieldSpec = fields[name];
  const refs = Array.isArray(value)
    ? value.flatMap((item) =>
        typeof item === "string"
          ? tokenRefsIn(item)
          : record(item) && typeof item.color === "string"
            ? tokenRefsIn(item.color)
            : [tokenPath(item)],
      )
    : typeof value === "string"
      ? tokenRefsIn(value)
      : [];
  for (const path of refs) {
    // Words bind a row's fields with {data.name}; those aren't tokens.
    if (path === undefined || (spec.kind === "text" && path.startsWith("data."))) continue;
    const token = tokens.set[path];
    if (!token) {
      const near = nearestToken(tokens, path);
      report(
        context,
        at,
        `${said}: token {${path}} isn't in the file.${near.length ? ` Did you mean ${near.map((n) => `{${n}}`).join(", ")}?` : " Add it with tokens, or use a plain value."}`,
      );
      continue;
    }
    const whole = typeof value === "string" && tokenPath(value) !== undefined;
    const kinds = spec.kind === "shadow" && !whole ? insideShadow : tokenKinds[spec.kind];
    if (kinds && !kinds.includes(token.type))
      report(
        context,
        at,
        `${said}: {${path}} is a ${token.type} token; ${said} needs ${kinds.join(" or ")}.`,
      );
    else if (spec.kind === "dim" && spec.min !== undefined) {
      for (const mode of tokens.modes) {
        const resolved = tokenValue(tokens, path, mode);
        if (typeof resolved === "number" && resolved < spec.min) {
          report(
            context,
            at,
            `${said}: {${path}} is ${resolved} in ${mode}; ${said} must be at least ${spec.min}.`,
          );
          break;
        }
      }
    }
  }
}

/** The refusal for a trimmed read's count sent back as a layer's children. */
export const countedChildren = (id: unknown, count: number): string =>
  `children: ${count} is the count a trimmed read shows, not layers. Read ${typeof id === "string" ? id : "that layer"} with layer and send its layers; leaving children out would empty it.`;

/**
 * The first place anywhere in what an op sent (a layer, a root, a layer a variant's delta adds
 * or replaces) where a layer's children are a count, as a problem. An instance's `props` and a
 * canvas's `params` hold the caller's own names, one of which may be `children`: a number
 * there is theirs. A delta's `set` holds fields, not a layer, and takes no children at all.
 */
export function countedIn(sent: unknown, where: string, under?: string): Problem | undefined {
  if (Array.isArray(sent)) {
    for (const item of sent) {
      const found = countedIn(item, where, under);
      if (found) return found;
    }
    return undefined;
  }
  if (!record(sent)) return undefined;
  const at = typeof sent.id === "string" ? `${where}/${sent.id}` : where;
  const notALayer = under === "props" || under === "params" || under === "set";
  if (!notALayer && typeof sent.children === "number")
    return { at, message: countedChildren(sent.id, sent.children) };
  for (const [key, inner] of Object.entries(sent)) {
    const found = countedIn(inner, at, key);
    if (found) return found;
  }
  return undefined;
}

export function checkNode(
  context: Context,
  value: unknown,
  where: string,
  ids: Set<string>,
  depth: number,
) {
  if (context.problems.length >= maxProblems) return;
  if (!record(value)) return report(context, where, "Each layer is an object with id and type.");
  const id = value.id;
  const at = typeof id === "string" ? `${where}/${id}` : where;
  if (typeof id !== "string" || !idPattern.test(id))
    return report(
      context,
      at,
      "id: use 1 to 64 letters, digits, - or _, starting with a letter or digit.",
    );
  if (ids.has(id)) return report(context, at, `id: ${id} is used twice in this screen.`);
  ids.add(id);
  if (ids.size > limits.layers)
    return report(context, at, `This screen has more than ${limits.layers} layers.`);
  if (depth > limits.depth)
    return report(context, at, `Layers nest deeper than ${limits.depth} levels.`);
  const type = value.type;
  if (typeof type !== "string" || !(nodeTypes as readonly string[]).includes(type))
    return report(context, at, `type: use one of ${nodeTypes.join(", ")}.`);
  const nodeType = type as Node["type"];
  for (const [key, field] of Object.entries(value)) {
    if (key === "id" || key === "type") continue;
    if (key === "children") {
      if (nodeType !== "frame" && nodeType !== "instance") {
        report(context, at, `children: only a frame holds layers; wrap this ${type} in a frame.`);
        continue;
      }
      if (typeof field === "number") {
        report(context, at, countedChildren(id, field));
        continue;
      }
      if (!Array.isArray(field)) {
        report(context, at, "children: give an array of layers.");
        continue;
      }
      for (const child of field) checkNode(context, child, at, ids, depth + 1);
      continue;
    }
    if (key === "props" || key === "over") {
      if (nodeType !== "instance") report(context, at, `${key}: only an instance takes ${key}.`);
      else if (!record(field)) report(context, at, `${key}: give an object.`);
      continue;
    }
    checkLayerField(context, at, nodeType, key, field);
  }
  if (Array.isArray(value.runs) && !checkField("runs", value.runs)) {
    const joined = joinRuns(value.runs as RunValue[]);
    if (joined !== value.text)
      report(
        context,
        at,
        `runs: joined they read "${clip(joined)}" but text is "${clip(String(value.text ?? ""))}"; the runs' words joined are the text.`,
      );
  }
  if (nodeType === "canvas") {
    if (typeof value.motion !== "string") {
      report(context, at, "motion: name a motion from the file's motions.");
    } else if (context.motions && Object.hasOwn(context.motions, value.motion)) {
      const motion = context.motions[value.motion];
      if (record(motion) && record(value.params)) {
        for (const problem of motionParamsProblems(motion as never, value.params))
          report(context, at, problem);
      }
    }
  }
  if (nodeType === "instance" && context.componentsOk && context.components) {
    if (typeof value.of !== "string") return report(context, at, "of: name the component.");
    const { problems, overrides } = instanceProblems(value, context.components, context.icon);
    for (const problem of problems) report(context, at, problem);
    for (const { layer, type: inner, fields: set } of overrides)
      for (const [key, field] of Object.entries(set))
        if (field !== null) checkLayerField(context, `${at}/over/${layer}`, inner, key, field);
  }
}

function checkLayerField(context: Context, at: string, type: string, key: string, field: unknown) {
  if (!isFieldName(key)) {
    const hint = Object.hasOwn(aliases, key) ? ` Use ${aliases[key]}.` : "";
    return report(context, at, `${key} isn't a layer field.${hint} Read kit fields for the list.`);
  }
  if (!fieldAllowed(type as Node["type"], key))
    return report(context, at, `${key} doesn't apply to a ${type}.`);
  const problem = checkField(key, field, type as Node["type"]);
  if (problem) return report(context, at, `${key} ${problem}.`);
  if (key === "at") return checkAt(context, at, type, field as Record<string, unknown>);
  if (key === "runs") return checkRunRefs(context, at, field as readonly RunValue[]);
  checkRefs(context, at, key, field);
  if (key === "src") checkSrc(context, at, field);
  if (key === "icon" && context.icon && !context.icon(field as string))
    report(context, at, `icon: ${unknownIconMessage(field as string, context.icon)}`);
  if (key === "of" && context.components && !Object.hasOwn(context.components, field as string))
    report(context, at, `of: component ${String(field)} isn't in the file.`);
  if (
    key === "motion" &&
    type === "canvas" &&
    context.motions &&
    !Object.hasOwn(context.motions, field as string)
  )
    report(
      context,
      at,
      `motion: motion ${String(field)} isn't in the file; add it with edit op "motion".`,
    );
}

const clip = (text: string) => {
  const chars = [...text];
  return chars.length > 60 ? `${chars.slice(0, 59).join("")}…` : text;
};

/** The tokens a layer's runs name, each checked as the layer field of its kind. */
function checkRunRefs(context: Context, at: string, runs: readonly RunValue[]) {
  for (const [index, value] of runs.entries()) {
    const { text: _text, ...style } = runOf(value);
    for (const [key, field] of Object.entries(style))
      checkRefs(
        context,
        at,
        runFieldOf[key as RunStyleKey],
        field,
        `runs (run ${index + 1}) ${key}`,
      );
  }
}

/** Each picture a `src` names is in the file; a picture per mode names the file's modes. */
function checkSrc(context: Context, at: string, src: unknown) {
  if (isPictureByMode(src) && context.tokens) {
    const problem = pictureModesProblem(src, context.tokens.modes);
    if (problem) report(context, at, problem);
  }
  if (!context.assets) return;
  for (const id of pictureIds(src)) {
    if (!Object.hasOwn(context.assets, id)) {
      report(context, at, `src: picture ${id} isn't in the file; add it with edit op "asset".`);
    } else {
      const asset = context.assets[id] as { readonly type?: unknown } | undefined;
      if (asset?.type === "font/woff2") report(context, at, `src: ${id} is a font, not a picture.`);
    }
  }
}

/** A layer's width changes: known breakpoints, and fields that may differ by width. */
function checkAt(context: Context, at: string, type: string, value: Record<string, unknown>) {
  for (const [name, fields] of Object.entries(value)) {
    if (!context.breakpoints?.has(name)) {
      const known = [...(context.breakpoints ?? [])];
      report(
        context,
        at,
        `at: ${name} isn't a breakpoint of this file${known.length ? ` (${known.join(", ")})` : "; add it with op breakpoints"}.`,
      );
      continue;
    }
    for (const [key, field] of Object.entries(normalizeNode(fields) as Record<string, unknown>)) {
      if (sameAtEveryWidth.has(key)) {
        report(context, at, `at.${name}: ${key} is the same at every width; set it on the layer.`);
        continue;
      }
      checkLayerField(context, `${at}/at/${name}`, type, key, field);
    }
  }
}

export function checkTree(
  root: unknown,
  where: string,
  context: Omit<Context, "problems">,
  ids = new Set<string>(),
): Problem[] {
  const ctx: Context = { ...context, problems: [] };
  checkNode(ctx, normalizeNode(root), where, ids, 1);
  return ctx.problems;
}

const deltaParts = ["replace", "set", "remove", "add", "order", "edit"];
const idList = (value: unknown) =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** A delta's shape only; what it draws is checked as a whole tree. True when it can be applied. */
export function deltaShape(context: Context, delta: unknown, at: string, depth: number): boolean {
  if (!record(delta)) {
    report(context, at, "delta: give an object.");
    return false;
  }
  if (depth > limits.depth) {
    report(context, at, `delta: edits nest deeper than ${limits.depth} levels.`);
    return false;
  }
  const before = context.problems.length;
  const extra = Object.keys(delta).find((key) => !deltaParts.includes(key));
  if (extra) report(context, at, `delta: ${extra} isn't a delta part.`);
  if (delta.replace !== undefined && !record(delta.replace))
    report(context, at, "delta.replace: give a layer.");
  if (delta.set !== undefined && !record(delta.set)) report(context, at, "delta.set: give fields.");
  if (delta.remove !== undefined && !idList(delta.remove))
    report(context, at, "delta.remove: give layer IDs.");
  if (delta.order !== undefined && !idList(delta.order))
    report(context, at, "delta.order: give layer IDs.");
  if (delta.add !== undefined && !(Array.isArray(delta.add) && delta.add.every(record)))
    report(context, at, "delta.add: give layers.");
  if (delta.edit !== undefined) {
    if (!Array.isArray(delta.edit)) report(context, at, "delta.edit: give { id, delta } items.");
    else
      for (const item of delta.edit) {
        if (!record(item) || typeof item.id !== "string") {
          report(context, at, "delta.edit: give { id, delta } items.");
          continue;
        }
        deltaShape(context, item.delta, `${at}/${item.id}`, depth + 1);
      }
  }
  return context.problems.length === before;
}

/**
 * A state with words of its own draws Default's runs as plain words when they no longer join
 * them (runsOf), so those inherited runs are dropped for the state rather than refused. Runs
 * the state gives itself still have to join its words.
 */
function withoutInheritedRuns(base: Node, tree: Node): Node {
  const inherited = new Map<string, string>();
  const note = (node: Node) => {
    if (Array.isArray(node.runs)) inherited.set(node.id, JSON.stringify(node.runs));
    for (const child of node.children ?? []) note(child);
  };
  note(base);
  if (!inherited.size) return tree;
  const stale = (node: Node) =>
    Array.isArray(node.runs) &&
    !checkField("runs", node.runs) &&
    joinRuns(node.runs as RunValue[]) !== node.text &&
    inherited.get(node.id) === JSON.stringify(node.runs);
  // Not checked yet: what isn't a layer, or a list of them, is left for checkNode to refuse.
  const visit = (node: Node): Node => {
    if (!record(node)) return node;
    const { runs: _runs, ...plain } = node;
    const own = stale(node) ? (plain as Node) : node;
    const kids = node.children;
    if (!Array.isArray(kids)) return own;
    const children = kids.map(visit);
    return children.some((child, index) => child !== kids[index]) ? { ...own, children } : own;
  };
  return visit(tree);
}

/** A state is checked as the tree it draws, with the same checks and limits as Default. */
export function checkState(context: Context, root: Node, delta: unknown, at: string) {
  if (!deltaShape(context, delta, at, 1)) return;
  const tree = withoutInheritedRuns(root, applyDelta(root, delta as NodeDelta));
  const before = context.problems.length;
  checkNode(context, tree, at, new Set<string>(), 1);
  // A state draws its own instances: the drawn-layer cap holds there as in Default.
  const heavy =
    context.problems.length === before &&
    context.componentsOk &&
    drawnProblem(tree, context.components ?? {});
  if (heavy) report(context, at, heavy);
  if (tree.type !== "frame") report(context, at, "root: a state's root is a frame.");
}

export function collectIds(node: Node, into = new Set<string>()): Set<string> {
  into.add(node.id);
  for (const child of node.children ?? []) collectIds(child, into);
  return into;
}
