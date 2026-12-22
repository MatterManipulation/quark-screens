// One token: its name (renamed in place, faint when no layer uses it), and its value
// in each mode's column, or once across them all when every mode shares it.

import {
  ActionMenu,
  Button,
  type MenuGroups,
  RenameField,
  Tooltip,
  useActionMenu,
} from "@matter/ui";
import { useEffect, useRef } from "react";
import { familyStack } from "../../../src/model/style.js";
import { tokenPath, tokenValue } from "../../../src/model/tokens.js";
import type { Token, Tokens, TokenValue } from "../../../src/model/types.js";
import { Glyph } from "../glyph.js";
import { tokenLabel } from "../inspector/values.js";
import { ColorCell } from "./ColorCell.js";
import { isShared, ownIn } from "./model.js";
import { TextCell } from "./parts.js";
import { FontCell, TypeCell } from "./TypeCell.js";

export type RowActs = {
  readonly setValue: (mode: string | undefined, value: TokenValue) => void;
  readonly rename: (to: string) => void;
  readonly startRename: () => void;
  readonly endRename: () => void;
  readonly split: () => void;
  readonly join: () => void;
  readonly remove: () => void;
  readonly reset?: () => void;
};

export type RowProvenance =
  | { readonly kind: "local" }
  | { readonly kind: "library"; readonly label: string }
  | { readonly kind: "overrides"; readonly label: string };

type Props = {
  readonly name: string;
  /** The name less its group's word ("text-muted" in Colours). */
  readonly shortName: string;
  readonly token: Token;
  readonly tokens: Tokens;
  readonly uses: number;
  readonly loops: ReadonlySet<string>;
  readonly renaming: boolean;
  readonly problem: string | undefined;
  readonly acts: RowActs;
  readonly provenance?: RowProvenance;
  /** Just added: scroll to it and put the keyboard on its value. */
  readonly fresh: boolean;
  readonly onSeen: () => void;
};

const plural = (count: number) => (count === 1 ? "1 layer uses it" : `${count} layers use it`);

export function TokenRow(props: Props) {
  const {
    name,
    shortName,
    token,
    tokens,
    uses,
    renaming,
    problem,
    acts,
    provenance,
    fresh,
    onSeen,
  } = props;
  const menu = useActionMenu();
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!fresh) return;
    row.current?.scrollIntoView({ block: "nearest" });
    row.current?.querySelector<HTMLElement>(".screens-tok-value, .screens-tok-input")?.focus();
    onSeen();
  }, [fresh, onSeen]);
  const shared = isShared(token);
  const many = tokens.modes.length > 1;
  const kept = uses > 0 ? plural(uses) : false;
  const isLocal = !provenance || provenance.kind === "local";
  const isOverride = provenance?.kind === "overrides";
  const groups: MenuGroups = isLocal
    ? [
        [
          { label: "Rename…", onSelect: acts.startRename },
          ...(many
            ? [
                shared
                  ? { label: "Vary by mode", onSelect: acts.split }
                  : { label: "Use one value in every mode", onSelect: acts.join },
              ]
            : []),
        ],
        [{ label: "Delete", danger: true, disabled: kept, onSelect: acts.remove }],
      ]
    : [
        ...(many
          ? [
              [
                shared
                  ? { label: "Vary by mode", onSelect: acts.split }
                  : { label: "Use one value in every mode", onSelect: acts.join },
              ],
            ]
          : []),
        ...(isOverride && acts.reset
          ? [[{ label: `Reset to ${provenance.label}`, onSelect: acts.reset }]]
          : []),
      ];
  const hasMenu = groups.length > 0;
  const sample = token.type === "typography" ? sampleStyle(tokens, name) : undefined;
  return (
    <li
      ref={row}
      className="screens-tok-row"
      data-shared={shared || undefined}
      data-provenance={provenance && provenance.kind !== "local" ? provenance.kind : undefined}
      {...(hasMenu ? menu.target : {})}
    >
      <div className="screens-tok-name">
        {renaming && isLocal ? (
          <RenameField
            name={name}
            label="Token name"
            className="screens-tok-rename"
            onDone={(next) => (next ? acts.rename(next) : acts.endRename())}
          />
        ) : (
          <>
            <div className="screens-tok-name-stack">
              {uses === 0 ? (
                // Unused reads quieter, and says so on hover.
                <Tooltip label="No layer uses this">
                  <span className="screens-tok-name-words" data-unused="" style={sample}>
                    {shortName}
                    <span className="screens-tok-hidden">, no layer uses it</span>
                  </span>
                </Tooltip>
              ) : (
                <span className="screens-tok-name-words" title={name} style={sample}>
                  {shortName}
                </span>
              )}
              {provenance?.kind === "library" && (
                <span className="screens-tok-provenance" title={`From ${provenance.label}`}>
                  <span className="screens-tok-source">{provenance.label}</span>
                </span>
              )}
              {provenance?.kind === "overrides" && (
                <span className="screens-tok-provenance" title={`Overrides ${provenance.label}`}>
                  <span className="screens-tok-source" data-override="">
                    Overrides
                    <span className="screens-tok-hidden"> {provenance.label}</span>
                  </span>
                  {acts.reset && (
                    <button
                      type="button"
                      className="screens-tok-reset"
                      aria-label={`Reset ${name}`}
                      onClick={acts.reset}
                    >
                      Reset
                    </button>
                  )}
                </span>
              )}
            </div>
            {hasMenu && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`More for ${name}`}
                  className="screens-tok-more"
                  icon={<Glyph name="ellipsis" />}
                  {...menu.button}
                />
                <ActionMenu menu={menu} label={name} groups={groups} />
              </>
            )}
          </>
        )}
      </div>
      {shared ? (
        <Cell {...props} mode={undefined} />
      ) : (
        tokens.modes.map((mode) => <Cell key={mode} {...props} mode={mode} />)
      )}
      {problem && (
        <p className="screens-tok-problem" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}

/** A type style's name set in its own family and weight. */
function sampleStyle(tokens: Tokens, name: string) {
  const mode = tokens.modes[0] ?? "";
  const value = tokenValue(tokens, name, mode);
  if (typeof value !== "object") return undefined;
  const read = (part: unknown) => {
    const path = tokenPath(part);
    return path ? tokenValue(tokens, path, mode) : part;
  };
  const face = read(value.family);
  const weight = read(value.weight);
  return {
    ...(typeof face === "string" && { fontFamily: familyStack(face) }),
    ...(typeof weight === "number" && { fontWeight: weight }),
  };
}

function Cell({
  name,
  token,
  tokens,
  loops,
  acts,
  mode,
}: Props & { readonly mode: string | undefined }) {
  const own = mode === undefined ? token.value : ownIn(tokens, token, mode);
  const commit = (value: TokenValue) => acts.setValue(mode, value);
  const label = `${name}${mode ? ` in ${mode}` : ""}`;
  const target = `${name}/${mode ?? "*"}`;
  switch (token.type) {
    case "color":
      return (
        <ColorCell
          name={name}
          mode={mode}
          own={own}
          tokens={tokens}
          loops={loops}
          label={tokenLabel}
          onCommit={commit}
        />
      );
    case "typography":
      return <TypeCell name={name} mode={mode} own={own} tokens={tokens} onCommit={commit} />;
    case "fontFamily":
      return <FontCell name={name} mode={mode} own={own} tokens={tokens} onCommit={commit} />;
    default:
      return (
        <span className="screens-tok-cell">
          <TextCell
            type={token.type}
            value={own}
            label={label}
            target={target}
            mono={token.type === "shadow"}
            onCommit={commit}
          />
        </span>
      );
  }
}
