// What the library tells a card in a chat: the files it lists, a waiting change marked on its own.
import type { OpenFile } from "../src/service.js";

export const listing = (...files: readonly OpenFile[]) => ({
  files: files.map(({ id, title, rev, proposals }) => ({
    id,
    title,
    rev,
    updated: 0,
    screens: 1,
    pages: 1,
    components: 0,
    tokens: 0,
    ...(proposals.length > 0 && { proposal: true as const }),
  })),
  assets: "/assets",
  trash: [],
});
