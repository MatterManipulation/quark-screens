// A file is checked again after every edit; the parts that passed and didn't change are not.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { mergeDocs } from "../src/model/merge.js";
import { partsOf, patchOf, readParts, withPatch } from "../src/model/parts.js";
import { remembering } from "../src/model/passed.js";
import type { DesignFile } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const words = (id: string, fields = {}) => ({ id, type: "text", text: "Hi", ...fields });
const screen = (id: string, children: readonly object[]) => ({
  id,
  name: id,
  x: 0,
  y: 0,
  w: 390,
  h: 844,
  root: { id: "root", type: "frame", children: [{ id: "i", type: "icon", icon: id }, ...children] },
});
const design = (...screens: readonly object[]) =>
  ({
    format: 2,
    tokens: { modes: ["light"], set: { ink: { type: "color", value: "#111111" } } },
    breakpoints: { desk: 1280 },
    assets: { pic: { name: "a.png", type: "image/png", w: 1, h: 1, bytes: 1 } },
    motions: { orb: { name: "Orb", code: "export default () => ({})" } },
    components: {
      card: { name: "Card", root: { id: "c", type: "frame", children: [words("in")] } },
    },
    libraries: {
      kit: {
        file: "f",
        title: "Kit",
        rev: 1,
        components: { button: { name: "Button", root: { id: "b", type: "frame", children: [] } } },
      },
    },
    pages: [{ id: "p", name: "P", screens }],
  }) as unknown as DesignFile;
const uses = {
  tokens: words("t", { color: "{ink}" }),
  breakpoints: words("t", { at: { desk: { size: 20 } } }),
  assets: { id: "p", type: "image", src: "pic", w: 9, h: 9 },
  motions: { id: "m", type: "canvas", motion: "orb", w: 9, h: 9 },
  components: { id: "x", type: "instance", of: "card" },
  libraries: { id: "x", type: "instance", of: "kit.button" },
};
const [good, bad] = [words("t", { size: 12 }), words("t", { size: "big" })];

const problems = (file: unknown, icon?: (name: string) => boolean) => {
  const checked = checkFile(file, { icon });
  return checked.ok ? [] : checked.problems;
};
const listening = () => {
  const icons: string[] = [];
  return { icons, icon: (name: string) => icons.push(name) > 0 };
};

describe("a screen that passed", () => {
  test.each(Object.entries(uses))("is refused once the %s it uses are gone", (part, layer) => {
    const file = design(screen("a", [layer]));
    expect(problems(file)).toEqual([]);
    const without = { ...file, [part]: part === "tokens" ? { modes: ["light"], set: {} } : {} };
    expect(problems(without)).not.toEqual([]);
    expect(problems(without)).toEqual(problems(structuredClone(without)));
  });

  test("is refused by a reader that doesn't know its icon", () => {
    const file = design(screen("a", []));
    expect(problems(file)).toEqual([]);
    expect(problems(file, () => false).map(({ at }) => at)).toEqual(["screens/a/root/i"]);
  });

  test("still can't share its ID", () => {
    const file = design(screen("a", [good]));
    expect(problems(file)).toEqual([]);
    const twice = [...file.pages, { ...file.pages[0], id: "q" }];
    expect(problems({ ...file, pages: twice }).map(({ at }) => at)).toEqual(["screens/a"]);
  });
});

test("an instance is held to a component that passed before it", () => {
  const file = design(screen("a", [uses.components]));
  expect(problems(file)).toEqual([]);
  const wrong = screen("b", [{ ...uses.components, props: { Label: "Go" } }]);
  const pages = [{ id: "p", name: "P", screens: [wrong] }];
  expect(problems({ ...file, pages }).map(({ at }) => at)).toEqual(["screens/b/root/x"]);
});

test("a broken screen or component is refused each time, in the file's order", () => {
  const file = design(screen("a", [bad]), screen("b", [good]), screen("c", [bad]));
  const broken = { ...file, components: { card: { name: "", root: { id: "c", type: "frame" } } } };
  for (const _ of [1, 2])
    expect(problems(broken).map(({ at }) => at)).toEqual([
      "components/card",
      "screens/a/root/t",
      "screens/c/root/t",
    ]);
});

