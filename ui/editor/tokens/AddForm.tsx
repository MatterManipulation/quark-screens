// A new token or mode: its name, then (Tab) its value, then Enter. The form scrolls into
// view where it opens, so a panel scrolled far down still shows it.
import { Button, TextField } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import type { TokenType } from "../../../src/model/types.js";
import { newKinds } from "./model.js";
import { valueHints } from "./typed.js";

export type Adding = TokenType | "mode";

export function AddForm({
  kind,
  problem,
  onAdd,
  onCancel,
}: {
  kind: Adding;
  problem: string | undefined;
  /** The name, and the value typed beside it (empty: the kind's starting value). */
  onAdd: (name: string, value: string) => void;
  onCancel: () => void;
}) {
  const found = kind === "mode" ? undefined : newKinds.find((item) => item.type === kind);
  const hint = kind === "mode" ? undefined : valueHints[kind];
  const [text, setText] = useState(found?.stem ?? "");
  const [value, setValue] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setText(found?.stem ?? "");
    setValue("");
    form.current?.scrollIntoView({ block: "nearest" });
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [found?.stem]);
  const title = kind === "mode" ? "New mode" : `New ${found?.label.toLowerCase() ?? "token"}`;
  const keys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onAdd(text.trim(), value.trim());
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };
  return (
    <form
      ref={form}
      className="screens-tok-add"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onAdd(text.trim(), value.trim());
      }}
    >
      <label className="screens-tok-add-title" htmlFor="screens-tok-add-name">
        {title}
      </label>
      <div className="screens-tok-add-row">
        <TextField
          ref={input}
          id="screens-tok-add-name"
          size="sm"
          mono
          invalid={problem !== undefined && !problem.startsWith("Value")}
          placeholder={kind === "mode" ? "Mode name" : "Token name"}
          spellCheck={false}
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={keys}
        />
        {hint !== undefined && (
          <TextField
            size="sm"
            mono
            className="screens-tok-add-value"
            aria-label="Value"
            invalid={problem?.startsWith("Value") || undefined}
            placeholder={hint}
            spellCheck={false}
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={keys}
          />
        )}
      </div>
      <div className="screens-tok-add-actions">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" type="submit">
          Add
        </Button>
      </div>
      {problem && (
        <p className="screens-tok-problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
