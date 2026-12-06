// Options on one base and the brief: the pure rules the tools and the window share.
import { describe, expect, test } from "vitest";
import { briefAnswer, withDecision } from "../src/model/brief.js";
import { applyOps, type Op } from "../src/model/edit.js";
import { mergeDocs } from "../src/model/merge.js";
import {
  boundaryProblem,
  brokenBoundary,
  EARLIER,
  pickOption,
  targetOption,
} from "../src/model/options.js";
import { type DesignFile, limits } from "../src/model/types.js";
import { checkFile } from "../src/model/validate.js";

const base: DesignFile = {
  format: 2,
  tokens: {
    modes: ["light"],
    set: {
      "color.ink": { type: "color", value: "#111111" },
      "color.paper": { type: "color", value: "#ffffff" },
    },
  },
  pages: [
    {
      id: "main",
      name: "Main",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [
              { id: "title", type: "text", text: "Studio desk" },
              { id: "dock", type: "frame", gap: 8 },
            ],
          },
          states: [{ id: "busy", name: "Busy", delta: {} }],
        },
      ],
    },
  ],
};

function run(doc: DesignFile, ops: readonly Op[], by: "person" | "agent" = "person", now = 1000) {
  const done = applyOps(doc, ops, { by, now });
  if (!done.ok) throw new Error(JSON.stringify(done.problems));
  return done.file;
}
function refusal(doc: DesignFile, ops: readonly Op[], by: "person" | "agent" = "person") {
  const done = applyOps(doc, ops, { by, now: 1 });
  if (done.ok) throw new Error("expected a refusal");
  return done.problems[0]?.message ?? "";
}

describe("the brief op", () => {
  test("an agent writes goals and tone, and its decision line is marked as the agent's", () => {
    const doc = run(
      base,
      [
        {
          op: "brief",
          goals: ["  Pair a desk   in one step ", "Calm"],
          tone: "Quiet, warm",
          decision: "Kept the dock: Mira asked for it",
        },
      ],
      "agent",
      5000,
    );
    expect(doc.brief).toEqual({
      goals: ["Pair a desk in one step", "Calm"],
      tone: "Quiet, warm",
      decisions: [{ text: "Kept the dock: Mira asked for it", by: "agent", at: 5000 }],
    });
    expect(checkFile(doc).ok).toBe(true);
    expect(briefAnswer(doc)).toMatchObject({
      goals: ["Pair a desk in one step", "Calm"],
      decisions: [{ by: "agent", on: "1970-01-01" }],
    });
  });

  test("only the person rewrites the decision log; an agent adds lines", () => {
    const withLine = run(base, [{ op: "brief", decision: "Picked B · Bold" }], "person", 9);
    expect(refusal(withLine, [{ op: "brief", decisions: [] }], "agent")).toMatch(
      /decisions: the log is the person's/,
    );
    const cleared = run(withLine, [{ op: "brief", decisions: [] }]);
    expect(cleared.brief).toBeUndefined();
  });

  test("lines are checked: empty, too long, too many", () => {
    expect(refusal(base, [{ op: "brief", goals: [" "] }])).toMatch(/goals\[0\]/);
    expect(refusal(base, [{ op: "brief", tone: "x".repeat(limits.line + 1) }])).toMatch(/tone/);
    expect(
      refusal(base, [{ op: "brief", goals: Array.from({ length: limits.goals + 1 }, () => "g") }]),
    ).toMatch(/goals/);
    expect(refusal(base, [{ op: "brief" }])).toMatch(/Give goals, tone, decision or decisions/);
  });

  test("a stored brief is checked when the file is read", () => {
    const bad = { ...base, brief: { goals: "Calm", decisions: [] } };
    const checked = checkFile(bad);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.problems[0]?.at).toBe("brief");
    const odd = { ...base, brief: { goals: [], decisions: [{ text: "x", by: "robot", at: 1 }] } };
    expect(checkFile(odd).ok).toBe(false);
  });

  test("a full log drops its oldest line for a new one", () => {
    let doc = base;
    for (let at = 0; at <= limits.decisions; at++)
      doc = withDecision(doc, `Line ${at}`, "agent", at);
    expect(doc.brief?.decisions).toHaveLength(limits.decisions);
    expect(doc.brief?.decisions[0]?.text).toBe("Line 1");
    expect(doc.brief?.decisions.at(-1)?.text).toBe(`Line ${limits.decisions}`);
  });
});

