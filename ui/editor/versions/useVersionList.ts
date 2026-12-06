// The saved Versions of a file, a page at a time, read again when the file moves on. Read only
// while the Versions panel is open.
import { useCall, useComputer } from "@matter/sdk/window";
import { useEffect, useState } from "react";
import type { VersionFacts } from "../../../src/model/versions.js";
import { Library } from "../../../src/service.js";

export type VersionList = {
  readonly versions: readonly VersionFacts[];
  readonly more: boolean;
  readonly failed?: true;
};

export function useVersionList(file: string | undefined, rev: number, enabled: boolean) {
  const computer = useComputer()?.on ?? "";
  const key = file ? `${computer}\0${file}` : undefined;
  const { run } = useCall(Library.versions, { latest: true });
  const [paging, setPaging] = useState<{
    readonly key: string | undefined;
    readonly pages: number;
  }>({ key, pages: 1 });
  const pages = paging.key === key ? paging.pages : 1;
  const [list, setList] = useState<{ readonly key: string; readonly list: VersionList }>();
  useEffect(() => {
    if (!enabled || !file || !key) return;
    let live = true;
    void (async () => {
      const versions: VersionFacts[] = [];
      let more = true;
      for (let page = 0; page < pages && more; page++) {
        if (!live) return;
        const done = await run({ file, offset: versions.length });
        if (!live) return;
        if (!done.ok) {
          // Superseded or interrupted reads are not failures; only real problems show as failed.
          if (done.problem) setList({ key, list: { versions, more: false, failed: true } });
          return;
        }
        versions.push(...done.value.versions);
        more = done.value.more;
      }
      if (live) setList({ key, list: { versions, more } });
    })();
    return () => {
      live = false;
    };
  }, [run, file, key, pages, rev, enabled]);
  // Another file's or computer's list never shows for this one while its own is read.
  return {
    list: list && list.key === key ? list.list : undefined,
    older: () =>
      setPaging((current) => ({
        key,
        pages: (current.key === key ? current.pages : 1) + 1,
      })),
  };
}
