// A still of one screen, scaled down to the room it is given and never cropped.
// The compare view and the chat card draw screens this way.
import { useLayoutEffect, useRef, useState } from "react";
import type { Drawn } from "../../src/model/still.js";
import type { Screen } from "../../src/model/types.js";
import { Art } from "./Art.js";
import { useNear } from "./near.js";

/** A height to fit by when the screen grows with its content. */
const hugGuess = 900;

export function Fitted({
  file,
  screen,
  state,
  mode,
  assetUrl,
  maxScale = 1,
  liveMotion = false,
}: {
  readonly file: Drawn;
  readonly screen: Screen;
  readonly state?: string;
  readonly mode: string;
  readonly assetUrl: (id: string) => string | undefined;
  readonly maxScale?: number;
  /** Canvas layers play (Compare); a still otherwise. */
  readonly liveMotion?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const near = useNear();
  const h = screen.h === "hug" ? hugGuess : screen.h;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () =>
      setScale(Math.min(el.clientWidth / screen.w, (el.clientHeight || h) / h, maxScale));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [screen.w, h, maxScale]);

  return (
    <div ref={box} className="screens-fitted">
      <div className="screens-fitted-art" style={{ width: screen.w * scale, height: h * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}>
          {near && (
            <Art
              file={file}
              screen={screen}
              state={state}
              mode={mode}
              assetUrl={assetUrl}
              still
              liveMotion={liveMotion}
              inert
            />
          )}
        </div>
      </div>
    </div>
  );
}
