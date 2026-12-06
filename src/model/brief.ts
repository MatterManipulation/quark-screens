// The brief: goals, tone and the decision log kept with the design. Agents write it with
// the `brief` op and read it with `read` (brief: true); the window edits the same lines.
// A decision says who made it, so an agent's assumptions stay apart from the person's choices.
import type { Brief, Decision, DesignFile } from "./types.js";
import { limits } from "./types.js";

export type BriefOp = {
  readonly op: "brief";
  /** The whole list of goals, replacing the old one. */
  readonly goals?: readonly string[];
  /** The tone in a few words, or null to clear it. */
  readonly tone?: string | null;
  /** One decision line, added at the end by whoever sends the op. */
  readonly decision?: string;
  /** The whole decision log (the window's hand edits); agents add lines with `decision`. */
  readonly decisions?: readonly Decision[];
};

export type Author = Decision["by"];

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const length = (text: string) => [...text].length;

/** One line as kept: single spaces, no ends, no control characters. */
export function cleanLine(text: string): string {
  return Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? " " : ch;
  })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function lineProblem(text: unknown, what: string): string | undefined {
  if (typeof text !== "string" || !cleanLine(text))
    return `${what}: give a line of words, not empty.`;
  if (length(text) > limits.line) return `${what}: keep it to ${limits.line} characters.`;
}

function decisionProblem(value: unknown, at: string): string | undefined {
  if (!record(value)) return `${at}: give { text, by, at }.`;
  const text = lineProblem(value.text, `${at}.text`);
  if (text) return text;
  if (value.by !== "person" && value.by !== "agent") return `${at}.by: give person or agent.`;
  if (typeof value.at !== "number" || !Number.isFinite(value.at) || value.at < 0)
    return `${at}.at: give the time in ms.`;
}

/** What is wrong with a stored brief, or undefined. */
export function briefProblem(value: unknown): string | undefined {
  if (!record(value)) return "brief: give { goals, tone?, decisions }.";
  const extra = Object.keys(value).find((key) => !["goals", "tone", "decisions"].includes(key));
  if (extra) return `brief: ${extra} isn't part of a brief.`;
  if (!Array.isArray(value.goals) || value.goals.length > limits.goals)
    return `brief.goals: give up to ${limits.goals} goals.`;
  for (const [index, goal] of value.goals.entries()) {
    const problem = lineProblem(goal, `brief.goals[${index}]`);
    if (problem) return problem;
  }
  if (value.tone !== undefined) {
    const problem = lineProblem(value.tone, "brief.tone");
    if (problem) return problem;
  }
  if (!Array.isArray(value.decisions) || value.decisions.length > limits.decisions)
    return `brief.decisions: give up to ${limits.decisions} lines.`;
  for (const [index, decision] of value.decisions.entries()) {
    const problem = decisionProblem(decision, `brief.decisions[${index}]`);
    if (problem) return problem;
  }
}

/** The file with this brief; an empty brief is dropped. */
function withBrief(file: DesignFile, brief: Brief): DesignFile {
  const { brief: _old, ...rest } = file;
  const empty = !brief.goals.length && brief.tone === undefined && !brief.decisions.length;
  return empty ? rest : { ...rest, brief };
}

/** The log with one more line; the oldest go once it is full. */
function appended(decisions: readonly Decision[], decision: Decision): readonly Decision[] {
  return [...decisions, decision].slice(-limits.decisions);
}

/** The file with one decision line added at the end (Keep of an option records one). */
export function withDecision(file: DesignFile, text: string, by: Author, at: number): DesignFile {
  const brief = file.brief ?? { goals: [], decisions: [] };
  const line = [...cleanLine(text)].slice(0, limits.line).join("");
  return withBrief(file, {
    ...brief,
    decisions: appended(brief.decisions, { text: line, by, at }),
  });
}

/** Apply a brief op as `by` at `now`; a problem in the op's own words, or the new file. */
export function applyBrief(
  file: DesignFile,
  op: BriefOp,
  by: Author,
  now: number,
): { readonly file: DesignFile } | { readonly problem: string } {
  if (
    op.goals === undefined &&
    op.tone === undefined &&
    op.decision === undefined &&
    op.decisions === undefined
  )
    return { problem: "Give goals, tone, decision or decisions." };
  let brief: Brief = file.brief ?? { goals: [], decisions: [] };
  if (op.goals !== undefined) {
    if (op.goals.length > limits.goals) return { problem: `goals: give up to ${limits.goals}.` };
    for (const [index, goal] of op.goals.entries()) {
      const problem = lineProblem(goal, `goals[${index}]`);
      if (problem) return { problem };
    }
    brief = { ...brief, goals: op.goals.map(cleanLine) };
  }
  if (op.tone !== undefined) {
    if (op.tone === null || !cleanLine(op.tone)) {
      const { tone: _tone, ...rest } = brief;
      brief = rest;
    } else {
      const problem = lineProblem(op.tone, "tone");
      if (problem) return { problem };
      brief = { ...brief, tone: cleanLine(op.tone) };
    }
  }
  if (op.decisions !== undefined) {
    if (by !== "person")
      return { problem: "decisions: the log is the person's; add a line with decision." };
    if (op.decisions.length > limits.decisions)
      return { problem: `decisions: give up to ${limits.decisions} lines.` };
    for (const [index, decision] of op.decisions.entries()) {
      const problem = decisionProblem(decision, `decisions[${index}]`);
      if (problem) return { problem };
    }
    brief = {
      ...brief,
      decisions: op.decisions.map((item) => ({ ...item, text: cleanLine(item.text) })),
    };
  }
  if (op.decision !== undefined) {
    const problem = lineProblem(op.decision, "decision");
    if (problem) return { problem };
    brief = {
      ...brief,
      decisions: appended(brief.decisions, { text: cleanLine(op.decision), by, at: now }),
    };
  }
  return { file: withBrief(file, brief) };
}

/** The brief as an agent reads it: dates, and who decided each line. */
export function briefAnswer(file: DesignFile) {
  const brief = file.brief;
  if (!brief)
    return {
      brief: "none yet",
      next: 'Write one: {"op":"brief","goals":[…],"tone"?,"decision"?}.',
    };
  return {
    goals: brief.goals,
    ...(brief.tone !== undefined && { tone: brief.tone }),
    decisions: brief.decisions.map((item) => ({
      text: item.text,
      by: item.by,
      on: new Date(item.at).toISOString().slice(0, 10),
    })),
  };
}
