// Which parts of a waiting change the person keeps: all of them until they uncheck one.
// A new proposal revision (the agent edits it, or a partial Keep leaves the rest) starts
// over with everything checked.
import { useCallback, useMemo, useState } from "react";
import type { PartWire } from "../../../src/service.js";
import { broughtBy } from "./values.js";

const none: ReadonlySet<string> = new Set();

export type PartsChoice = {
  readonly parts: readonly PartWire[];
  /** Parts the person checked. */
  readonly chosen: ReadonlySet<string>;
  /** Unchecked parts a chosen one needs, with the names of those that bring them. */
  readonly brought: ReadonlyMap<string, readonly string[]>;
  /** Some part is unchecked: Keep keeps the chosen ones and leaves the rest waiting. */
  readonly partial: boolean;
  readonly toggle: (id: string, on: boolean) => void;
};

export function useParts(parts: readonly PartWire[], key: string): PartsChoice {
  const [off, setOff] = useState<{ readonly key: string; readonly ids: ReadonlySet<string> }>({
    key,
    ids: none,
  });
  const unchecked = off.key === key ? off.ids : none;
  const toggle = useCallback(
    (id: string, on: boolean) =>
      setOff((last) => {
        const ids = new Set(last.key === key ? last.ids : none);
        if (on) ids.delete(id);
        else ids.add(id);
        return { key, ids };
      }),
    [key],
  );
  return useMemo(() => {
    const chosen = new Set(parts.map((part) => part.id).filter((id) => !unchecked.has(id)));
    return {
      parts,
      chosen,
      brought: broughtBy(parts, chosen),
      partial: parts.some((part) => unchecked.has(part.id)),
      toggle,
    };
  }, [parts, unchecked, toggle]);
}
