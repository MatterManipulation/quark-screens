// One screen as a React component: states as a prop, presses and typing as callbacks, every
// layer's data-testid its layer ID. Printed from the united tree, styled by the screen's CSS.
import { picksFor, sampleOf } from "../model/data.js";
import { isPictureByMode, pictureIn } from "../model/picture-modes.js";
import { linksAt } from "../model/routes.js";
import { runsOf, styled } from "../model/runs.js";
import { scrollAt, scrollAxis } from "../model/scroll.js";
import type { DesignFile, Node, Run, Screen } from "../model/types.js";
import { renderVectorSvg, vectorAspectRatio } from "../model/vector-safe.js";
import { literal } from "./names.js";
import { partKey, type ScreenStyles } from "./screen-css.js";
import type { United } from "./union.js";
import { variableResolver } from "./vars.js";

export type Helpers =
  | "is"
  | "at"
  | "Icon"
  | "Dots"
  | "copy"
  | "fill"
  | "rows"
  | "pictures"
  | "press"
  | "pressKeys"
  | "scrolled";

type Context = {
  readonly file: DesignFile;
  readonly screen: Screen;
  readonly styles: ScreenStyles;
  /** States each pressable layer leads somewhere from, with its link's label. */
  readonly presses: ReadonlyMap<string, ReadonlyMap<string, string | undefined>>;
  /** Pressable layers inside or around another pressable one: a role, not a nested button. */
  readonly nested: ReadonlySet<string>;
  readonly pictures: ReadonlyMap<string, string>;
  readonly uses: Set<Helpers>;
};

type Row = { readonly row: string; readonly index: string } | undefined;

const statesOf = (item: United) => item.shown.map((shown) => shown.state);

/** A value per state: a literal when every state agrees, else `at({...}, base)`. */
function byState(ctx: Context, item: United, get: (node: Node) => unknown): string {
  const [first, ...rest] = item.shown;
  const base = JSON.stringify(first ? get(first.node) : undefined) ?? "undefined";
  const differ = rest.flatMap(({ state, node }) => {
    const value = JSON.stringify(get(node)) ?? "undefined";
    return value === base ? [] : [`${literal(state)}: ${value}`];
  });
  if (!differ.length) return base;
  ctx.uses.add("at");
  return `at({ ${differ.join(", ")} }, ${base})`;
}

const words = (node: Node, key: string): string | undefined =>
  typeof node[key as keyof Node] === "string" ? (node[key as keyof Node] as string) : undefined;

/** Words that may bind a sample row's fields, inside a repeat. */
function bound(ctx: Context, item: United, key: string, row: Row): string {
  const value = byState(ctx, item, (node) => words(node, key));
  if (!row || !value.includes("{data.")) return value;
  ctx.uses.add("fill");
  return `fill(${row.row}, ${value})`;
}

/** A text layer's styled words as spans, each with its run's class, in the states that have
 * it; the plain words in states without runs. None when no state has runs. */
function runLines(ctx: Context, item: United, row: Row): string[] | undefined {
  const runsIn = item.shown.map(({ state, node }) => ({ state, runs: runsOf(node) }));
  const most = Math.max(0, ...runsIn.map(({ runs }) => runs?.length ?? 0));
  if (!most) return undefined;
  const all = runsIn.length;
  const only = (states: readonly string[], line: string) => {
    if (states.length === all) return line;
    ctx.uses.add("is");
    return `{is(${states.map(literal).join(", ")}) && ${line}}`;
  };
  // Values by state only among the states a line is drawn in.
  const within = (states: readonly string[]): United => ({
    ...item,
    shown: item.shown.filter(({ state }) => states.includes(state)),
  });
  const plainIn = runsIn.filter(({ runs }) => !runs).map(({ state }) => state);
  const lines = plainIn.length
    ? [only(plainIn, `<>{${bound(ctx, within(plainIn), "text", row)}}</>`)]
    : [];
  for (let index = 0; index < most; index++) {
    // A styled run is a span with its class; a plain one is the words alone.
    const runAt = (runs: readonly Run[] | undefined) => runs?.[index];
    const of = (want: boolean) =>
      runsIn
        .filter(({ runs }) => {
          const run = runAt(runs);
          return run !== undefined && styled(run) === want;
        })
        .map(({ state }) => state);
    for (const [states, styledHere] of [
      [of(true), true],
      [of(false), false],
    ] as const) {
      if (!states.length) continue;
      const value = byState(ctx, within(states), (node) => runsOf(node)?.[index]?.text);
      const words = row && value.includes("{data.") ? `fill(${row.row}, ${value})` : value;
      if (words !== value) ctx.uses.add("fill");
      const cls = ctx.styles.classes.get(partKey(item.id, `run${index}`)) ?? "";
      lines.push(
        only(
          states,
          styledHere
            ? `<span className=${literal(cls)}>{${words}}</span>`
            : states.length === all
              ? `{${words}}`
              : `<>{${words}}</>`,
        ),
      );
    }
  }
  return lines;
}

