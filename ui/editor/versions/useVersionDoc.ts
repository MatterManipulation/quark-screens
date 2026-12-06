// A saved Version's design, read once per Version and file. The file as it is now needs no
// read: callers pass it as `now`.
import { useCall } from "@matter/sdk/window";
import { useEffect, useState } from "react";
import type { DesignFile } from "../../../src/model/types.js";
import { Library } from "../../../src/service.js";

export type VersionDoc =
  | { readonly kind: "loading" }
  | { readonly kind: "gone" }
  | { readonly kind: "ready"; readonly rev: number; readonly doc: DesignFile };

/** `now` is the file as it stands at revision `current`: that Version is not read again. */
export function useVersionDoc(
  file: string,
  rev: number | undefined,
  now?: { readonly rev: number; readonly doc: DesignFile },
): VersionDoc {
  const { run } = useCall(Library.version);
  const [loaded, setLoaded] = useState<VersionDoc>({ kind: "loading" });
  const isNow = now !== undefined && rev === now.rev;
  useEffect(() => {
    if (rev === undefined || isNow) return;
    let live = true;
    setLoaded({ kind: "loading" });
    void run({ file, rev }).then((done) => {
      if (!live) return;
      setLoaded(done.ok ? { kind: "ready", rev, doc: done.value as DesignFile } : { kind: "gone" });
    });
    return () => {
      live = false;
    };
  }, [file, rev, isNow, run]);
  if (isNow && now) return { kind: "ready", rev: now.rev, doc: now.doc };
  // A read for an earlier pick still on its way shows as loading, never as the wrong Version.
  return loaded.kind === "ready" && loaded.rev !== rev ? { kind: "loading" } : loaded;
}
