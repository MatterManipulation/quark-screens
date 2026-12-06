// The saved Versions of a file, a page at a time, read again when the file moves on. Read only
// while the Versions panel is open.
import { useCall } from "@matter/sdk/window";
import { useCallback, useEffect, useState } from "react";
import type { VersionFacts } from "../../../src/model/versions.js";
import { Library } from "../../../src/service.js";

export type VersionList = {
  readonly versions: readonly VersionFacts[];
  readonly more: boolean;
  readonly failed?: true;
};

export function useVersionList(file: string | undefined, rev: number, enabled: boolean) {
  const { run } = useCall(Library.versions);
  const [pages, setPages] = useState(1);
  const [list, setList] = useState<{ readonly file: string; readonly list: VersionList }>();
  const load = useCallback(
    async (id: string, count: number): Promise<VersionList> => {
      const versions: VersionFacts[] = [];
      let more = true;
      for (let page = 0; page < count && more; page++) {
        const done = await run({ file: id, offset: versions.length });
        if (!done.ok) return { versions, more: false, failed: true };
        versions.push(...done.value.versions);
        more = done.value.more;
      }
      return { versions, more };
    },
    [run],
  );
  useEffect(() => {
    if (!enabled || !file) return;
    let live = true;
    void load(file, pages).then((next) => {
      if (live) setList({ file, list: next });
    });
    return () => {
      live = false;
    };
  }, [load, file, pages, rev, enabled]);
  // Another file's list never shows for this one while its own is read.
  return {
    list: list && list.file === file ? list.list : undefined,
    older: () => setPages((count) => count + 1),
  };
}
