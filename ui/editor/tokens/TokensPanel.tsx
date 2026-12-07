// Nothing picked: the file's design system, edited by hand. Modes are columns, tokens
// are grouped by their name's first word, and every change is one `tokens` op, so it is
// one undo step and the board redraws in every mode at once.
import "./tokens.css";
import { ActionMenu, Button, ConfirmModal, SearchField, Tooltip, useActionMenu } from "@matter/ui";
import { type CSSProperties, useMemo, useState } from "react";
import type { Op } from "../../../src/model/edit.js";
import { effectiveTokens, tokenProvenance } from "../../../src/model/library-view.js";
import { starterPaint } from "../../../src/model/paint.js";
import type { DesignFile } from "../../../src/model/types.js";
import { libraryLabel } from "../components/model.js";
import { Glyph } from "../glyph.js";
import { AddForm, type Adding } from "./AddForm.js";
import { ModeHeads } from "./Modes.js";
import { addMode, removeMode, renameMode, valuesIn } from "./mode-ops.js";
import {
  addToken,
  type Change,
  type Checked,
  deleteToken,
  dependents,
  groupTokens,
  joinModes,
  layerUses,
  loopsOf,
  newKinds,
  renameToken,
  resetTokenOverride,
  setValue,
  splitByMode,
  starterToken,
} from "./model.js";
import { type RowProvenance, TokenRow } from "./TokenRow.js";
import { typedToken } from "./typed.js";

type Props = {
  readonly doc: DesignFile;
  /** The mode the board shows. */
  readonly mode: string;
  readonly onApply: (ops: readonly Op[], label: string) => string | undefined;
};

type Asking =
  | { readonly kind: "mode"; readonly mode: string }
  | { readonly kind: "token"; readonly name: string; readonly followers: readonly string[] };
type Problem = { readonly at: string; readonly text: string };

/** A long list gets a search field. */
const SEARCH_FROM = 12;

