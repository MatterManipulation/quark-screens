// A saved Version's design, read once per Version and file. The file as it is now needs no
// read: callers pass it as `now`.
import { useComputer, useRead } from "@matter/sdk/window";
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
  useComputer();
  const isNow = now !== undefined && rev === now.rev;
  const read = useRead(
    Library.version,
    rev !== undefined && !isNow && file ? { file, rev } : undefined,
  );
  if (isNow && now) return { kind: "ready", rev: now.rev, doc: now.doc };
  if (rev === undefined || !file) return { kind: "loading" };
  if (read.kind === "ready") return { kind: "ready", rev, doc: read.value as DesignFile };
  if (read.kind === "failed") return { kind: "gone" };
  return { kind: "loading" };
}
