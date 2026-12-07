// How a saved Version reads, the same in the window's Versions list, Export's picker and an
// agent's outline: what made it ("Kept, Fixer agent's change"), who, and its note.

export type VersionKind = "create" | "person" | "agent" | "keep" | "restore";

export type VersionFacts = {
  readonly rev: number;
  readonly at: number;
  readonly kind: VersionKind;
  readonly by: { readonly name: string } | null;
  readonly note: string;
  /** Saved on purpose (Save a version, save_version, Keep), not cut automatically. */
  readonly saved?: boolean;
};

export type VersionWords = {
  /** One line: what this Version is. */
  readonly title: string;
  /** The kind in one word, for agents and the list's quiet line. */
  readonly kind: "Started" | "Saved" | "Kept" | "Restored";
  /** Who made it. */
  readonly who: string;
  /** The note, when the title doesn't already say it. */
  readonly note?: string;
};

const kindWord: Readonly<Record<VersionKind, VersionWords["kind"]>> = {
  create: "Started",
  person: "Saved",
  agent: "Saved",
  keep: "Kept",
  restore: "Restored",
};

/** The words for one Version. */
export function versionWords(version: VersionFacts): VersionWords {
  const who = version.by?.name ?? "Screens";
  const kind = kindWord[version.kind];
  if (version.kind === "keep")
    return {
      title: `Kept, ${who}'s change`,
      kind,
      who,
      ...(version.note && { note: version.note }),
    };
  if (version.kind === "create") return { title: "Started", kind, who };
  return { title: version.note || (version.kind === "restore" ? "Restored" : "Saved"), kind, who };
}

/** A Version as an agent reads it in outline. */
export function versionAnswer(version: VersionFacts) {
  const words = versionWords(version);
  return {
    version: version.rev,
    at: new Date(version.at).toISOString(),
    by: words.who,
    kind: words.kind.toLowerCase(),
    note: version.note,
    ...(version.saved && { saved: true }),
  };
}

/** The newest Version kept from a proposal after `rev`, if any. */
export function newerKept<T extends Pick<VersionFacts, "rev" | "kind">>(
  versions: readonly T[],
  rev: number,
): T | undefined {
  return versions
    .filter((version) => version.kind === "keep" && version.rev > rev)
    .reduce<T | undefined>(
      (best, version) => (best && best.rev > version.rev ? best : version),
      undefined,
    );
}
