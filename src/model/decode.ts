// The shape of each edit op, checked before it is applied, so a malformed op is a
// step problem the agent can fix rather than an internal error.
import type { Problem } from "./validate.js";

type Rule = { readonly ok: (value: unknown) => boolean; readonly give: string };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text: Rule = { ok: (v) => typeof v === "string", give: "text" };
const number: Rule = { ok: (v) => typeof v === "number" && Number.isFinite(v), give: "a number" };
const flag: Rule = { ok: (v) => typeof v === "boolean", give: "true or false" };
const object: Rule = { ok: record, give: "an object" };
const numbers: Rule = {
  ok: (v) => Array.isArray(v) && v.every((item) => typeof item === "number"),
  give: "a list of numbers",
};
const ids: Rule = {
  ok: (v) => Array.isArray(v) && v.every((item) => typeof item === "string"),
  give: "a list of IDs",
};
const either = (give: string, ...rules: Rule[]): Rule => ({
  ok: (v) => rules.some((rule) => rule.ok(v)),
  give,
});
const exactly = (value: unknown): Rule => ({ ok: (v) => v === value, give: JSON.stringify(value) });
const shaped = (give: string, fields: Shape): Rule => ({
  ok: (v) => record(v) && shapeProblem(fields, v) === undefined,
  give,
});
const valuesOf = (give: string, rule: Rule): Rule => ({
  ok: (v) => record(v) && Object.values(v).every(rule.ok),
  give,
});

type Shape = Readonly<Record<string, { readonly rule: Rule; readonly optional?: true }>>;
const need = (rule: Rule) => ({ rule });
const may = (rule: Rule) => ({ rule, optional: true as const });

const from = shaped("{ screen, state?, layer? }", {
  screen: need(text),
  state: may(text),
  layer: may(text),
});
const destination = either(
  '{ screen, state? }, "back" or null',
  exactly(null),
  exactly("back"),
  shaped("", { screen: need(text), state: may(text) }),
);
const orNull = (rule: Rule) => either(`${rule.give} or null`, rule, exactly(null));
const under = orNull(shaped("{ screen, state? }", { screen: need(text), state: may(text) }));
const picks = valuesOf('{ "set": "sample" or null }', orNull(text));

const shapes: Readonly<Record<string, Shape>> = {
  screen: {
    id: need(text),
    name: may(text),
    page: may(text),
    w: may(number),
    h: may(either('px or "hug"', number, exactly("hug"))),
    x: may(number),
    y: may(number),
    root: may(object),
    mode: may(orNull(text)),
    ends: may(flag),
    ready: may(flag),
    ref: may(orNull(text)),
    refs: may(valuesOf('{ "state/mode": picture ID or null }', orNull(text))),
    refNotes: may(
      valuesOf('{ "state/mode": { ignore?, changing?, specks?, scale? } or null }', orNull(object)),
    ),
    widths: may(orNull(numbers)),
    insets: may(orNull(numbers)),
    from: may(text),
    data: may(picks),
    under: may(under),
  },
  remove_screen: { id: need(text) },
  page: { id: need(text), name: may(text), at: may(number) },
  remove_page: { id: need(text) },
  layer: {
    screen: need(text),
    state: may(text),
    node: need({ ok: record, give: "a layer object" }),
    parent: may(text),
    at: may(number),
  },
  set: {
    screen: may(text),
    component: may(text),
    state: may(text),
    layers: need(ids),
    fields: need(object),
    at: may(text),
  },
  remove: { screen: need(text), state: may(text), layers: need(ids) },
  duplicate: { screen: need(text), state: may(text), layers: need(ids), after: may(text) },
  move: {
    screen: need(text),
    state: may(text),
    layer: need(text),
    parent: need(text),
    at: may(number),
  },
  state: {
    screen: need(text),
    id: need(text),
    name: may(text),
    ends: may(flag),
    keyboard: may(either("true, false or a field's ID", flag, text)),
    from: may(text),
    data: may(picks),
    under: may(under),
  },
  remove_state: { screen: need(text), id: need(text) },
  link: {
    from: need(from),
    on: may(text),
    after: may(number),
    event: may(text),
    label: may(text),
    kind: may(text),
    transition: may(text),
    to: need(destination),
  },
  unlink: { from: need(from), on: may(text), event: may(text), label: may(text) },
  tokens: {
    modes: may(ids),
    set: may(valuesOf("{ name: token or null }", orNull(object))),
  },
  rename_token: { from: need(text), to: need(text) },
  breakpoints: { set: need(valuesOf('{ "desk": 1280, "old": null }', orNull(number))) },
  replace: { find: need(text), with: need(text), page: may(text), screen: may(text) },
  start: { screen: need(text), state: may(text) },
  link_library: { id: need(text), from: need(text), version: may(number) },
  unlink_library: {
    id: need(text),
    keep: may(either('"used" or "none"', exactly("used"), exactly("none"))),
  },
  component: { id: need(text), name: may(text), root: may(object), props: may(orNull(object)) },
  remove_component: { id: need(text) },
  make_component: { screen: need(text), layer: need(text), id: need(text), name: may(text) },
  detach: { screen: need(text), layer: need(text) },
  brief: {
    goals: may({
      ok: (v) => Array.isArray(v) && v.every((item) => typeof item === "string"),
      give: "a list of lines",
    }),
    tone: may(orNull(text)),
    decision: may(text),
    decisions: may({ ok: Array.isArray, give: "a list of { text, by, at }" }),
  },
  data: { id: need(text), samples: need(object) },
  remove_data: { id: need(text) },
  check: {
    id: need(text),
    says: need(text),
    scope: need(shaped("{ screen, state? }", { screen: need(text), state: may(text) })),
    expect: need(object),
  },
  remove_check: { id: need(text) },
  // A journey's steps are checked one by one when it is applied (journey-ops.ts).
  journey: {
    id: need(text),
    name: need(text),
    from: need(shaped("{ screen, state? }", { screen: need(text), state: may(text) })),
    steps: need({ ok: Array.isArray, give: "a list of steps" }),
  },
  remove_journey: { id: need(text) },
  motion: {
    id: need(text),
    name: may(text),
    code: may(text),
    path: may(text),
    fps: may(orNull(number)),
    stillAt: may(orNull(number)),
    tokens: may(orNull(ids)),
    params: may(orNull(object)),
  },
  remove_motion: { id: need(text) },
  asset: {
    id: need(text),
    alias: may(text),
    name: need(text),
    type: need(text),
    w: need(number),
    h: need(number),
    bytes: need(number),
    family: may(text),
    style: may(text),
    weight: may(text),
  },
};

export const opNames: readonly string[] = Object.keys(shapes);

function shapeProblem(shape: Shape, value: Record<string, unknown>): string | undefined {
  for (const [key, { rule, optional }] of Object.entries(shape)) {
    const field = value[key];
    if (field === undefined) {
      if (!optional) return `${key}: give ${rule.give}.`;
      continue;
    }
    if (!rule.ok(field)) return `${key}: give ${rule.give}.`;
  }
}

/** What is wrong with an op's shape, or undefined when it can be applied. */
export function opProblem(value: unknown): Problem | undefined {
  if (!record(value) || typeof value.op !== "string" || !Object.hasOwn(shapes, value.op))
    return { at: "op", message: `op: use one of ${opNames.join(", ")}.` };
  const problem = shapeProblem(shapes[value.op] as Shape, value);
  return problem ? { at: value.op, message: problem } : undefined;
}
