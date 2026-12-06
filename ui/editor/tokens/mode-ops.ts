// Mode changes as the model's ops: a mode added, renamed or removed in the token set, and
// the screens pinned to it (and their reference pictures and notes) kept in step. No React here.
import type { Op } from "../../../src/model/edit.js";
import { type DesignFile, limits, type Tokens } from "../../../src/model/types.js";
import { idPattern } from "../../../src/model/validate.js";
import { type Checked, no, withValues } from "./model.js";

export function modeProblem(tokens: Tokens, name: string, own?: string): string | undefined {
  if (!idPattern.test(name)) return "Name a mode with letters, digits, - or _.";
  if (name !== own && tokens.modes.includes(name)) return `${name} is already a mode.`;
}

/** A new mode reads as the first mode until its own values are set. */
export function addMode(tokens: Tokens, name: string): Checked {
  const problem = modeProblem(tokens, name);
  if (problem) return no(problem);
  if (tokens.modes.length >= limits.modes) return no(`A file keeps up to ${limits.modes} modes.`);
  return {
    ok: true,
    change: { ops: [{ op: "tokens", modes: [...tokens.modes, name] }], label: `Add mode ${name}` },
  };
}

/** A screen's entries keyed "state/mode" for mode `from`, moved to `to` (or removed): each
 * old key cleared, the same value under the new one. */
function movedKeys<T>(
  pins: Readonly<Record<string, T>> | undefined,
  from: string,
  to: string | null,
): Record<string, T | null> | undefined {
  const hit = Object.entries(pins ?? {}).filter(([key]) => key.split("/")[1] === from);
  if (!hit.length) return;
  return Object.fromEntries(
    hit.flatMap(([key, value]) => {
      const state = key.split("/")[0] ?? "";
      return to === null
        ? [[key, null]]
        : [
            [key, null],
            [`${state}/${to}`, value],
          ];
    }),
  );
}

/** The screen ops that keep screens pinned to a mode, their pictures and what was declared
 * about them, on its new name. */
function screenModeOps(doc: DesignFile, from: string, to: string | null): readonly Op[] {
  const ops: Op[] = [];
  for (const page of doc.pages)
    for (const screen of page.screens) {
      const refs = movedKeys(screen.refs, from, to);
      const refNotes = movedKeys(screen.refNotes, from, to);
      const pinned = screen.mode === from;
      if (pinned || refs || refNotes)
        ops.push({
          op: "screen",
          id: screen.id,
          ...(pinned && { mode: to }),
          ...(refs && { refs }),
          ...(refNotes && { refNotes }),
        });
    }
  return ops;
}

export function renameMode(doc: DesignFile, from: string, to: string): Checked {
  const tokens = doc.tokens;
  if (!tokens.modes.includes(from)) return no(`${from} isn't a mode.`);
  if (from === to) return no("Give it a new name.");
  const problem = modeProblem(tokens, to, from);
  if (problem) return no(problem);
  const set = Object.fromEntries(
    Object.entries(tokens.set)
      .filter(([, token]) => token.modes?.[from] !== undefined)
      .map(([name, token]) => [
        name,
        withValues(token, {
          ...(token.value !== undefined && { value: token.value }),
          modes: Object.fromEntries(
            Object.entries(token.modes ?? {}).map(([mode, value]) => [
              mode === from ? to : mode,
              value,
            ]),
          ),
        }),
      ]),
  );
  return {
    ok: true,
    change: {
      ops: [
        { op: "tokens", modes: tokens.modes.map((mode) => (mode === from ? to : mode)), set },
        ...screenModeOps(doc, from, to),
      ],
      label: `Rename mode ${from} to ${to}`,
    },
  };
}

/** Tokens with their own value in a mode: what removing it drops. */
export function valuesIn(tokens: Tokens, mode: string): number {
  return Object.values(tokens.set).filter((token) => token.modes?.[mode] !== undefined).length;
}

/** Remove a mode and its values; screens pinned to it show the file's modes again. */
export function removeMode(doc: DesignFile, mode: string): Checked {
  const tokens = doc.tokens;
  if (!tokens.modes.includes(mode)) return no(`${mode} isn't a mode.`);
  if (tokens.modes.length < 2) return no("A file keeps one mode at least.");
  const set = Object.fromEntries(
    Object.entries(tokens.set)
      .filter(([, token]) => token.modes?.[mode] !== undefined)
      .map(([name, token]) => {
        const { [mode]: dropped, ...rest } = token.modes ?? {};
        const left = Object.keys(rest).length > 0;
        // A token with no other value keeps the dropped one for every mode.
        const value = token.value ?? (left ? undefined : dropped);
        return [name, withValues(token, { value, ...(left && { modes: rest }) })];
      }),
  );
  return {
    ok: true,
    change: {
      ops: [
        { op: "tokens", modes: tokens.modes.filter((item) => item !== mode), set },
        ...screenModeOps(doc, mode, null),
      ],
      label: `Remove mode ${mode}`,
    },
  };
}
