// What the chat card offers to switch between, and the words it says about a waiting change.
// Plain values in and out, so the card's choices are tested without a window.
import { allScreens, screenById } from "../../src/model/edit.js";
import { EARLIER, pickOption } from "../../src/model/options.js";
import type { Names } from "../../src/model/still.js";
import type { DesignFile, Screen } from "../../src/model/types.js";
import type { OptionWire, ProposalWire } from "../../src/service.js";

export type Choice = { readonly value: string; readonly label: string; readonly group?: string };

/** The Default state's value in the state menu. */
export const DEFAULT_STATE = "default";

/** The screen the card holds: the attached one, else the file's first. */
export function heldScreen(
  doc: Pick<DesignFile, "pages">,
  screen: string | undefined,
): Screen | undefined {
  return (screen && screenById(doc, screen)) || allScreens(doc)[0];
}

/** A state the screen has, else Default. */
export function heldState(screen: Screen, state: string | undefined): string {
  return state && screen.states?.some((item) => item.id === state) ? state : DEFAULT_STATE;
}

/** Screens to switch between: the attached one first, the rest in the file's order,
 * under their page's name when the file has more than one page. */
export function screenChoices({ pages }: Names, attached: string | undefined): readonly Choice[] {
  const choices: readonly Choice[] = pages.flatMap(({ name, screens }) => {
    const group = pages.length > 1 && name && { group: name };
    return screens.map((screen) => ({ value: screen.id, label: screen.name, ...group }));
  });
  const first = choices.find((choice) => choice.value === attached);
  const rest = choices.filter((choice) => choice !== first);
  // The attached screen leads on its own, ahead of any page's heading.
  return first ? [{ value: first.value, label: first.label }, ...rest] : rest;
}

/** The screen's states, the attached one first; none when it has only Default. */
export function stateChoices(screen: Screen, attached: string | undefined): readonly Choice[] {
  const states = screen.states ?? [];
  if (states.length === 0) return [];
  const all: readonly Choice[] = [
    { value: DEFAULT_STATE, label: "Default" },
    ...states.map((state) => ({ value: state.id, label: state.name })),
  ];
  const lead = all.find((choice) => choice.value === attached);
  return lead ? [lead, ...all.filter((choice) => choice !== lead)] : all;
}

/** The design's mode: Matter's own (light or dark) when the file has it, else its first. */
export function modeFor(modes: readonly string[], scheme: string | undefined): string {
  return scheme && modes.includes(scheme) ? scheme : (modes[0] ?? "light");
}

/** Names in a line: the first few, then how many more. */
export function nameList(names: readonly string[]): string {
  return names.length > 3
    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
    : names.join(", ");
}

/** What a waiting change touches, in the person's words. */
export function changedWhat(
  proposal: Pick<OptionWire, "screens" | "tokens">,
  current: DesignFile,
  proposed: DesignFile,
): string {
  const names = proposal.screens.map(
    (id) => screenById(proposed, id)?.name ?? screenById(current, id)?.name ?? id,
  );
  if (names.length > 0) return nameList(names);
  return proposal.tokens > 0 ? "the file's tokens" : "links and settings";
}

/** The screen Compare sets side by side: the one shown when the change touches it (or
 * touches no screen of its own), else the first screen it changes. */
export function compareScreen(proposal: Pick<OptionWire, "screens">, shown: string): string {
  if (proposal.screens.length === 0 || proposal.screens.includes(shown)) return shown;
  return proposal.screens[0] ?? shown;
}

/** Undo after Keep is offered while the file is still at the revision Keep made. */
export function canUndoKeep(kept: { readonly rev: number } | undefined, rev: number | undefined) {
  return kept !== undefined && kept.rev === rev;
}

/** The options to pick between, by name; none for a change without options. */
export function optionChoices(proposal: Pick<ProposalWire, "options">): readonly Choice[] {
  if (!proposal.options.some((option) => option.name)) return [];
  return proposal.options.map((option) => ({
    value: option.name,
    label: option.name || EARLIER,
  }));
}

/** The option the person is looking at: the one they picked, else the first. */
export function pickedOption(
  proposal: Pick<ProposalWire, "options"> | undefined,
  picked: string | undefined,
): OptionWire | undefined {
  return proposal ? pickOption(proposal.options, picked) : undefined;
}

/** Who offers what, in one line: "offers A · Calm or B · Bold". */
export function offerLine(choices: readonly Choice[]): string {
  const names = choices.map((choice) => choice.label);
  return names.length > 1
    ? `offers ${names.slice(0, -1).join(", ")} or ${names.at(-1)}`
    : `offers ${names[0] ?? "a change"}`;
}
