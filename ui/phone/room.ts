// A design in the hand: how large it is drawn on this phone, and the phone's own height and
// safe areas in place of the design's, so it fills the page as the app itself would.
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import type { Screen } from "../../src/model/types.js";
import { insetsOf, isPhone } from "../../src/model/widths.js";

/** The page a design fills, in CSS pixels, and what the system's bars cover of it. */
export type PhoneRoom = {
  readonly w: number;
  readonly h: number;
  readonly top: number;
  readonly bottom: number;
};

/** How far a design's width may be from the phone's and still be a phone's own. */
const NARROWER = 0.8;
const WIDER = 1.25;

/** Whether a design this wide is made for a phone about as wide as this one. */
const fits = (w: number, room: number) => w >= room * NARROWER && w <= room * WIDER;

/** A design across the page: a phone's fills it, a wider one is whole, none else is enlarged. */
export const acrossScale = (w: number, room: number): number =>
  room <= 0 ? 0 : fits(w, room) ? room / w : Math.min(1, room / w);

/** A screen alone on the page. A phone's takes the page's height and the system bars' room as
 * its own; a wide one is as tall as the page, to be moved across. */
export function onPhone(screen: Screen, room: PhoneRoom) {
  const scale = acrossScale(screen.w, room.w);
  if (screen.h === "hug" || scale === 0) return { screen, scale };
  if (!fits(screen.w, room.w) || !isPhone(screen.w, screen.h))
    return { screen, scale: Math.max(scale, Math.min(1, room.h / screen.h)) };
  const own = insetsOf(screen);
  return {
    scale,
    screen: {
      ...screen,
      h: room.h / scale,
      insets: [own.top && room.top / scale, own.bottom && room.bottom / scale] as const,
    },
  };
}

/** The page's room inside an element that fills it, kept current as the phone turns. */
export function usePhoneRoom(ref: RefObject<HTMLElement | null>): PhoneRoom | undefined {
  const [room, setRoom] = useState<PhoneRoom>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const inset = (side: string) =>
        Number.parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0;
      const next = {
        w: el.clientWidth,
        h: el.clientHeight,
        top: inset("top"),
        bottom: inset("bottom"),
      };
      setRoom((now) =>
        now && now.w === next.w && now.h === next.h && now.top === next.top ? now : next,
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return room;
}

/** What an element scrolls in, whose edges a margin of sight is measured from; none is the page. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

/** Whether an element is near the page's sight, a page's height either way: what it draws
 * waits until it is, and is let go once it isn't. */
export function useNear(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting ?? false),
      { root: scrollerOf(el), rootMargin: "100% 0px" },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return near;
}

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** Moves an element to its place from `dy` px below it, as Matter's own pages move. */
export function comesFrom(el: HTMLElement | null, dy: number): void {
  if (!el?.animate || !dy || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate([{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "none" }], {
    duration: 280,
    easing: EASE,
  });
}