export function TokensPanel({ doc, mode, onApply }: Props) {
  const tokens = useMemo(() => effectiveTokens(doc), [doc]);
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<Adding | undefined>();
  const [renaming, setRenaming] = useState<string | undefined>();
  const [renamingMode, setRenamingMode] = useState<string | undefined>();
  const [asking, setAsking] = useState<Asking | undefined>();
  const [problem, setProblem] = useState<Problem | undefined>();
  const [fresh, setFresh] = useState<string | undefined>();
  const uses = useMemo(() => layerUses(doc), [doc]);
  const groups = useMemo(() => groupTokens(tokens, query), [tokens, query]);
  const count = Object.keys(tokens.set).length;

  /** Apply one change; a refusal stays beside what it was about. */
  const run = (at: string, change: Change | undefined): boolean => {
    if (!change) return true;
    const refused = onApply(change.ops, change.label);
    setProblem(refused ? { at, text: refused } : undefined);
    return !refused;
  };
  const runChecked = (at: string, checked: Checked): boolean => {
    if (!checked.ok) {
      setProblem({ at, text: checked.problem });
      return false;
    }
    return run(at, checked.change);
  };

  const add = (text: string, value: string): boolean => {
    if (adding === "mode") return runChecked("add", addMode(tokens, text));
    if (!adding) return false;
    const typed = value ? typedToken(tokens, adding, value) : undefined;
    if (typed && !typed.ok) {
      setProblem({ at: "add", text: typed.problem });
      return false;
    }
    const token = typed?.token ?? starterToken(tokens, adding, starterPaint.colour);
    const done = runChecked("add", addToken(tokens, text, token));
    if (done) {
      setFresh(text);
      const group = text.split(".")[0] ?? text;
      setClosed((current) => new Set([...current].filter((key) => key !== group)));
    }
    return done;
  };

  const remove = (name: string) => {
    const followers = dependents(tokens, name);
    if (followers.length) setAsking({ kind: "token", name, followers });
    else runChecked(name, deleteToken(doc, name, uses));
  };

  const toggle = (key: string) =>
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const columns = { "--tok-modes": tokens.modes.length } as CSSProperties;
  return (
    <div
      className="screens-inspector screens-tok"
      style={columns}
      data-dense={tokens.modes.length > 2 || undefined}
    >
      <header className="screens-tok-head">
        <h2 className="screens-tok-title">Tokens</h2>
        <AddMenu
          onPick={(kind) => {
            setAdding(kind);
            setProblem(undefined);
          }}
        />
      </header>
      {count > SEARCH_FROM && (
        <div className="screens-tok-search">
          <SearchField label="Search tokens" value={query} onValue={setQuery} />
        </div>
      )}
      {adding && (
        <AddForm
          kind={adding}
          problem={problem?.at === "add" ? problem.text : undefined}
          onAdd={(text, value) => {
            if (add(text, value)) setAdding(undefined);
          }}
          onCancel={() => {
            setAdding(undefined);
            setProblem(undefined);
          }}
        />
      )}
      <ModeHeads
        modes={tokens.modes}
        shown={mode}
        renaming={renamingMode}
        onStartRename={setRenamingMode}
        onRename={(from, to) => {
          setRenamingMode(undefined);
          if (to && to !== from) runChecked("modes", renameMode(doc, from, to));
        }}
        onRemove={(item) => setAsking({ kind: "mode", mode: item })}
      />
      {problem?.at === "modes" && (
        <p className="screens-tok-problem" data-wide="" role="alert">
          {problem.text}
        </p>
      )}
      {groups.length === 0 && (
        <p className="screens-tok-empty">
          {count === 0 ? "No tokens yet. Add a colour to start the palette." : "No token matches."}
        </p>
      )}
      {groups.map((group) => {
        const open = query !== "" || !closed.has(group.key);
        return (
          <section key={group.key} className="screens-tok-group" aria-label={group.title}>
            <button
              type="button"
              className="screens-tok-group-head"
              aria-expanded={open}
              onClick={() => toggle(group.key)}
            >
              <span className="screens-tok-group-title">
                <Glyph name={open ? "chevron-down" : "chevron-right"} size={12} />
                <span>{group.title}</span>
              </span>
              {/* Each group names its columns, so a value's mode reads without scrolling up. */}
              {open &&
                tokens.modes.length > 1 &&
                tokens.modes.map((mode) => (
                  <span key={mode} className="screens-tok-group-mode" aria-hidden="true">
                    {mode}
                  </span>
                ))}
            </button>
            {open && (
              <ul className="screens-tok-rows">
                {group.names.map((name) => {
                  const token = tokens.set[name];
                  if (!token) return null;
                  const from = tokenProvenance(doc, name);
                  const provenance: RowProvenance =
                    from?.kind === "library"
                      ? { kind: "library", label: libraryLabel(doc, from.kit) }
                      : from?.kind === "overrides"
                        ? { kind: "overrides", label: libraryLabel(doc, from.kit) }
                        : { kind: "local" };
                  return (
                    <TokenRow
                      key={name}
                      fresh={fresh === name}
                      onSeen={() => setFresh(undefined)}
                      name={name}
                      shortName={
                        name.startsWith(`${group.key}.`) ? name.slice(group.key.length + 1) : name
                      }
                      token={token}
                      tokens={tokens}
                      uses={uses.get(name) ?? 0}
                      loops={token.type === "color" ? loopsOf(tokens, name) : new Set([name])}
                      renaming={renaming === name}
                      problem={problem?.at === name ? problem.text : undefined}
                      provenance={provenance}
                      acts={{
                        setValue: (at, value) => run(name, setValue(tokens, name, at, value)),
                        startRename: () => setRenaming(name),
                        endRename: () => setRenaming(undefined),
                        rename: (to) => {
                          setRenaming(undefined);
                          if (to !== name) runChecked(name, renameToken(doc, name, to));
                        },
                        split: () => run(name, splitByMode(tokens, name)),
                        join: () => run(name, joinModes(tokens, name)),
                        remove: () => remove(name),
                        reset: () => run(name, resetTokenOverride(doc, name)),
                      }}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {asking?.kind === "mode" && (
        <ConfirmModal
          title={`Remove ${asking.mode}?`}
          body={removeWords(doc, asking.mode)}
          destructive
          confirmLabel="Remove mode"
          onConfirm={() => {
            setAsking(undefined);
            runChecked("modes", removeMode(doc, asking.mode));
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asking?.kind === "token" && (
        <ConfirmModal
          title={`Delete ${asking.name}?`}
          body={`${asking.followers.join(", ")} ${asking.followers.length === 1 ? "points" : "point"} at it and will keep its value.`}
          destructive
          confirmLabel="Delete"
          onConfirm={() => {
            setAsking(undefined);
            runChecked(asking.name, deleteToken(doc, asking.name, uses));
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}

/** What removing a mode takes away, said plainly. */
function removeWords(doc: DesignFile, mode: string): string {
  const count = valuesIn(doc.tokens, mode);
  const values =
    count === 0
      ? `No token has a value of its own in ${mode}.`
      : `${count === 1 ? "One token's value" : `${count} tokens' values`} in ${mode} go with it.`;
  const pinned = doc.pages
    .flatMap((page) => page.screens)
    .filter((screen) => screen.mode === mode)
    .map((screen) => screen.name);
  if (!pinned.length) return values;
  return `${values} ${pinned.join(", ")} will show the board's mode again.`;
}

function AddMenu({ onPick }: { onPick: (kind: Adding) => void }) {
  const menu = useActionMenu();
  return (
    <>
      <Tooltip label="Add a token or mode">
        <Button
          size="sm"
          variant="ghost"
          aria-label="Add a token or mode"
          className="screens-insp-glyph"
          icon={<Glyph name="plus" />}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu
        menu={menu}
        label="Add"
        groups={[
          newKinds.map((kind) => ({ label: kind.label, onSelect: () => onPick(kind.type) })),
          [{ label: "Mode", onSelect: () => onPick("mode") }],
        ]}
      />
    </>
  );
}