const readsAsText = (node: Node): boolean =>
  node.hidden !== true &&
  ((node.type === "text" && typeof node.text === "string" && node.text.trim() !== "") ||
    (node.children ?? []).some(readsAsText));

function pressAttrs(ctx: Context, item: United, tag: "button" | "role" | "field"): string[] {
  const at = ctx.presses.get(item.id);
  if (!at) return [];
  ctx.uses.add("press");
  const call = `() => onPress(${literal(item.id)})`;
  const always = statesOf(item).every((state) => at.has(state));
  const when = [...at.keys()].filter((state) => statesOf(item).includes(state));
  if (!always && when.length) ctx.uses.add("is");
  const on = `is(${when.map(literal).join(", ")})`;
  // Pressable in some of its states: off in the others; in none of them: off.
  const off = always ? undefined : when.length ? `!${on}` : "true";
  const name = byState(ctx, item, (node) =>
    typeof node.label === "string"
      ? node.label
      : readsAsText(node)
        ? undefined
        : ([...at.values()].find(Boolean) ??
          (typeof node.name === "string" ? node.name : undefined)),
  );
  const label = name === "undefined" || tag === "field" ? [] : [`aria-label={${name}}`];
  if (tag === "field")
    return [
      `onKeyDown={(event) => event.key === "Enter" && ${off ? `!(${off}) && ` : ""}onPress(${literal(item.id)})}`,
    ];
  if (tag === "button")
    return [
      'type="button"',
      `onClick={${call}}`,
      ...(off === undefined ? [] : [off === "true" ? "disabled" : `disabled={${off}}`]),
      ...label,
    ];
  ctx.uses.add("pressKeys");
  return [
    'role="button"',
    `tabIndex={${off === undefined ? "0" : off === "true" ? "-1" : `${on} ? 0 : -1`}}`,
    `onClick={${call}}`,
    `onKeyDown={pressKeys(${call})}`,
    ...label,
  ];
}

/**
 * A picture's address: one picture, or the mode's picture from one per mode. A screen drawn in
 * one mode always shows that mode's picture; otherwise the `mode` prop picks it.
 */
function pictureSource(ctx: Context, src: unknown): string | undefined {
  const modes = ctx.file.tokens.modes;
  const fixed =
    ctx.screen.mode && isPictureByMode(src) ? pictureIn(src, ctx.screen.mode, modes) : src;
  if (typeof fixed === "string")
    return ctx.pictures.has(fixed)
      ? `pictures[${literal(ctx.pictures.get(fixed) ?? fixed)}]`
      : undefined;
  if (!isPictureByMode(src)) return undefined;
  const first = modes[0] ?? "";
  const byMode = Object.entries(src).filter(([, id]) => ctx.pictures.has(id));
  const fallback = src[first];
  if (!byMode.length || fallback === undefined || !ctx.pictures.has(fallback)) return undefined;
  const table = byMode.map(
    ([mode, id]) => `${literal(mode)}: ${literal(ctx.pictures.get(id) ?? id)}`,
  );
  return `pictures[({ ${table.join(", ")} } as Record<string, string>)[mode] ?? ${literal(fallback)}]`;
}

/** A vector's safe SVG markup in one state, switching by mode only when numeric tokens differ. */
function vectorSource(ctx: Context, svg: unknown, scope: string): string {
  if (typeof svg !== "string") return '""';
  const modes = ctx.screen.mode ? [ctx.screen.mode] : ctx.file.tokens.modes;
  const list = modes.length ? modes : ["light"];
  const rendered = list.map(
    (mode) => [mode, renderVectorSvg(svg, variableResolver(ctx.file.tokens, mode), scope)] as const,
  );
  const first = rendered[0]?.[1] ?? "";
  if (rendered.every(([, markup]) => markup === first)) return literal(first);
  const table = rendered.map(([mode, markup]) => `${literal(mode)}: ${literal(markup)}`);
  return `({ ${table.join(", ")} } as Record<string, string>)[mode] ?? ${literal(first)}`;
}

