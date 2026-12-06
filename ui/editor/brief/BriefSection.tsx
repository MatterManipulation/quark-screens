// Nothing picked: the design's brief above its tokens. Goals, tone and the decisions made,
// each line typed in place; an agent's lines are marked as its own, apart from the person's.
// Every change is one `brief` op, so it is one undo step.
import "./brief.css";
import { Button, Icon, TextField, Tooltip } from "@matter/ui";
import { useState } from "react";
import type { Op } from "../../../src/model/edit.js";
import type { Brief } from "../../../src/model/types.js";
import { limits } from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";
import { useDraft } from "../inspector/useDraft.js";
import { type BriefChange, decisionChange, goalChange, toneChange } from "./brief-ops.js";

/** Stable keys for lines by their words: a repeated line counts its copies. */
function lineKeys(lines: readonly string[]): readonly string[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const n = seen.get(line) ?? 0;
    seen.set(line, n + 1);
    return `${line}#${n}`;
  });
}

type Props = {
  readonly brief: Brief | undefined;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
};

export function BriefSection({ brief, onApply }: Props) {
  const [open, setOpen] = useState(brief !== undefined);
  const [problem, setProblem] = useState<string | undefined>();
  const run = (change: BriefChange | undefined) => {
    if (change) setProblem(onApply(change.ops, change.label));
  };
  const goals = brief?.goals ?? [];
  const decisions = brief?.decisions ?? [];
  const goalKeys = lineKeys(goals);
  const decisionKeys = lineKeys(decisions.map((item) => `${item.at}/${item.text}`));

  return (
    <section className="screens-brief" aria-label="Brief">
      <button
        type="button"
        className="screens-brief-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="screens-brief-title">Brief</span>
        <Glyph name={open ? "chevron-down" : "chevron-right"} size={12} />
      </button>
      {open && (
        <div className="screens-brief-body">
          <h3 className="screens-brief-label">Goals</h3>
          <ul className="screens-brief-lines">
            {goals.map((goal, index) => (
              <Line
                key={goalKeys[index]}
                text={goal}
                label={`Goal ${index + 1}`}
                removeLabel="Remove goal"
                onCommit={(text) => run(goalChange(brief, index, text))}
              />
            ))}
            {goals.length < limits.goals && (
              <Line
                key={`new/${goals.length}`}
                text=""
                label="New goal"
                placeholder="Add a goal"
                onCommit={(text) => run(goalChange(brief, goals.length, text))}
              />
            )}
          </ul>
          <h3 className="screens-brief-label">Tone</h3>
          <ul className="screens-brief-lines">
            <Line
              text={brief?.tone ?? ""}
              label="Tone"
              placeholder="Say the tone in a few words"
              onCommit={(text) => run(toneChange(brief, text))}
            />
          </ul>
          <h3 className="screens-brief-label">Decisions</h3>
          <ul className="screens-brief-lines">
            {decisions.map((decision, index) => (
              <Line
                key={decisionKeys[index]}
                text={decision.text}
                label={`Decision ${index + 1}`}
                removeLabel="Remove decision"
                by={decision.by === "agent" ? "Agent" : undefined}
                onCommit={(text) => run(decisionChange(brief, index, text, Date.now()))}
              />
            ))}
            <Line
              key={`new/${decisions.length}`}
              text=""
              label="New decision"
              placeholder="Add a decision"
              onCommit={(text) => run(decisionChange(brief, decisions.length, text, Date.now()))}
            />
          </ul>
          {problem && (
            <p className="screens-brief-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** One line typed in place: Enter or leaving keeps it, Escape puts it back. */
function Line({
  text,
  label,
  placeholder,
  removeLabel,
  by,
  onCommit,
}: {
  readonly text: string;
  readonly label: string;
  readonly placeholder?: string;
  /** Lines that can go have a remove button; the new line and the tone don't. */
  readonly removeLabel?: string;
  /** Who wrote it, when that isn't the person. */
  readonly by?: string;
  readonly onCommit: (text: string) => void;
}) {
  const draft = useDraft(text, label, onCommit);
  return (
    <li className="screens-brief-line" data-by={by ? "agent" : undefined}>
      <TextField
        size="sm"
        className="screens-brief-input"
        aria-label={label}
        placeholder={placeholder}
        maxLength={limits.line}
        value={draft.text}
        onFocus={draft.onFocus}
        onBlur={draft.onBlur}
        onChange={(event) => draft.setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            draft.revert();
            event.currentTarget.blur();
          }
        }}
      />
      {by && <span className="screens-brief-by">{by}</span>}
      {removeLabel && (
        <Tooltip label={removeLabel}>
          <Button
            size="xs"
            variant="ghost"
            className="screens-brief-remove"
            aria-label={removeLabel}
            icon={<Icon name="close" />}
            onClick={() => onCommit("")}
          />
        </Tooltip>
      )}
    </li>
  );
}
