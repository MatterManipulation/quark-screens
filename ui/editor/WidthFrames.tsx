// A screen's other widths, drawn beside it on the board ("Tablet · 768"). Picking a layer
// in one edits the design at that width; its selection shows there, not on the screen.
import { type MouseEvent, useState } from "react";
import { stateTree } from "../../src/model/states.js";
import type { DesignFile, Screen } from "../../src/model/types.js";
import { drawnAt, insetsOf, isPhone, widthFrames, widthLabel } from "../../src/model/widths.js";
import { Art } from "../art/Art.js";
import { useLayerBox } from "./HandMarks.js";
import { pickLayer } from "./hand.js";

type Props = {
  readonly doc: DesignFile;
  readonly screen: Screen;
  readonly state: string | undefined;
  readonly mode: string;
  readonly zoom: number;
  readonly assetUrl: (id: string) => string | undefined;
  /** The width the person edits this screen at, when it is the chosen screen. */
  readonly editing: number | undefined;
  readonly selected: ReadonlySet<string>;
  readonly shared?: unknown;
  readonly onPick: (layer: string | undefined, extend: boolean, width: number) => void;
};

function Outline({
  frame,
  layer,
  version,
  shared,
  kind,
}: {
  frame: HTMLElement | null;
  layer: string;
  version?: unknown;
  shared?: unknown;
  kind: "selected" | "hover";
}) {
  const box = useLayerBox(frame, layer, version, shared);
  if (!box) return null;
  return (
    <div
      className={`screens-outline ${kind}`}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    />
  );
}

/** The device's status bar and home indicator, as quiet bands over a phone frame. */
export function SafeGuides({ screen, width }: { screen: Screen; width?: number }) {
  const drawn = width ?? screen.w;
  if (!isPhone(drawn, screen.h)) return null;
  const { top, bottom } = insetsOf(screen, drawn);
  return (
    <>
      {top > 0 && (
        <div className="screens-safe" data-edge="top" style={{ height: top }} aria-hidden="true" />
      )}
      {bottom > 0 && (
        <div
          className="screens-safe"
          data-edge="bottom"
          style={{ height: bottom }}
          aria-hidden="true"
        />
      )}
    </>
  );
}

function WidthFrame({ props, width, x }: { props: Props; width: number; x: number }) {
  const { doc, screen, state, mode, zoom, assetUrl, editing, selected, shared, onPick } = props;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<string>();
  const chosen = editing === width;
  const tree = stateTree(screen, state);
  const pick = (event: MouseEvent) => {
    const hit = (event.target as HTMLElement).closest("[data-layer]")?.getAttribute("data-layer");
    event.stopPropagation();
    const only = chosen && selected.size === 1 ? [...selected][0] : undefined;
    const layer = hit
      ? pickLayer(drawnAt(doc, screen, state, width), hit, only, {
          deepest: event.metaKey || event.ctrlKey,
        })
      : undefined;
    onPick(layer, event.shiftKey, width);
  };
  return (
    <div
      ref={setFrame}
      className="screens-frame"
      data-active={chosen || undefined}
      data-width-frame=""
      style={{ left: x, top: screen.y, width }}
    >
      <div
        className="screens-caption"
        style={{ transform: `scale(${1 / zoom})`, width: width * zoom }}
      >
        <span className="screens-caption-name">{widthLabel(doc, width)}</span>
        {chosen && <span className="screens-caption-state">Editing</span>}
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the layers list is the keyboard route to the same selection */}
      <div
        className="screens-frame-art"
        onClick={pick}
        onPointerMove={(event) =>
          setHover(
            (event.target as HTMLElement).closest("[data-layer]")?.getAttribute("data-layer") ??
              undefined,
          )
        }
        onPointerLeave={() => setHover(undefined)}
      >
        <Art
          file={doc}
          screen={screen}
          state={state}
          mode={mode}
          width={width}
          assetUrl={assetUrl}
          still
        />
        <SafeGuides screen={screen} width={width} />
        {chosen &&
          [...selected].map((layer) => (
            <Outline
              key={layer}
              frame={frame}
              layer={layer}
              version={tree}
              shared={shared}
              kind="selected"
            />
          ))}
        {hover && !(chosen && selected.has(hover)) && (
          <Outline frame={frame} layer={hover} version={tree} shared={shared} kind="hover" />
        )}
      </div>
    </div>
  );
}

/** Every other width of one screen, right of it. */
export function WidthFrames(props: Props) {
  return (
    <>
      {widthFrames(props.screen).map(({ width, x }) => (
        <WidthFrame key={width} props={props} width={width} x={x} />
      ))}
    </>
  );
}