describe("the brief merges as one unit", () => {
  const ours = withDecision(base, "Picked A", "person", 1);
  test("ours when only ours changed it", () => {
    const merged = mergeDocs(base, ours, base);
    expect(merged.doc.brief).toEqual(ours.brief);
    expect(merged.clashes).toEqual([]);
  });
  test("theirs when only theirs changed it", () => {
    const theirs = withDecision(base, "Their line", "person", 2);
    expect(mergeDocs(base, base, theirs).doc.brief).toEqual(theirs.brief);
  });
  test("a clash when both changed it differently; ours wins", () => {
    const theirs = withDecision(base, "Their line", "person", 2);
    const merged = mergeDocs(base, ours, theirs);
    expect(merged.doc.brief).toEqual(ours.brief);
    expect(merged.clashes).toEqual(["the brief"]);
  });
});

describe("option sets", () => {
  const changed = run(base, [
    { op: "set", screen: "home", layers: ["title"], fields: { size: 20 } },
  ]);

  test("without a name an edit writes the one change, started from the base", () => {
    const first = targetOption([], undefined, base);
    expect(first).toEqual({ kind: "write", options: [{ name: "", doc: base }], index: 0 });
  });

  test("a new named option starts from the base; an earlier unnamed change is kept as Earlier", () => {
    const target = targetOption([{ name: "", doc: changed }], " B · Bold ", base);
    expect(target).toEqual({
      kind: "write",
      options: [
        { name: EARLIER, doc: changed },
        { name: "B · Bold", doc: base },
      ],
      index: 1,
    });
  });

  test("an option is found by name in any case; a fourth is refused; unnamed needs a name", () => {
    const options = [
      { name: "A · Calm", doc: changed },
      { name: "B · Bold", doc: base },
      { name: "C · Dense", doc: base },
    ];
    expect(targetOption(options, "b · bold", base)).toMatchObject({ kind: "write", index: 1 });
    expect(targetOption(options, "D · Loud", base)).toMatchObject({
      kind: "refuse",
      problem: expect.stringMatching(/you have 3 already \(A · Calm, B · Bold, C · Dense\)/),
    });
    expect(targetOption(options.slice(0, 2), undefined, base)).toMatchObject({
      kind: "refuse",
      problem: expect.stringMatching(/name the one to change/),
    });
    expect(targetOption(options, "x".repeat(limits.optionName + 1), base).kind).toBe("refuse");
  });

  test("pickOption follows the name, else the first", () => {
    const options = [{ name: "A" }, { name: "B" }];
    expect(pickOption(options, "B")).toEqual({ name: "B" });
    expect(pickOption(options, "gone")).toEqual({ name: "A" });
  });
});

describe("an option's boundary", () => {
  test("names must be layers, screens, components or tokens of the base", () => {
    expect(boundaryProblem(base, ["dock", "color.ink", "home"])).toBeUndefined();
    expect(boundaryProblem(base, ["dock", "nav"])).toMatch(/nav isn't a layer/);
  });

  test("a changed token, layer or a layer changed only in a state breaks it", () => {
    const names = ["dock", "color.ink", "color.paper"];
    expect(brokenBoundary(base, base, names)).toEqual([]);
    const recoloured = run(base, [
      { op: "tokens", set: { "color.ink": { type: "color", value: "#222222" } } },
    ]);
    expect(brokenBoundary(base, recoloured, names)).toEqual(["color.ink"]);
    const busyDock = run(base, [
      { op: "set", screen: "home", state: "busy", layers: ["dock"], fields: { gap: 12 } },
    ]);
    expect(brokenBoundary(base, busyDock, names)).toEqual(["dock"]);
    const titleOnly = run(base, [
      { op: "set", screen: "home", layers: ["title"], fields: { text: "Mira's desk" } },
    ]);
    expect(brokenBoundary(base, titleOnly, names)).toEqual([]);
  });
});
