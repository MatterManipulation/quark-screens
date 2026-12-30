// A design in the hand's list: its first screen as a cover, its name under it, and what there
// is to say of it. A tap opens it; holding it opens its menu, as its own page's "…" does.
import { type QuarkClient, useRead } from "@matter/sdk/window";
import { ActionMenu, type MenuGroups, relativeTime, useActionMenu, useNow } from "@matter/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { assetUrlIn } from "../../src/model/files.js";
import type { DesignFile } from "../../src/model/types.js";
import { type FileSummary, Library } from "../../src/service.js";
import { Art } from "../art/Art.js";
import { screensInOrder } from "../editor/narrow.js";
import { modeFor } from "../held/choices.js";
import { acrossScale, useNear, usePhoneRoom } from "./room.js";
import { Scaled } from "./Scaled.js";

export function Cover({
  file,
  active,
  assets,
  client,
  groups,
  onOpen,
  onMenu,
}: {
  readonly file: FileSummary;
  readonly active: boolean;
  /** The computer's folder of the designs' pictures. */
  readonly assets: string;
  readonly client: Pick<QuarkClient, "fileUrl">;
  readonly groups: MenuGroups | undefined;
  readonly onOpen: () => void;
  readonly onMenu: (open: boolean) => void;
}) {
  const menu = useActionMenu({ disabled: !groups });
  const open = menu.open;
  const told = useRef(onMenu);
  told.current = onMenu;
  useEffect(() => told.current(open), [open]);
  const screens = file.screens === 1 ? "1 screen" : `${file.screens} screens`;
  const said = `${screens} · ${relativeTime(file.updated, useNow())}`;
  return (
    <li className="screens-cover" {...menu.target}>
      <button
        type="button"
        className="screens-cover-pick"
        aria-current={active ? "true" : undefined}
        onClick={onOpen}
      >
        <Picture file={file.id} assets={assets} client={client} />
        <span className="screens-cover-title">{file.title}</span>
        <span className="screens-cover-said" data-waiting={file.proposal}>
          {file.proposal ? "A change waits" : said}
        </span>
      </button>
      {groups && (
        <ActionMenu
          menu={menu}
          label={`Actions for ${file.title}`}
          name={file.title}
          detail={said}
          groups={groups}
        />
      )}
    </li>
  );
}

/** The file's first screen from its top, drawn once the cover comes near the page's sight. */
function Picture({
  file,
  assets,
  client,
}: {
  readonly file: string;
  readonly assets: string;
  readonly client: Pick<QuarkClient, "fileUrl">;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const near = useNear(box);
  const room = usePhoneRoom(box);
  const read = useRead(Library.file, near ? { file } : undefined);
  const now = read.kind === "ready" ? read.value?.doc : undefined;
  // Read again as it comes back near, it is what it was until that answers.
  const [last, setLast] = useState(now);
  if (now !== undefined && now !== last) setLast(now);
  const text = now ?? last;
  const doc = useMemo(() => (text ? (JSON.parse(text) as DesignFile) : undefined), [text]);
  const pictures = useMemo(
    () => doc && assetUrlIn(doc, assets, (path) => client.fileUrl(path)),
    [doc, assets, client],
  );
  const screen = doc && screensInOrder(doc)[0];
  return (
    <span ref={box} className="screens-cover-picture" aria-hidden="true">
      {near && doc && screen && pictures && room && (
        <Scaled w={screen.w} h={screen.h} scale={acrossScale(screen.w, room.w)}>
          <Art
            file={doc}
            screen={screen}
            mode={modeFor(doc.tokens.modes, "light")}
            assetUrl={pictures}
            still
            inert
          />
        </Scaled>
      )}
    </span>
  );
}