function vectorMarkupByState(ctx: Context, item: United): string {
  const scope = `${ctx.screen.id}/${item.id}`;
  const entries = item.shown.map(({ state, node }) => ({
    state,
    expr: vectorSource(ctx, node.svg, scope),
  }));
  const [first, ...rest] = entries;
  const base = first?.expr ?? '""';
  const differ = rest
    .filter(({ expr }) => expr !== base)
    .map(({ state, expr }) => `${literal(state)}: ${expr}`);
  if (!differ.length) return base;
  ctx.uses.add("at");
  return `at({ ${differ.join(", ")} }, ${base})`;
}

/** A picture layer's address in each state, from that state's own `src`. */
function pictureByState(ctx: Context, item: United): string | undefined {
  const sources = item.shown.map(({ state, node }) => ({
    state,
    src: pictureSource(ctx, node.src),
  }));
  const [first, ...rest] = sources;
  if (!sources.some(({ src }) => src)) return undefined;
  const base = first?.src ?? "undefined";
  const differ = rest
    .filter(({ src }) => (src ?? "undefined") !== base)
    .map(({ state, src }) => `${literal(state)}: ${src ?? "undefined"}`);
  if (!differ.length) return base;
  ctx.uses.add("at");
  // A state without a picture draws none: the value may then be undefined.
  const type = sources.some(({ src }) => !src) ? "<string | undefined>" : "";
  return `at${type}({ ${differ.join(", ")} }, ${base})`;
}

/** What a field shows before anything is typed: its words, else empty. */
const fieldValue = (value: string) =>
  value === "undefined" ? '""' : value.startsWith('"') ? value : `${value} ?? ""`;

function testId(ctx: Context, item: United, row: Row): string {
  if (row) ctx.uses.add("copy");
  return row
    ? `data-testid={copy(${literal(item.id)}, ${row.index})}`
    : `data-testid=${literal(item.id)}`;
}