test("a problem left out of a full list is told once the others are fixed", () => {
  const last = screen("last", [bad]);
  const others = Array.from({ length: 8 }, (_, n) => screen(`s${n}`, [bad]));
  const file = design(...others, last);
  expect(problems(file).map(({ at }) => at)).not.toContain("screens/last/root/t");
  const fixed = { ...file, pages: [{ id: "p", name: "P", screens: [last] }] };
  expect(problems(fixed).map(({ at }) => at)).toEqual(["screens/last/root/t"]);
});

describe("only what an edit could break is checked again", () => {
  const file = design(screen("a", [good]), screen("b", [good]), screen("c", [good]));
  // As shipped: the suite's own switch really runs every check that is skipped.
  let shipped: {
    readonly applyOps: typeof import("../src/model/edit.js").applyOps;
    readonly checkFile: typeof checkFile;
  };
  beforeAll(async () => {
    vi.stubEnv("SCREENS_LOCK_DESIGNS", "0");
    vi.resetModules();
    shipped = {
      ...(await import("../src/model/edit.js")),
      ...(await import("../src/model/validate.js")),
    };
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  /** The screens a check looks through, by the icon each has. */
  const asked = (of: unknown, icons: string[], icon: (name: string) => boolean) => {
    icons.splice(0);
    expect(shipped.checkFile(of, { icon }).ok).toBe(true);
    return [...icons];
  };
  const edit = (of: DesignFile, id: string, icon: (name: string) => boolean) => {
    const op = { op: "set", screen: id, layers: ["t"], fields: { text: id } } as const;
    const result = shipped.applyOps(of, [op], { icon });
    if (!result.ok) throw new Error(result.problems[0]?.message);
    return result.file;
  };

  test("after an edit", () => {
    const { icons, icon } = listening();
    expect(asked(file, icons, icon)).toEqual(["a", "b", "c"]);
    icons.splice(0);
    edit(file, "b", icon);
    expect(icons).toEqual(["b"]);
  });

  test.each([
    ["with pictures", file],
    ["without any", { ...file, assets: undefined }],
  ])("after two edits made side by side are merged, %s", (_words, from) => {
    const { icons, icon } = listening();
    const [ours, theirs] = [edit(from, "a", icon), edit(from, "b", icon)];
    const merged = mergeDocs(from, ours, theirs);
    expect(merged.clashes).toEqual([]);
    expect(asked(merged.doc, icons, icon)).toEqual(["a"]);
  });

  const using = design(
    screen("card", [uses.components]),
    screen("ink", [uses.tokens]),
    screen("plain", [good]),
  );
  const { components, tokens } = using;
  const wider = { root: { id: "c", type: "frame", gap: 4, children: [words("in")] } };
  const set = { ink: { type: "color", value: "#222222" } };
  const cases: readonly (readonly [string, object, readonly string[]])[] = [
    ["a colour changes", { tokens: { ...tokens, set } }, []],
    ["a component is added", { components: { ...components, extra: components?.card } }, []],
    ["a component changes", { components: { card: { ...components?.card, ...wider } } }, ["card"]],
    [
      "a token changes type",
      { tokens: { ...tokens, set: { ink: { type: "shadow", value: "none" } } } },
      ["ink"],
    ],
  ];
  test.each(cases)("after %s, here or in a window", (_what, change, screens) => {
    const { icons, icon } = listening();
    const next = { ...using, ...change } as DesignFile;
    const [before, patch] = [partsOf(using), patchOf(using, next)];
    for (const [from, to] of [
      [using, next],
      [using, withPatch(using, patch)],
      [readParts(before), readParts({ ...before, ...patch }, before)],
    ]) {
      shipped.checkFile(from, { icon });
      icons.splice(0);
      shipped.checkFile(to, { icon });
      expect(icons).toEqual(screens);
    }
  });
});

test("what passed is locked in tests, so code that changes a design in place throws", () => {
  const file = design(screen("a", [good]));
  expect(problems(file)).toEqual([]);
  const { pages, tokens, assets, components, motions, libraries } = file;
  for (const part of [
    pages[0]?.screens[0]?.root.children?.[1],
    tokens.set.ink,
    assets?.pic,
    components?.card?.root,
    motions?.orb,
    libraries?.kit?.components?.button,
  ])
    expect(() => Object.assign(part as object, { slip: 1 })).toThrow(TypeError);
});

test("a check skipped wrongly throws in tests, whatever hid the problem", () => {
  const file = design(screen("a", [good]));
  const known = new Set(["a"]);
  const icon = (name: string) => known.has(name);
  expect(problems(file, icon)).toEqual([]);
  // Nothing a check reads may change its mind: here one does, unseen.
  known.clear();
  expect(() => checkFile(file, { icon })).toThrow("Skipped as passed (screen), yet screens/a");
});

test("a part's check that comes to read a colour's value throws in tests", () => {
  const ink = { type: "color", modes: { light: "#111111" } } as const;
  const context = { problems: [], componentsOk: true, tokens: { modes: ["light"], set: { ink } } };
  const once = remembering(context);
  once({}, "screen", ({ tokens }) => expect(tokens?.set.ink?.type).toBe("color"));
  for (const field of ["value", "modes"] as const)
    expect(() => once({}, "screen", ({ tokens }) => tokens?.set.ink?.[field])).toThrow(
      "read a colour's value",
    );
});

/** Random edits, the same on every run: each copies what it touches, as an edit does. */
function randomEdits(seed: number) {
  let state = seed;
  const below = (n: number) => {
    state = (state * 48271) % 2147483647;
    return Math.floor((state / 2147483647) * n);
  };
  const values = [null, 0, "x", "{ink}", [], {}, good, bad];
  const change = (value: unknown, others: readonly unknown[]): unknown => {
    const keys = typeof value === "object" && value !== null ? Object.keys(value) : [];
    // Taken out, brought back as an earlier design had it there (the same object), or replaced.
    if (!keys.length || below(4) === 0)
      return [undefined, others[below(others.length)], values[below(values.length)]][below(3)];
    const key = keys[below(keys.length)] as string;
    const inner = (of: unknown) => (of as Record<string, unknown> | null | undefined)?.[key];
    const next = change(inner(value), others.map(inner));
    if (Array.isArray(value))
      return next === undefined
        ? value.filter((_, at) => String(at) !== key)
        : value.map((item, at) => (String(at) === key ? next : item));
    const { [key]: _, ...rest } = value as Record<string, unknown>;
    return next === undefined ? rest : { ...(value as object), [key]: next };
  };
  return change;
}

test("random edits get the answer a check without memory gives", () => {
  const answer = (file: unknown) => {
    try {
      return checkFile(file);
    } catch (error) {
      return String(error);
    }
  };
  const start = design(
    ...Object.entries(uses).map(([part, layer]) => screen(part, [layer, words("w")])),
  );
  expect(problems(start)).toEqual([]);
  const counts = { passed: 0, refused: 0 };
  for (const seed of [1, 2, 3, 4]) {
    const change = randomEdits(seed);
    const kept: unknown[] = [start];
    for (let step = 0; step < 500; step++) {
      const file = change(kept[step % kept.length], kept);
      const now = answer(file);
      const plain = answer(structuredClone(file));
      // Asked twice: what was refused is refused again.
      expect([now, answer(file)], `seed ${seed}, step ${step}`).toEqual([plain, plain]);
      const ok = typeof now !== "string" && now.ok;
      counts[ok ? "passed" : "refused"]++;
      if (ok) kept.splice(kept.length < 12 ? kept.length : 1 + (step % 11), 1, file);
    }
  }
  expect(Math.min(counts.passed, counts.refused)).toBeGreaterThan(200);
});
