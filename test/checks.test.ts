import { describe, expect, test } from "vitest";
import { sizeOf } from "../src/answer-budget.js";
import { tryAnswer } from "../src/answers-try.js";
import { runChecks } from "../src/model/checks-run.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { findings } from "../src/model/findings.js";
import { mergeDocs } from "../src/model/merge.js";
import type { DesignFile, Node } from "../src/model/types.js";
import sample from "../src/sample.json" with { type: "json" };

const sprout = () => structuredClone(sample) as unknown as DesignFile;

/** Custom flow checks verified against the Sprout sample. */
const promises: Op[] = [
  {
    op: "check",
    id: "save-shown",
    says: "The Save button is never hidden",
    scope: { screen: "add" },
    expect: { layer: "save", visible: true },
  },
  {
    op: "check",
    id: "retry-works",
    says: "When plants fail to load, Retry shows and leads on",
    scope: { screen: "today", state: "failed" },
    expect: { layer: "retry", visible: true, pressable: true, reachable: true },
  },
  {
    op: "check",
    id: "title-reads",
    says: "Today always says whose plants these are, legibly",
    scope: { screen: "today" },
    expect: { layer: "title", text: "Mira's plants", contrast: 4.5 },
  },
];

function edited(ops: readonly Op[], from = sprout()): DesignFile {
  const result = applyOps(from, ops);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.file;
}

const refusal = (ops: readonly Op[]) => {
  const result = applyOps(sprout(), ops);
  return result.ok ? "" : result.problems.map((p) => p.message).join(" ");
};

describe("person-made checks", () => {
  test("Sprout keeps all three promises in every state and mode", () => {
    const results = runChecks(edited(promises));
    expect(results.map((r) => [r.id, r.result])).toEqual([
      ["save-shown", "passed"],
      ["retry-works", "passed"],
      ["title-reads", "passed"],
    ]);
    // Save runs in Default and Name typed; the title in Today's four states.
    expect(results.map((r) => r.cases)).toEqual([2, 1, 4]);
  });

  test("a broken promise fails and names the states it breaks in", () => {
    const file = edited([
      ...promises,
      { op: "set", screen: "add", state: "typed", layers: ["save"], fields: { hidden: true } },
      {
        op: "check",
        id: "summary",
        says: "The summary always counts the thirsty plants",
        scope: { screen: "today" },
        expect: { layer: "summary", text: "Two are thirsty today. The rest are fine." },
      },
    ]);
    const byId = new Map(runChecks(file).map((r) => [r.id, r]));
    expect(byId.get("save-shown")?.result).toBe("failed");
    expect(byId.get("save-shown")?.why).toEqual(["hidden in typed"]);
    expect(byId.get("summary")?.result).toBe("failed");
    expect(byId.get("summary")?.why?.join(" ")).toContain('reads "Checking who');
    expect(byId.get("summary")?.why?.join(" ")).toContain("in loading");
  });

  test("a check runs over every sample of the data sets the screen repeats", () => {
    const file = edited([
      {
        op: "data",
        id: "plants",
        samples: { none: [], many: [{ name: "Fern" }, { name: "Basil" }] },
      },
      {
        op: "layer",
        screen: "today",
        node: {
          id: "later-card",
          type: "frame",
          repeat: "plants",
          children: [{ id: "later-name", type: "text", text: "{data.name}" }],
        },
      },
      {
        op: "check",
        id: "a-plant",
        says: "Coming up always lists a plant",
        scope: { screen: "today", state: "default" },
        expect: { layer: "later-name", visible: true },
      },
    ]);
    const [result] = runChecks(file);
    expect(result?.result).toBe("failed");
    expect(result?.why).toEqual(["not on the screen in default · none"]);
  });

  test("a promise about a hugging size is unknown here, not passed", () => {
    const [result] = runChecks(
      edited([
        {
          op: "check",
          id: "wide",
          says: "Retry is wide enough",
          scope: { screen: "today", state: "failed" },
          expect: { layer: "retry", minW: 120 },
        },
      ]),
    );
    expect(result?.result).toBe("unknown");
    expect(result?.why?.[0]).toContain("look measures it");
  });

  test("a check about a screen that went away fails rather than blocking edits", () => {
    const file = edited([...promises, { op: "remove_screen", id: "add" }]);
    const save = runChecks(file).find((r) => r.id === "save-shown");
    expect(save?.result).toBe("failed");
    expect(save?.why).toEqual(["screen add is gone"]);
  });

  test("malformed checks and wrong scopes are refused when written", () => {
    expect(refusal([{ ...promises[0], scope: { screen: "nowhere" } } as Op])).toContain(
      "scope.screen: nowhere isn't in the file",
    );
    expect(
      refusal([{ ...promises[0], expect: { layer: "ghost", visible: true } } as Op]),
    ).toContain("expect.layer: ghost isn't a layer");
    expect(
      refusal([{ ...promises[0], expect: { layer: "save", shiny: true } } as unknown as Op]),
    ).toContain("expect.shiny");
    expect(refusal([{ ...promises[0], expect: { layer: "save" } } as Op])).toContain(
      "at least one",
    );
  });

  test("a check with the same id replaces it in place; remove_check takes it away", () => {
    const changed = edited([...promises, { ...promises[0], says: "Save stays" } as Op]);
    expect(changed.checks?.map((c) => c.id)).toEqual(["save-shown", "retry-works", "title-reads"]);
    expect(changed.checks?.[0]?.says).toBe("Save stays");
    const gone = edited([{ op: "remove_check", id: "save-shown" }], changed);
    expect(gone.checks?.map((c) => c.id)).toEqual(["retry-works", "title-reads"]);
  });

  test("merge keeps checks each side added", () => {
    const base = sprout();
    const merged = mergeDocs(base, edited([promises[0] as Op]), edited([promises[1] as Op]));
    expect(merged.doc.checks?.map((c) => c.id).sort()).toEqual(["retry-works", "save-shown"]);
  });
});