function element(
  ctx: Context,
  item: United,
  row: Row,
  depth: number,
): { open: string; inner: string[]; close: string } {
  const node = item.shown[0]?.node as Node;
  const cls = `className=${literal(ctx.styles.classes.get(item.id) ?? "")}`;
  const id = testId(ctx, item, row);
  const pressed = ctx.presses.has(item.id);
  const kind = !pressed ? undefined : ctx.nested.has(item.id) ? "role" : "button";
  const tag = kind === "button" ? "button" : "div";
  const motion = byState(ctx, item, (n) =>
    typeof n.motion === "string" && n.motion !== "none" ? n.motion : undefined,
  );
  const motionAttr = motion === "undefined" ? [] : [`data-motion={${motion}}`];
  const own = (extra: string[]) => [
    cls,
    id,
    ...motionAttr,
    ...extra,
    ...(kind ? pressAttrs(ctx, item, kind) : []),
  ];
  const pad = "  ".repeat(depth + 1);
  const make = (name: string, attrs: string[], inner: string[] = []) => ({
    open: `<${name} ${attrs.join(" ")}${inner.length ? ">" : " />"}`,
    inner,
    close: inner.length ? `</${name}>` : "",
  });
  switch (node.type) {
    case "text": {
      const shows = typeof node.shows === "string" ? node.shows : undefined;
      const spans = runLines(ctx, item, row);
      if (!spans)
        return make(tag, own([]), [
          `${pad}{${shows ? `values[${literal(shows)}] ?? ` : ""}${bound(ctx, item, "text", row)}}`,
        ]);
      // What was typed and remembered shows instead of the styled words, as in Try it.
      return make(
        tag,
        own([]),
        shows
          ? [
              `${pad}{values[${literal(shows)}] ?? (`,
              `${pad}  <>`,
              ...spans.map((line) => `${pad}    ${line}`),
              `${pad}  </>`,
              `${pad})}`,
            ]
          : spans.map((line) => `${pad}${line}`),
      );
    }
    case "field": {
      const key = typeof node.remember === "string" ? node.remember : item.id;
      const value = bound(ctx, item, "value", row);
      const attrs = [
        cls,
        id,
        ...motionAttr,
        `placeholder={${bound(ctx, item, "placeholder", row)}}`,
        `value={values[${literal(key)}] ?? ${fieldValue(value)}}`,
        `onChange={(event) => onType(${literal(key)}, event.target.value)}`,
        `aria-label={${byState(ctx, item, (n) => words(n, "label") ?? (words(n, "placeholder") || "Text field"))}}`,
        `aria-invalid={${byState(ctx, item, (n) => n.invalid === true || undefined)}}`,
        ...(pressed ? pressAttrs(ctx, item, "field") : []),
      ];
      return make("input", attrs);
    }
    case "icon": {
      ctx.uses.add("Icon");
      const icon = [
        `name={${byState(ctx, item, (n) => words(n, "icon") ?? "")}}`,
        `strokeWidth={${byState(ctx, item, (n) => (typeof n.strokeW === "number" ? n.strokeW : 2))}}`,
      ];
      const label = byState(ctx, item, (n) => words(n, "label"));
      if (!kind)
        return make("Icon", [
          cls,
          id,
          ...motionAttr,
          ...icon,
          ...(label === "undefined" ? [] : [`label={${label}}`]),
        ]);
      return make(tag, own([]), [`${pad}<Icon ${icon.join(" ")} fill />`]);
    }
    case "image": {
      const src = pictureByState(ctx, item);
      if (!src) return make(tag, own([]));
      ctx.uses.add("pictures");
      const alt = byState(ctx, item, (n) => words(n, "label") ?? "");
      return make("img", [...own([]), `src={${src}}`, `alt={${alt}}`, "draggable={false}"]);
    }
    case "vector": {
      const viewBox = byState(ctx, item, (n) => words(n, "viewBox") ?? "0 0 24 24");
      const ratio = byState(ctx, item, (n) => vectorAspectRatio(n.fit));
      const markup = vectorMarkupByState(ctx, item);
      const svgAttrs = [
        `viewBox={${viewBox}}`,
        `preserveAspectRatio={${ratio}}`,
        `dangerouslySetInnerHTML={{ __html: ${markup} }}`,
      ];
      if (kind)
        return make(tag, own([]), [
          `${pad}<svg ${svgAttrs.join(" ")} aria-hidden={true} style={{ width: "100%", height: "100%", display: "block" }} />`,
        ]);
      const label = byState(ctx, item, (n) => words(n, "label"));
      return make("svg", [
        cls,
        id,
        ...motionAttr,
        ...svgAttrs,
        ...(label === "undefined"
          ? ["aria-hidden={true}"]
          : ['role="img"', `aria-label={${label}}`]),
      ]);
    }
    case "progress": {
      const bar = ctx.styles.classes.get(partKey(item.id, "bar")) ?? "";
      const value = byState(ctx, item, (n) => Math.max(0, Math.min(100, Number(n.value ?? 0))));
      const role = kind
        ? []
        : [
            'role="progressbar"',
            `aria-valuenow={${value}}`,
            "aria-valuemin={0}",
            "aria-valuemax={100}",
          ];
      return make(tag, own(role), [`${pad}<div className=${literal(bar)} />`]);
    }
    case "dots": {
      ctx.uses.add("Dots");
      const dot = ctx.styles.classes.get(partKey(item.id, "dot")) ?? "";
      return make("Dots", [cls, id, ...motionAttr, `dotClassName=${literal(dot)}`]);
    }
    default:
      return make(tag, own(scrollRef(ctx, item)), children(ctx, item, row, depth + 1));
  }
}

/** A frame some state shows scrolled: scrolled there as it is drawn, and back at the start in the others. */
function scrollRef(ctx: Context, item: United): string[] {
  const at = byState(ctx, item, (node) => scrollAt(node) ?? null);
  if (at === "null") return [];
  ctx.uses.add("scrolled");
  const node = item.shown[0]?.node as Node;
  const across = scrollAxis(node, item.id === ctx.screen.root.id) === "x";
  return [`ref={scrolled(${at}${across ? ', "x"' : ""})}`];
}

