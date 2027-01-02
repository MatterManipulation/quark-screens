// A design in the hand: its screens at the page's width, under each other, page by page. A tap
// on one shows it alone, filling the phone; while commenting, a tap points at a part of it.
import { ActionMenu, Icon, ListState, type MenuGroups, useActionMenu } from "@matter/ui";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import type { DesignFile, Screen } from "../../src/model/types.js";
import { Art } from "../art/Art.js";
import type { BoardHandle } from "../editor/Board.js";
import { type Alone, FullScreens } from "./FullScreens.js";
import { acrossScale, comesFrom, useNear, usePhoneRoom } from "./room.js";
import { Scaled } from "./Scaled.js";

export type PhoneScreensProps = {
  readonly ref?: Ref<Pick<BoardHandle, "goTo" | "inView">>;
  readonly doc: DesignFile;
  readonly mode: string;
  readonly states: Readonly<Record<string, string>>;
  readonly assetUrl: (id: string) => string | undefined;
  /** The notes over a screen. */
  readonly pins?: (screen: Screen, state: string | undefined) => ReactNode;
  readonly commenting?: boolean;
  /** What can be done to a screen, its states first: a hold on it, and its name's row. */
  readonly menu?: (screen: Screen) => MenuGroups;
  /** The screen that fills the phone, if one does. */
  readonly alone: Alone | undefined;
  readonly onAlone: (alone: Alone | undefined) => void;
  /** Another page or a sheet lies over the design, and Back is that one's. */
  readonly covered?: boolean;
};

export function PhoneScreens({
  ref,
  doc,
  mode,
  states,
  assetUrl,
  pins,
  commenting = false,
  menu,
  alone,
  onAlone,
  covered = false,
}: PhoneScreensProps) {
  const page = useRef<HTMLDivElement>(null);
  const room = usePhoneRoom(page);
  const frames = useRef(new Map<string, HTMLElement>());

  const goTo = useCallback((id: string) => {
    frames.current.get(id)?.scrollIntoView?.({ block: "start" });
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      goTo,
      inView: () => {
        if (alone) return alone.screen;
        const box = page.current?.getBoundingClientRect();
        if (!box) return undefined;
        const middle = box.top + box.height / 2;
        const far = (el: HTMLElement) => {
          const at = el.getBoundingClientRect();
          return Math.max(at.top - middle, middle - at.bottom, 0);
        };
        return [...frames.current].sort(([, a], [, b]) => far(a) - far(b))[0]?.[0];
      },
    }),
    [goTo, alone],
  );
  // Left alone, the page is at that screen, which moves down from where it filled the phone.
  const was = useRef<string>(undefined);
  useLayoutEffect(() => {
    const left = was.current;
    was.current = alone?.screen;
    if (alone || !left) return;
    goTo(left);
    const art = frames.current.get(left)?.querySelector<HTMLElement>(".screens-phone-art");
    if (art) comesFrom(art, -art.getBoundingClientRect().top);
  }, [alone, goTo]);

  const paged = doc.pages.length > 1;
  return (
    <>
      <div ref={page} className="screens-phone" inert={alone !== undefined}>
        {doc.pages.every((each) => !each.screens.length) && (
          <ListState className="screens-empty">No screens yet. Ask Matter to design one.</ListState>
        )}
        {doc.pages.map((each) => (
          <section key={each.id} aria-label={each.name}>
            {paged && <h2 className="screens-phone-page">{each.name}</h2>}
            {each.screens.map((item) => (
              <PhoneScreen
                key={item.id}
                doc={doc}
                screen={item}
                state={states[item.id]}
                mode={mode}
                assetUrl={assetUrl}
                width={room?.w ?? 0}
                frame={(el) => {
                  if (el) frames.current.set(item.id, el);
                  else frames.current.delete(item.id);
                }}
                groups={menu?.(item)}
                onOpen={commenting ? undefined : (top: number) => onAlone({ screen: item.id, top })}
              >
                {pins?.(item, states[item.id])}
              </PhoneScreen>
            ))}
          </section>
        ))}
      </div>
      {alone && (
        <FullScreens
          doc={doc}
          mode={mode}
          states={states}
          assetUrl={assetUrl}
          alone={alone}
          onScreen={(screen) => onAlone({ ...alone, screen })}
          onClose={() => onAlone(undefined)}
          pins={pins}
          commenting={commenting}
          covered={covered}
        />
      )}
    </>
  );
}

function PhoneScreen({
  doc,
  screen,
  state,
  mode,
  assetUrl,
  width,
  frame,
  groups,
  onOpen,
  children,
}: {
  readonly doc: DesignFile;
  readonly screen: Screen;
  readonly state: string | undefined;
  readonly mode: string;
  readonly assetUrl: PhoneScreensProps["assetUrl"];
  readonly width: number;
  readonly frame: (el: HTMLElement | null) => void;
  readonly groups: MenuGroups | undefined;
  readonly onOpen: ((top: number) => void) | undefined;
  readonly children: ReactNode;
}) {
  const art = useRef<HTMLDivElement>(null);
  const near = useNear(art);
  const menu = useActionMenu({ disabled: !groups });
  const stateName = screen.states?.find((item) => item.id === state)?.name;
  return (
    <article ref={frame} className="screens-phone-screen" aria-label={screen.name}>
      <button type="button" className="screens-phone-name" disabled={!groups} {...menu.button}>
        <span className="screens-phone-title">{screen.name}</span>
        {stateName && <span className="screens-phone-state">{stateName}</span>}
        {groups && <Icon name="more" />}
      </button>
      {groups && (
        <ActionMenu
          menu={menu}
          label={`Actions for ${screen.name}`}
          name={screen.name}
          {...(stateName && { detail: stateName })}
          groups={groups}
        />
      )}
      <div ref={art} className="screens-phone-art" {...menu.target}>
        <Scaled w={screen.w} h={screen.h} scale={acrossScale(screen.w, width)}>
          {near && (
            <Art file={doc} screen={screen} state={state} mode={mode} assetUrl={assetUrl} still />
          )}
        </Scaled>
        {onOpen && (
          <button
            type="button"
            className="screens-phone-open"
            aria-label={`Show ${screen.name} alone`}
            onClick={() => onOpen(art.current?.getBoundingClientRect().top ?? 0)}
          />
        )}
        {near && children}
      </div>
    </article>
  );
}
