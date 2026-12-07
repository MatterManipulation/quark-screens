// Find and replace over the board: words, a {token}, a component or a picture. Enter steps
// through every use (Shift+Enter back), the board follows; Replace changes the one shown,
// Replace all every use in the file, each one undo step.
import { Button, SearchField, TextField, Tooltip } from "@matter/ui";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Op } from "../../src/model/edit.js";
import { screenById } from "../../src/model/edit.js";
import { effectiveComponents, withLibraries } from "../../src/model/library-view.js";
import { replaceOne } from "../../src/model/replace.js";
import type { DesignFile } from "../../src/model/types.js";
import { classify, findUses, type Use } from "../../src/model/uses.js";
import { Glyph } from "./glyph.js";

type Props = {
  readonly doc: DesignFile;
  /** Show one use on the board. */
  readonly onGo: (use: Use) => void;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
  readonly onClose: () => void;
};

/** Where a use is, as the person reads it: "Home · Failed", "Button component". */
export function placeOf(doc: DesignFile, use: Use): string {
  if (!use.screen)
    return `${effectiveComponents(doc)?.[use.component ?? ""]?.name ?? use.component} component`;
  const screen = screenById(doc, use.screen);
  const state = use.state ? screen?.states?.find((item) => item.id === use.state)?.name : undefined;
  return [screen?.name ?? use.screen, state].filter(Boolean).join(" · ");
}

/** The step after `index` among `count` uses, wrapping both ways. */
export function stepped(index: number, count: number, by: 1 | -1): number {
  return count ? (index + by + count) % count : 0;
}

export function FindBar({ doc, onGo, onApply, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const [next, setNext] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();
  const view = withLibraries(doc);
  const parsed = useMemo(() => (trimmed ? classify(view, trimmed) : undefined), [view, trimmed]);
  const kind = parsed?.kind;
  const uses = useMemo(() => (parsed ? findUses(view, parsed) : []), [view, parsed]);
  const editableUses = useMemo(() => (parsed ? findUses(doc, parsed) : []), [doc, parsed]);
  const at = uses.length ? Math.min(index, uses.length - 1) : 0;
  const current = uses[at];
  const canReplace = kind === "text" || kind === "token";
  const hasReadOnlyMatches = uses.length > editableUses.length;

  useEffect(() => field.current?.focus(), []);
  // The board follows the use shown, once per change of search or step.
  const shownKey = current ? `${query}/${at}/${current.screen}/${current.layer}` : "";
  const go = useRef(onGo);
  go.current = onGo;
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the step, not every redraw
  useEffect(() => {
    if (current && shownKey) go.current(current);
  }, [shownKey]);

  const step = (by: 1 | -1) => setIndex(stepped(at, uses.length, by));
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && !query) onClose();
  };
  const replaceShown = () => {
    if (!current) return;
    const op = replaceOne(doc, current, trimmed, next);
    if (op) onApply([op], "Replace");
  };
  const replaceAll = () => {
    if (!editableUses.length) return;
    onApply([{ op: "replace", find: trimmed, with: next }], "Replace all");
  };
  const tokenWanted = kind === "token" && next !== "" && !/^\{[^{}]+\}$/.test(next);

  return (
    <search className="screens-find" aria-label="Find and replace">
      <div className="screens-find-row">
        <SearchField
          ref={field}
          label="Find"
          placeholder="Words or {token}"
          value={query}
          onValue={(value) => {
            setQuery(value);
            setIndex(0);
          }}
          onKeyDown={keys}
          className="screens-find-field"
        />
        <span className="screens-find-place" role="status">
          {query.trim() === "" ? "" : current ? `${at + 1} of ${uses.length}` : "Nothing uses it"}
        </span>
        <Tooltip label="Previous">
          <Button
            size="sm"
            icon={<Glyph name="chevron-up" />}
            aria-label="Previous"
            disabled={uses.length < 2}
            onClick={() => step(-1)}
          />
        </Tooltip>
        <Tooltip label="Next">
          <Button
            size="sm"
            icon={<Glyph name="chevron-down" />}
            aria-label="Next"
            disabled={uses.length < 2}
            onClick={() => step(1)}
          />
        </Tooltip>
        <Tooltip label={replacing ? "Hide replace" : "Replace"}>
          <Button
            size="sm"
            icon={<Glyph name="replace" />}
            aria-label="Replace"
            aria-pressed={replacing}
            onClick={() => setReplacing((open) => !open)}
          />
        </Tooltip>
        <Tooltip label="Close">
          <Button size="sm" icon={<Glyph name="x" />} aria-label="Close find" onClick={onClose} />
        </Tooltip>
      </div>
      {current && <p className="screens-find-where">{placeOf(doc, current)}</p>}
      {replacing && (
        <div className="screens-find-row">
          <TextField
            // Opening Replace is asking to type the new words.
            autoFocus
            aria-label="Replace with"
            placeholder={kind === "token" ? "{color.text}" : "Replace with"}
            value={next}
            onChange={(event) => setNext(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                replaceShown();
              }
            }}
            className="screens-find-field"
          />
          <Button
            size="sm"
            disabled={!canReplace || !current?.screen || tokenWanted}
            onClick={replaceShown}
          >
            Replace
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!canReplace || !editableUses.length || tokenWanted}
            onClick={replaceAll}
          >
            {hasReadOnlyMatches && editableUses.length > 0
              ? `Replace all (${editableUses.length})`
              : "Replace all"}
          </Button>
        </div>
      )}
      {replacing && !canReplace && kind && (
        <p className="screens-find-where">Replace changes words or a token.</p>
      )}
      {replacing && canReplace && hasReadOnlyMatches && (
        <p className="screens-find-where">
          {editableUses.length === 0
            ? "Matches are only in read-only linked libraries."
            : `Replace all updates ${editableUses.length} local ${editableUses.length === 1 ? "match" : "matches"}; linked libraries are read-only.`}
        </p>
      )}
      {tokenWanted && <p className="screens-find-where">Give a token, like {"{color.text}"}.</p>}
    </search>
  );
}
