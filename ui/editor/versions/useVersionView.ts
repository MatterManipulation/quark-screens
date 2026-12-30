// Versions beside the work: the panel's list, and the saved Version the board shows in the
// file's place, read only, until Back to now. The editor holds one of these.
import { useComputer } from "@matter/sdk/window";
import { useCallback, useState } from "react";
import type { VersionFacts } from "../../../src/model/versions.js";
import { stepVersion, versionRows } from "./steps.js";
import { type Now, useVersionDoc } from "./useVersionDoc.js";
import { useVersionList } from "./useVersionList.js";

export type VersionView = ReturnType<typeof useVersionView>;

export function useVersionView(file: string | undefined, now: Now | undefined) {
  const computer = useComputer()?.on ?? "";
  const key = file ? `${computer}\0${file}` : undefined;
  // Open for one `(computer, file)`: opening another file or switching computer closes it.
  const [openFor, setOpenFor] = useState<string>();
  const [pick, setPick] = useState<{ readonly key: string; readonly rev: number }>();
  const open = key !== undefined && openFor === key;
  const nowRev = now?.rev ?? 0;
  const { list, older } = useVersionList(file, nowRev, open);
  const rows = list ? versionRows(nowRev, list.versions) : [];
  const picked = open && pick?.key === key ? pick.rev : undefined;
  /** A saved Version shown on the board in place of the file; none while it shows now. */
  const showing = picked !== undefined && picked !== now?.rev ? picked : undefined;
  const doc = useVersionDoc(file ?? "", showing, now);
  // The board keeps the Version it has until the one picked is read, and the line names that one.
  const board = doc.kind === "ready" ? doc : doc.kind === "loading" ? doc.last : undefined;
  const shown = board?.rev ?? showing;
  const facts: VersionFacts | undefined = list?.versions.find((item) => item.rev === shown);

  const back = useCallback(() => setPick(undefined), []);
  const close = useCallback(() => {
    setOpenFor(undefined);
    setPick(undefined);
  }, []);
  const choose = useCallback(
    (rev: number) => {
      if (key) setPick({ key, rev });
    },
    [key],
  );

  /** Keys while open: Escape closes; the arrows walk the list from the panel, or anywhere
   * while a Version is on the board, where the hand's keys must not reach the file. */
  const onKey = (event: KeyboardEvent): boolean => {
    if (!open) return false;
    const plain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (plain && event.key === "Escape") {
      event.preventDefault();
      close();
      return true;
    }
    const inPanel =
      event.target instanceof Element && event.target.closest(".screens-versions") !== null;
    const arrow = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (plain && arrow && (inPanel || showing !== undefined)) {
      event.preventDefault();
      choose(stepVersion(rows, picked ?? nowRev, event.key === "ArrowUp" ? -1 : 1));
      return true;
    }
    return showing !== undefined;
  };

  return {
    open,
    /** Opens the panel for `id` on the current computer, showing the file as it is now. */
    openFor: (id: string) => {
      setOpenFor(`${computer}\0${id}`);
      setPick(undefined);
    },
    close,
    back,
    choose,
    onKey,
    list,
    rows,
    older,
    nowRev,
    /** The row marked in the list: the Version on the board, else now. */
    current: picked ?? nowRev,
    showing,
    doc,
    board,
    facts,
  };
}
