import { type RefObject, useLayoutEffect, useState } from "react";

export type Room = { readonly w: number; readonly h: number };

/** The room inside an element, kept current as it resizes. */
export function useRoom(ref: RefObject<HTMLElement | null>): Room | undefined {
  const [room, setRoom] = useState<Room>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const h = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      setRoom((current) => (current?.w === w && current.h === h ? current : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return room;
}

/** The height an element lays out at (unaffected by a transform), kept current. */
export function useHeight(ref: RefObject<HTMLElement | null>, key: unknown): number | undefined {
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, key]);
  return height;
}

/** A device at real size, or scaled down to fit; never scaled up. */
export function fitScale(room: Room | undefined, w: number, h: number | undefined): number {
  if (!room || room.w <= 0 || room.h <= 0) return 1;
  const across = room.w / w;
  const down = h === undefined ? Number.POSITIVE_INFINITY : room.h / h;
  const fit = Math.min(1, across, down);
  // A whole-pixel width keeps the scaled screen's edges on the pixel grid.
  return fit < 1 ? Math.floor(w * fit) / w : 1;
}
