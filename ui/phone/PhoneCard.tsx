// A changed screen judged in the hand: the picture at the page's width, before or after in the
// same place, at the part the agent named. A tap on it shows the other side, as its switch does.
import { Segmented } from "@matter/ui";
import { useLayoutEffect, useRef } from "react";
import { screenById } from "../../src/model/edit.js";
import type { DesignFile } from "../../src/model/types.js";
import type { CardWire } from "../../src/service.js";
import { Art } from "../art/Art.js";
import type { DeckSide } from "../deck/state.js";
import { acrossScale, usePhoneRoom } from "./room.js";
import { Scaled } from "./Scaled.js";

const SIDES = [
  { value: "before", label: "Before" },
  { value: "after", label: "After" },
] as const;

export function PhoneCard({
  card,
  doc,
  assetUrl,
  side,
  onSide,
  mode,
}: {
  readonly card: CardWire;
  /** The design on the side that shows. */
  readonly doc: DesignFile;
  readonly assetUrl: (id: string) => string | undefined;
  readonly side: DeckSide;
  readonly onSide: (side: DeckSide) => void;
  readonly mode: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const room = usePhoneRoom(box);
  const screen = card.screen ? screenById(doc, card.screen) : undefined;
  const state = screen?.states?.find((item) => item.id === card.state)?.id;
  const { layer } = card;
  const drawn = room !== undefined;
  useLayoutEffect(() => {
    if (!drawn || !layer) return;
    box.current
      ?.querySelector(`[data-layer="${CSS.escape(layer)}"]`)
      ?.scrollIntoView?.({ block: "center" });
  }, [drawn, layer]);
  return (
    <div className="screens-card">
      <div className="screens-card-sides">
        <Segmented label="Before or After" value={side} options={SIDES} onChange={onSide} />
      </div>
      <div ref={box} className="screens-phone-art">
        {screen && room ? (
          <Scaled w={screen.w} h={screen.h} scale={acrossScale(screen.w, room.w)}>
            <Art
              file={doc}
              screen={screen}
              state={state}
              mode={mode}
              assetUrl={assetUrl}
              still
              liveMotion
            />
          </Scaled>
        ) : (
          <p className="screens-card-absent">
            {side === "before" ? "New in this change" : "Removed in this change"}
          </p>
        )}
        <button
          type="button"
          className="screens-phone-open"
          aria-label={side === "before" ? "Show after" : "Show before"}
          onClick={() => onSide(side === "before" ? "after" : "before")}
        />
      </div>
    </div>
  );
}