const tiny = (children: Node[], links: DesignFile["links"] = []): DesignFile => ({
  format: 2,
  tokens: {
    modes: ["light", "dark"],
    set: {
      "color.ground": { type: "color", modes: { light: "#ffffff", dark: "#101014" } },
      "color.ink": { type: "color", modes: { light: "#111111", dark: "#5a5a60" } },
      "color.paper": { type: "color", value: "#fafafa" },
    },
  },
  pages: [
    {
      id: "p",
      name: "P",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: { id: "root", type: "frame", fill: "{color.ground}", children },
        },
      ],
    },
  ],
  links,
});

describe("findings that never block", () => {
  const kinds = (file: DesignFile) => findings(file).map((f) => [f.kind, f.layer, f.in.join(",")]);

  test("words below 4.5:1 against their ground, in the mode where they fall short", () => {
    const file = tiny([{ id: "hint", type: "text", text: "Fine print", color: "{color.ink}" }]);
    expect(kinds(file)).toEqual([["contrast", "hint", "default · dark"]]);
  });

  test("a ratio just under the line never reads as the line", () => {
    const file = tiny([{ id: "hint", type: "text", text: "Fine print", color: "#777777" }]);
    const says = findings(file)
      .filter((f) => f.kind === "contrast")
      .map((f) => f.says);
    expect(says).toContain("4.47:1 (needs 4.5:1)");
    for (const line of says) {
      const [, ratio, needs] = (line.match(/^([\d.]+):1 \(needs ([\d.]+):1\)$/) ?? []).map(Number);
      expect(ratio).toBeLessThan(needs ?? 0);
    }
  });

  test("a person's contrast check fails a ratio just under its line", () => {
    const file = edited(
      [
        {
          op: "check",
          id: "hint-reads",
          says: "The fine print reads",
          scope: { screen: "home" },
          expect: { layer: "hint", contrast: 4.5 },
        },
      ],
      tiny([{ id: "hint", type: "text", text: "Fine print", color: "#777777" }]),
    );
    const [result] = runChecks(file);
    expect(result?.result).toBe("failed");
    expect(result?.why?.join(" ")).toContain("4.47:1 (needs 4.5:1)");
  });

  test("a button-like frame with no link is unlinked; with one it isn't", () => {
    const button: Node = {
      id: "go",
      type: "frame",
      fill: "{color.paper}",
      radius: 12,
      h: 48,
      children: [{ id: "go-label", type: "text", text: "Continue", color: "{color.ink}" }],
    };
    const lone = findings(tiny([button])).filter((f) => f.kind === "unlinked");
    expect(lone.map((f) => f.layer)).toEqual(["go"]);
    const linked = tiny([button], [{ from: { screen: "home", layer: "go-label" }, to: null }]);
    expect(findings(linked).filter((f) => f.kind === "unlinked")).toEqual([]);
  });

  test("a disabled-looking control needs no link and no contrast", () => {
    const off: Node = {
      id: "go",
      type: "frame",
      fill: "{color.paper}",
      radius: 12,
      opacity: 0.4,
      children: [{ id: "go-label", type: "text", text: "Continue", color: "#dddddd" }],
    };
    expect(findings(tiny([off]))).toEqual([]);
  });

  test("a set touch target under 44 px on a press", () => {
    const file = tiny(
      [{ id: "close", type: "icon", icon: "x", size: 20, label: "Close", color: "{color.ink}" }],
      [{ from: { screen: "home", layer: "close" }, to: null }],
    );
    expect(findings(file).map((f) => [f.kind, f.says])).toEqual([
      ["touch", "20×20 px (44×44 needed)"],
    ]);
  });

  test("a raw colour a token already holds, named with its token", () => {
    const file = tiny([{ id: "card", type: "frame", fill: "#FAFAFA", h: 80 }]);
    expect(findings(file).map((f) => [f.kind, f.says])).toEqual([
      ["raw colour", "fill #FAFAFA is {color.paper}"],
    ]);
  });
});

