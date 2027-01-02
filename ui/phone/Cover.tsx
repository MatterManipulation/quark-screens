// A design in the hand's list: its first screen as a cover, its name under it, and what there
// is to say of it. A tap opens it; holding it opens its menu, as its own page's "…" does.
import { type QuarkClient, useRead } from "@matter/sdk/window";
import {
  ActionMenu,
  type MenuGroups,
  relativeTime,
  useActionMenu,
  useNow,
  useSidebar,
} from "@matter/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { assetUrlIn } from "../../src/model/files.js";
import type { Drawn } from "../../src/model/still.js";
import { type FileSummary, Library, type StillFile } from "../../src/service.js";
import { Art } from "../art/Art.js";
import { useParts } from "../editor/use-parts.js";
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
  /** Gives the pictures' addresses; none for another computer's design, drawn without them. */
  readonly client: Pick<QuarkClient, "fileUrl"> | undefined;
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
        <Picture file={file} assets={assets} client={client} />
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

/** The file's first screen from its top: followed while the cover is near the page's sight and
 * the list shows, kept behind an open design, and let go once it is far. */
function Picture({
  file,
  assets,
  client,
}: {
  readonly file: FileSummary;
  readonly assets: string;
  readonly client: Pick<QuarkClient, "fileUrl"> | undefined;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const near = useNear(box);
  const room = usePhoneRoom(box);
  const hidden = useSidebar().collapsed;
  const read = useRead(Library.still, near && !hidden ? { file: file.id } : undefined);
  const now = read.kind === "ready" ? (read.value ?? undefined) : undefined;
  const [still, setStill] = useState<StillFile>();
  if (now && now !== still) setStill(now);
  else if (!near && still) setStill(undefined);
  return (
    <span ref={box} className="screens-cover-picture" aria-hidden="true">
      {still && room && (
        <Drawing parts={still.drawn} width={room.w} assets={assets} client={client} />
      )}
    </span>
  );
}

/** The screen itself, apart from its place: what it is drawn from goes with it. */
function Drawing({
  parts,
  width,
  assets,
  client,
}: {
  readonly parts: StillFile["drawn"];
  readonly width: number;
  readonly assets: string;
  readonly client: Pick<QuarkClient, "fileUrl"> | undefined;
}) {
  const doc: Drawn = useParts(parts);
  const pictures = useMemo(
    () => (client ? assetUrlIn(doc, assets, (path) => client.fileUrl(path)) : () => undefined),
    [doc, assets, client],
  );
  const screen = doc.pages[0]?.screens[0];
  if (!screen) return null;
  return (
    <Scaled w={screen.w} h={screen.h} scale={acrossScale(screen.w, width)}>
      <Art
        file={doc}
        screen={screen}
        mode={modeFor(doc.tokens.modes, "light")}
        assetUrl={pictures}
        still
        inert
      />
    </Scaled>
  );
}
