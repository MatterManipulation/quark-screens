// Versions beside the work: the panel's list, and the saved Version the board shows in the
// file's place, read only, until Back to now. The editor holds one of these.
import { useCallback, useState } from "react";
import type { DesignFile } from "../../../src/model/types.js";
import type { VersionFacts } from "../../../src/model/versions.js";
import { stepVersion, versionRows } from "./steps.js";
import { useVersionDoc, type VersionDoc } from "./useVersionDoc.js";
import { useVersionList } from "./useVersionList.js";

type Now = { readonly rev: number; readonly doc: DesignFile };

export type VersionView = ReturnType<typeof useVersionView>;

export function useVersionView(file: string | undefined, now: Now | undefined) {
  // Open for one file: opening another file closes it.
  const [openFor, setOpenFor] = useState<string>();
  const [pick, setPick] = useState<{ readonly file: string; readonly rev: number }>();
  const open = file !== undefined && openFor === file;
  const nowRev = now?.rev ?? 0;
  const { list, older } = useVersionList(file, nowRev, open);
  const rows = list ? versionRows(nowRev, list.versions) : [];
  const picked = open && pick?.file === file ? pick.rev : undefined;
  /** A saved Version shown on the board in place of the file; none while it shows now. */
  const showing = picked !== undefined && picked !== now?.rev ? picked : undefined;
  const doc: VersionDoc = useVersionDoc(file ?? "", showing, now);
  const facts: VersionFacts | undefined = list?.versions.find((item) => item.rev === showing);

  const back = useCallback(() => setPick(undefined), []);
  const close = useCallback(() => {
    setOpenFor(undefined);
    setPick(undefined);
  }, []);
  const choose = useCallback(
    (rev: number) => {
      if (file) setPick({ file, rev });
    },
    [file],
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
    /** Opens the panel for `id`, showing the file as it is now. */
    openFor: (id: string) => {
      setOpenFor(id);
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
    facts,
  };
}
