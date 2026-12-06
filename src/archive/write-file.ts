// Writing a `.screens` file where the person chose. It lands whole (filled beside its place,
// then moved in) and replaces a file only when the person approved that exact path: else
// the write is exclusive and a file already there stays as it is.
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, rename, rm, writeFile } from "node:fs/promises";

/** A file is already at a path nobody approved replacing. */
export class AlreadyThere extends Error {
  constructor(readonly path: string) {
    super(`${path} is already there.`);
  }
}

const code = (error: unknown) =>
  error && typeof error === "object" && "code" in error ? error.code : undefined;

export async function writeFileAt(path: string, bytes: Uint8Array, replace: boolean) {
  const staging = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(staging, bytes, { flag: "wx" });
    if (replace) return await rename(staging, path);
    try {
      // A hard link never replaces what is there; where links aren't allowed (some USB
      // drives), an exclusive copy does the same.
      await link(staging, path);
    } catch (error) {
      if (code(error) === "EEXIST") throw new AlreadyThere(path);
      try {
        await copyFile(staging, path, constants.COPYFILE_EXCL);
      } catch (again) {
        throw code(again) === "EEXIST" ? new AlreadyThere(path) : again;
      }
    }
  } finally {
    await rm(staging, { force: true });
  }
}