function present(
  ctx: Context,
  item: United,
  within: readonly string[],
  text: string[],
  depth: number,
): string[] {
  const states = statesOf(item);
  if (states.length === within.length) return text;
  ctx.uses.add("is");
  const pad = "  ".repeat(depth);
  // Name whichever list is shorter: the states it shows in, or those it doesn't.
  const absent = within.filter((state) => !states.includes(state));
  const when =
    absent.length < states.length
      ? `!is(${absent.map(literal).join(", ")})`
      : `is(${states.map(literal).join(", ")})`;
  return [`${pad}{${when} && (`, ...text.map((line) => `  ${line}`), `${pad})}`];
}

function print(
  ctx: Context,
  item: United,
  within: readonly string[],
  row: Row,
  depth: number,
): string[] {
  const pad = "  ".repeat(depth);
  const { open, inner, close } = element(ctx, item, row, depth);
  const lines = inner.length ? [`${pad}${open}`, ...inner, `${pad}${close}`] : [`${pad}${open}`];
  return present(ctx, item, within, lines, depth);
}

function children(ctx: Context, item: United, row: Row, depth: number): string[] {
  const states = statesOf(item);
  const node = item.shown[0]?.node as Node;
  const set = typeof node.repeat === "string" ? node.repeat : undefined;
  const template = set ? node.children?.[0]?.id : undefined;
  return item.children.flatMap((child) => {
    if (child.id !== template || !set) return print(ctx, child, states, row, depth);
    ctx.uses.add("rows");
    const picks = item.shown.map(({ state }) =>
      sampleOf(ctx.file, set, picksFor(ctx.screen, state)),
    );
    const shared = picks.every((pick) => pick === picks[0]);
    const which = shared ? JSON.stringify(picks[0] ?? null) : sampleByState(ctx, item, set);
    const inner = row ? `row${depth}` : "row";
    const index = row ? `i${depth}` : "i";
    const pad = "  ".repeat(depth);
    return [
      `${pad}{rows(${literal(set)}, ${which}).map((${inner}, ${index}) => (`,
      `${pad}  <Fragment key={${index}}>`,
      ...print(ctx, child, states, { row: inner, index }, depth + 2),
      `${pad}  </Fragment>`,
      `${pad}))}`,
    ];
  });
}

function sampleByState(ctx: Context, item: United, set: string): string {
  ctx.uses.add("at");
  const entries = item.shown.map(
    ({ state }) =>
      `${literal(state)}: ${JSON.stringify(sampleOf(ctx.file, set, picksFor(ctx.screen, state)) ?? null)}`,
  );
  return `at({ ${entries.join(", ")} }, null)`;
}

/** Which layers lead somewhere when pressed, in which states, with the link's label. */
export function pressesOf(file: DesignFile, screen: Screen, states: readonly string[]) {
  const out = new Map<string, Map<string, string | undefined>>();
  for (const state of states)
    for (const link of linksAt(file, { screen: screen.id, state }))
      if ((link.on ?? "press") === "press" && link.from.layer !== undefined) {
        const at = out.get(link.from.layer) ?? new Map<string, string | undefined>();
        if (!at.has(state)) at.set(state, link.label);
        out.set(link.from.layer, at);
      }
  return out;
}

/** Pressable layers with a pressable layer around or inside them. */
export function nestedPresses(
  tree: readonly United[],
  pressable: ReadonlySet<string>,
): Set<string> {
  const nested = new Set<string>();
  const visit = (item: United, around: boolean): boolean => {
    const own = pressable.has(item.id);
    let inside = false;
    for (const child of item.children) inside = visit(child, around || own) || inside;
    if (own && (around || inside)) nested.add(item.id);
    return own || inside;
  };
  for (const item of tree) visit(item, false);
  return nested;
}

export type PrintedBody = {
  readonly lines: readonly string[];
  readonly uses: ReadonlySet<Helpers>;
};

/** The JSX inside the screen's frame. */
export function printBody(
  context: Omit<Context, "uses" | "nested">,
  tree: readonly United[],
  states: readonly string[],
): PrintedBody {
  const nested = nestedPresses(tree, new Set(context.presses.keys()));
  const ctx: Context = { ...context, nested, uses: new Set() };
  const lines = tree.flatMap((item) => print(ctx, item, states, undefined, 3));
  return { lines, uses: ctx.uses };
}
