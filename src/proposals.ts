// An agent's waiting change as Screens keeps it: one base, one or more options, the
// revision Keep is bound to. Rows on disk, the wire to the window, and which option a call
// reads, in one place so index.ts only orders the steps.
import type { CallAgent } from "@matter/sdk";
import { changes } from "./changes.js";
import { cleanLine, withDecision } from "./model/brief.js";
import { cardsOf, type StoryLine } from "./model/cards.js";
import { mergeDocs } from "./model/merge.js";
import { type ProposalOption, pickOption } from "./model/options.js";
import { proposalParts } from "./model/partial.js";
import { patchOf } from "./model/parts.js";
import type { DesignFile } from "./model/types.js";
import type { ProposalWire } from "./service.js";
import type { Author, ProposalRow } from "./store.js";

export type Proposal = {
  readonly id: string;
  readonly base: number;
  readonly baseDoc: DesignFile;
  readonly rev: number;
  readonly by: Author;
  readonly note: string;
  readonly at: number;
  readonly options: readonly ProposalOption[];
  /** The agent that offered it, told when the person answers its cards; none when stored before. */
  readonly agent?: CallAgent;
  /** What to look for on each changed screen or component, in the agent's words. */
  readonly story?: readonly StoryLine[];
};

const encode = (value: unknown) => JSON.stringify(value);

/** A stored row as a proposal; undefined when a design in it no longer reads. */
export function proposalOf(
  row: ProposalRow,
  decode: (text: string) => DesignFile | undefined,
): Proposal | undefined {
  const baseDoc = decode(row.baseDoc);
  if (!baseDoc) return undefined;
  const { doc: _doc, options: stored, baseDoc: _base, file: _file, agent, story, ...fields } = row;
  // Both are Screens' own JSON, written by rowOf.
  const rest = {
    ...fields,
    ...(agent !== null && { agent: JSON.parse(agent) as CallAgent }),
    ...(story !== null && { story: JSON.parse(story) as StoryLine[] }),
  };
  if (stored === null) {
    const doc = decode(row.doc);
    return doc ? { ...rest, baseDoc, options: [{ name: "", doc }] } : undefined;
  }
  const raw = JSON.parse(stored) as { name: string; doc: unknown; boundary?: string[] }[];
  const options: ProposalOption[] = [];
  for (const item of raw) {
    const doc = decode(encode(item.doc));
    if (!doc) return undefined;
    options.push({ name: item.name, doc, ...(item.boundary && { boundary: item.boundary }) });
  }
  return options.length ? { ...rest, baseDoc, options } : undefined;
}

/** The row Screens writes for a proposal. */
export function rowOf(file: string, proposal: Proposal): ProposalRow {
  const first = proposal.options[0];
  const plain = proposal.options.length === 1 && first?.name === "" && !first.boundary;
  return {
    file,
    id: proposal.id,
    base: proposal.base,
    baseDoc: encode(proposal.baseDoc),
    rev: proposal.rev,
    by: proposal.by,
    note: proposal.note,
    at: proposal.at,
    doc: encode(first?.doc ?? proposal.baseDoc),
    options: plain ? null : encode(proposal.options),
    agent: proposal.agent ? encode(proposal.agent) : null,
    story: proposal.story ? encode(proposal.story) : null,
  };
}

/**
 * What the window gets: what each option changes from the base, and what Keep would change in
 * `current`, the file as it is now.
 */
export function wireOf(proposal: Proposal, current: DesignFile): ProposalWire {
  const moved = encode(current) !== encode(proposal.baseDoc);
  return {
    id: proposal.id,
    base: proposal.base,
    rev: proposal.rev,
    by: proposal.by,
    note: proposal.note,
    at: proposal.at,
    options: proposal.options.map((option) => {
      const changed = changes(proposal.baseDoc, option.doc);
      const parts = proposalParts(proposal.baseDoc, option.doc);
      return {
        name: option.name,
        patch: patchOf(
          current,
          moved ? mergeDocs(proposal.baseDoc, option.doc, current).doc : option.doc,
        ),
        screens: changed.screens,
        tokens: changed.tokens,
        ...(option.boundary && { boundary: option.boundary }),
        parts,
        ...(single(proposal) && {
          cards: cardsOf(proposal.baseDoc, option.doc, proposal.story ?? [], proposal.note, parts),
        }),
      };
    }),
  };
}

/** One unnamed change, which the person judges card by card; named options are picked whole. */
export const single = (proposal: Proposal) =>
  proposal.options.length === 1 && proposal.options[0]?.name === "";

/** Option names as the agent and the window say them. */
export const optionNames = (proposal: Proposal | undefined) =>
  (proposal?.options ?? []).map((option) => option.name).filter(Boolean);

/**
 * The option a call means: the named one, else the first. `gone` when a name was given
 * that the proposal doesn't have.
 */
export function optionFor(
  proposal: Proposal | undefined,
  name: string | undefined,
): { readonly option?: ProposalOption; readonly gone?: true } {
  if (name === undefined) return { option: proposal?.options[0] };
  const wanted = cleanLine(name).toLowerCase();
  const option = proposal?.options.find((item) => item.name.toLowerCase() === wanted);
  return option ? { option } : { gone: true };
}

/** The option Keep takes: the named one when the agent offered named options, else the one change. */
export function keptOption(
  proposal: Proposal,
  name: string | undefined,
): ProposalOption | undefined {
  if (optionNames(proposal).length === 0) return pickOption(proposal.options, undefined);
  return name === undefined ? undefined : proposal.options.find((item) => item.name === name);
}

/** After Keep: the merged design, with a decision line when a named option was picked. */
export function withPick(doc: DesignFile, option: ProposalOption, now: number): DesignFile {
  return option.name ? withDecision(doc, `Picked ${option.name}`, "person", now) : doc;
}