describe("try's answer", () => {
  test("names and counts come first, findings and checks apart from what blocks", () => {
    const answer = tryAnswer(edited(promises), undefined);
    expect(Object.keys(answer).slice(0, 4)).toEqual(["routes", "findings", "checks", "fromLook"]);
    expect(answer.checks).toEqual({ passed: 3 });
    expect(answer.findings).toEqual({ contrast: 4, unlinked: 4 });
    expect(answer.fromLook).toBe(
      "Cut-off text and hugging sizes aren't checked here: look measures them.",
    );
    expect(answer.items?.[0]).toMatchObject({ check: "save-shown", result: "passed" });
  });

  test("each kind of finding shows a few examples; kind lists that kind whole", () => {
    const answer = tryAnswer(edited(promises), undefined);
    expect(answer.examples?.contrast).toHaveLength(3);
    expect(answer.examples?.unlinked?.[0]).toMatchObject({ at: expect.any(String) });
    expect(answer.items?.every((item) => "check" in item)).toBe(true);
    expect(answer.byKind).toMatch(/kind/);
    const unlinked = tryAnswer(edited(promises), undefined, 0, "unlinked");
    expect(unlinked.items).toHaveLength(4);
    expect(Object.keys(unlinked)).not.toContain("routes");
    expect(unlinked.examples).toBeUndefined();
  });

  test("items page by cursor and later pages carry only items", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      op: "check" as const,
      id: `c${i}`,
      says: `Promise ${i}`,
      scope: { screen: "today" },
      expect: { layer: "title", visible: true },
    }));
    const first = tryAnswer(edited(many), undefined);
    expect(first.items).toHaveLength(30);
    expect(first.cursor).toBe(30);
    const second = tryAnswer(edited(many), undefined, first.cursor);
    expect(Object.keys(second)).not.toContain("routes");
    expect(second.items?.[0]).toMatchObject({ check: "c30" });
    expect(sizeOf(first)).toBeLessThan(48 * 1024);
  });
});
