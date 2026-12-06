// The board's dock: add a screen or a layer, the preview mode, Comment and Inspect, and
// the zoom. Where the stage is narrow, the adds fold under one "Add" menu; on a phone,
// the dock is Matter's own (PhoneDock).
import {
  ActionMenu,
  Button,
  type MenuGroups,
  Segmented,
  Tooltip,
  useActionMenu,
  WindowDock,
  type WindowLead,
} from "@matter/ui";
import { Glyph } from "./glyph.js";
import type { LayerKind } from "./layer-acts.js";

/** The dock's layers to add by hand. */
const inserts: readonly { label: string; glyph: string; kind: LayerKind }[] = [
  { label: "Frame", glyph: "square", kind: "frame" },
  { label: "Text", glyph: "type", kind: "text" },
  { label: "Icon", glyph: "shapes", kind: "icon" },
  { label: "Field", glyph: "text-cursor-input", kind: "field" },
];

type Adds = {
  /** The page has a screen to add a layer to. */
  readonly canInsert: boolean;
  readonly onAddScreen: () => void;
  readonly onInsert: (kind: LayerKind) => void;
};

/** What Add offers: a screen, then the layers. */
function addGroups({ canInsert, onAddScreen, onInsert }: Adds): MenuGroups {
  return [
    [{ label: "Screen", onSelect: onAddScreen }],
    inserts.map((item) => ({
      label: item.label,
      disabled: canInsert ? undefined : "Add a screen first",
      onSelect: () => onInsert(item.kind),
    })),
  ];
}

/** One button for every add: a screen or a layer. */
function AddMenu(props: Adds) {
  const menu = useActionMenu();
  return (
    <>
      <Tooltip label="Add">
        <Button icon={<Glyph name="square-plus" />} aria-label="Add" {...menu.button} />
      </Tooltip>
      <ActionMenu menu={menu} label="Add" groups={addGroups(props)} />
    </>
  );
}

type Props = Adds & {
  readonly modes: readonly string[];
  readonly mode: string;
  readonly onMode: (mode: string) => void;
  readonly commenting: boolean;
  readonly hasOpenNotes: boolean;
  readonly onComment: () => void;
  readonly inspecting: boolean;
  readonly onInspect: () => void;
  readonly onZoom: (factor: number) => void;
  readonly onFit: () => void;
  /** The stage is narrow (half a screen): the adds fold under Add, so nothing is clipped. */
  readonly narrow?: boolean;
};

export const modeLabel = (mode: string) => (mode[0]?.toUpperCase() ?? "") + mode.slice(1);

function CommentButton(props: {
  readonly commenting: boolean;
  readonly hasOpenNotes: boolean;
  readonly onComment: () => void;
}) {
  return (
    <Tooltip label={props.commenting ? "Stop commenting" : "Comment"}>
      <Button
        icon={<Glyph name="message-circle" />}
        aria-label="Comment"
        aria-pressed={props.commenting}
        active={props.commenting}
        className="screens-dock-comment"
        data-open-notes={props.hasOpenNotes || undefined}
        onClick={props.onComment}
      />
    </Tooltip>
  );
}

export function Dock(props: Props) {
  const { modes, mode, inspecting } = props;
  return (
    <div className="screens-dock" role="toolbar" aria-label="Board">
      {props.narrow ? (
        <AddMenu {...props} />
      ) : (
        <>
          <Tooltip label="Add screen">
            <Button
              icon={<Glyph name="smartphone" />}
              aria-label="Add screen"
              onClick={() => props.onAddScreen()}
            />
          </Tooltip>
          <span className="screens-dock-rule" />
          {inserts.map((item) => (
            <Tooltip key={item.label} label={`Add ${item.label.toLowerCase()}`}>
              <Button
                icon={<Glyph name={item.glyph} />}
                aria-label={`Add ${item.label.toLowerCase()}`}
                disabled={!props.canInsert}
                onClick={() => props.onInsert(item.kind)}
              />
            </Tooltip>
          ))}
        </>
      )}
      {modes.length > 1 && (
        <>
          <span className="screens-dock-rule" />
          <Segmented
            label="Preview mode"
            value={mode}
            options={modes.map((m) => ({ value: m, label: modeLabel(m) }))}
            onChange={props.onMode}
          />
        </>
      )}
      <span className="screens-dock-rule" />
      <CommentButton {...props} />
      <Tooltip label="Inspect">
        <Button
          icon={<Glyph name="ruler" />}
          aria-label="Inspect"
          aria-pressed={inspecting}
          active={inspecting}
          onClick={props.onInspect}
        />
      </Tooltip>
      <span className="screens-dock-rule" />
      <Tooltip label="Zoom out">
        <Button
          icon={<Glyph name="minus" />}
          aria-label="Zoom out"
          onClick={() => props.onZoom(1 / 1.25)}
        />
      </Tooltip>
      <Tooltip label="Fit the page">
        <Button icon={<Glyph name="maximize" />} aria-label="Fit the page" onClick={props.onFit} />
      </Tooltip>
      <Tooltip label="Zoom in">
        <Button
          icon={<Glyph name="plus" />}
          aria-label="Zoom in"
          onClick={() => props.onZoom(1.25)}
        />
      </Tooltip>
    </div>
  );
}

type PhoneProps = Adds & {
  /** The screen before and after the one on show; none at either end. */
  readonly onPrevious: (() => void) | undefined;
  readonly onNext: (() => void) | undefined;
  readonly commenting: boolean;
  readonly hasOpenNotes: boolean;
  readonly onComment: () => void;
  /** Try it: the phone's main act. */
  readonly lead: WindowLead;
};

/** A phone's dock (Matter's own, at the page's foot): one screen at a time, back and on,
 * Add, Comment, and Try it under the thumb. Mode, Inspect and Redo are in the title's
 * sheet; the board fits the screen by itself. */
export function PhoneDock(props: PhoneProps) {
  return (
    <WindowDock label="Board" lead={props.lead}>
      <Button
        icon={<Glyph name="chevron-left" />}
        aria-label="Previous screen"
        disabled={!props.onPrevious}
        onClick={props.onPrevious}
      />
      <Button
        icon={<Glyph name="chevron-right" />}
        aria-label="Next screen"
        disabled={!props.onNext}
        onClick={props.onNext}
      />
      <AddMenu {...props} />
      <CommentButton {...props} />
    </WindowDock>
  );
}
