// One screen alone on the phone, edge to edge: no head, no bar. A finger across it goes to the
// next one, by the browser's own scrolling; a tap brings the head and the bar over it, another
// takes them away, and nothing under them moves. Back gives the design's page back.
import { useEscapeToClose } from "@matter/ui";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DesignFile, Screen } from "../../src/model/types.js";
import { Art } from "../art/Art.js";
import { screensInOrder } from "../editor/narrow.js";
import { useBare } from "./FullStage.js";
import { comesFrom, onPhone, type PhoneRoom, usePhoneRoom } from "./room.js";
import { Scaled } from "./Scaled.js";

/** The screen alone on the phone, and where on the page it was as it was tapped. */
export type Alone = { readonly screen: string; readonly top?: number };

type Props = {
  readonly doc: DesignFile;
  readonly mode: string;
  readonly states: Readonly<Record<string, string>>;
  readonly assetUrl: (id: string) => string | undefined;
  readonly alone: Alone;
  /** Another screen came by a finger across. */
  readonly onScreen: (screen: string) => void;
  readonly onClose: () => void;
  readonly pins?: (screen: Screen, state: string | undefined) => ReactNode;
  readonly commenting: boolean;
  /** Something lies over it, and Back is that one's. */
  readonly covered: boolean;
};

export function FullScreens(props: Props) {
  const { doc, mode, states, assetUrl, alone, onScreen, onClose, pins, commenting } = props;
  const screens = screensInOrder(doc);
  const at = Math.max(
    0,
    screens.findIndex((item) => item.id === alone.screen),
  );
  const strip = useRef<HTMLElement>(null);
  const room = usePhoneRoom(strip);
  const [tapped, setTapped] = useState(false);
  // A note is pointed at with the bar there, to say so and to end it.
  const bare = !tapped && !commenting;
  useEscapeToClose(onClose, !props.covered && !commenting);
  useBare(bare, onClose);

  // At its screen from the first paint, and still there as the phone turns.
  const now = useRef(at);
  now.current = at;
  const width = room?.w;
  useLayoutEffect(() => {
    if (strip.current && width) strip.current.scrollLeft = now.current * width;
  }, [width]);
  const [top] = useState(alone.top ?? 0);
  useLayoutEffect(() => comesFrom(strip.current, top), [top]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a tap brings the bar over the picture; the keyboard's way is Escape, back to the page
    <section
      ref={strip}
      className="screens-full"
      data-commenting={commenting || undefined}
      aria-label={screens[at]?.name}
      onClick={() => setTapped((on) => !on)}
      onScroll={(event) => {
        const { scrollLeft, clientWidth } = event.currentTarget;
        const next = clientWidth && screens[Math.round(scrollLeft / clientWidth)];
        if (next && next.id !== alone.screen) onScreen(next.id);
      }}
    >
      {screens.map((item, index) => (
        <div key={item.id} className="screens-full-page">
          {room && Math.abs(index - at) <= 1 && (
            <ScreenAlone
              doc={doc}
              screen={item}
              state={states[item.id]}
              mode={mode}
              assetUrl={assetUrl}
              room={room}
              live={index === at}
            >
              {!bare && pins?.(item, states[item.id])}
            </ScreenAlone>
          )}
        </div>
      ))}
    </section>
  );
}

function ScreenAlone({
  doc,
  screen,
  state,
  mode,
  assetUrl,
  room,
  live,
  children,
}: {
  readonly doc: DesignFile;
  readonly screen: Screen;
  readonly state: string | undefined;
  readonly mode: string;
  readonly assetUrl: Props["assetUrl"];
  readonly room: PhoneRoom;
  readonly live: boolean;
  readonly children: ReactNode;
}) {
  // One object while the room holds, so the art isn't drawn anew with each step of a swipe.
  const drawn = useMemo(() => onPhone(screen, room), [screen, room]);
  return (
    <Scaled w={screen.w} h={drawn.screen.h} scale={drawn.scale} over={children}>
      <Art
        file={doc}
        screen={drawn.screen}
        state={state}
        mode={mode}
        assetUrl={assetUrl}
        still
        liveMotion={live}
      />
    </Scaled>
  );
}
