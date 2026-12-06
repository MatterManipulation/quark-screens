import "./journeys.css";
// Try it's journeys: the recorded paths through the design, each replayed as a test. A row
// plays its journey back step by step; the step that fails says what was expected and seen.
import { ActionMenu, Button, Icon, ListState, Tooltip, useActionMenu } from "@matter/ui";
import { useMemo } from "react";
import { hasMoves, type Path } from "../../../src/model/journey-record.js";
import { replay as run, stepName } from "../../../src/model/journeys.js";
import type { DesignFile, Journey } from "../../../src/model/types.js";
import { Glyph } from "../../editor/glyph.js";
import type { Replay } from "./useReplay.js";
import { journeyWords } from "./words.js";

export type JourneyPanelProps = {
  readonly file: DesignFile;
  readonly replay: Replay | undefined;
  readonly playing: Journey | undefined;
  readonly recording: boolean;
  /** What was played since playing or recording began. */
  readonly path: Path | undefined;
  readonly onPlay: (journey: Journey) => void;
  readonly onList: () => void;
  readonly onRecord: () => void;
  readonly onSavePath: () => void;
  readonly onDelete: (journey: Journey) => void;
  readonly onClose: () => void;
};

export function JourneyPanel(props: JourneyPanelProps) {
  const { file, replay, playing, onClose } = props;
  return (
    <aside className="screens-journeys" aria-label="Journeys">
      <header className="screens-journeys-head">
        {replay && playing ? (
          <Tooltip label="All journeys">
            <Button
              size="sm"
              icon={<Glyph name="arrow-left" />}
              aria-label="All journeys"
              onClick={props.onList}
            />
          </Tooltip>
        ) : null}
        <h2 className="screens-journeys-title">{replay && playing ? playing.name : "Journeys"}</h2>
        <Tooltip label="Close journeys">
          <Button
            size="sm"
            icon={<Icon name="close" />}
            aria-label="Close journeys"
            onClick={onClose}
          />
        </Tooltip>
      </header>
      {replay && playing ? (
        <Playback file={file} journey={playing} replay={replay} onPlay={props.onPlay} />
      ) : (
        <JourneyList {...props} />
      )}
    </aside>
  );
}

function JourneyList({
  file,
  recording,
  path,
  onPlay,
  onRecord,
  onSavePath,
  onDelete,
}: JourneyPanelProps) {
  const journeys = file.journeys ?? [];
  // Each journey replayed on the file as it is now.
  const results = useMemo(
    () => new Map(journeys.map((journey) => [journey.id, run(file, journey)])),
    [file, journeys],
  );
  const canSave = !recording && path !== undefined && hasMoves(path);
  return (
    <div className="screens-journeys-body">
      {recording && path && <Recording file={file} path={path} />}
      {journeys.length === 0 && !recording ? (
        <ListState>
          Record a path through the design to replay it as a test.
          <Button size="sm" icon={<Glyph name="circle-dot" />} onClick={onRecord}>
            Record
          </Button>
        </ListState>
      ) : (
        <ul className="screens-journeys-list">
          {journeys.map((journey) => {
            const result = results.get(journey.id);
            const failed = result && !result.passed ? result.at : undefined;
            return (
              <li key={journey.id} className="screens-row screens-journeys-row">
                <button
                  type="button"
                  className="screens-row-pick screens-journeys-pick"
                  onClick={() => onPlay(journey)}
                >
                  <span className="screens-row-title">{journey.name}</span>
                  <span
                    className="screens-row-meta"
                    data-tone={failed === undefined ? "ok" : "fail"}
                  >
                    {failed === undefined
                      ? "Passes"
                      : failed === 0
                        ? "Its first screen is gone"
                        : `Fails at step ${failed}`}
                  </span>
                </button>
                <RowMenu journey={journey} onPlay={onPlay} onDelete={onDelete} />
              </li>
            );
          })}
        </ul>
      )}
      {canSave && (
        <div className="screens-journeys-foot">
          <Button size="sm" onClick={onSavePath}>
            Save the path just played
          </Button>
        </div>
      )}
    </div>
  );
}

function RowMenu({
  journey,
  onPlay,
  onDelete,
}: {
  journey: Journey;
  onPlay: (journey: Journey) => void;
  onDelete: (journey: Journey) => void;
}) {
  const menu = useActionMenu();
  const label = `Actions for ${journey.name}`;
  return (
    <>
      <Tooltip label={label}>
        <Button
          className="screens-row-menu"
          size="xs"
          icon={<Icon name="more" />}
          aria-label={label}
          {...menu.button}
        />
      </Tooltip>
      <ActionMenu
        menu={menu}
        label={label}
        groups={[
          [{ label: "Play", onSelect: () => onPlay(journey) }],
          [{ label: "Delete", danger: true, onSelect: () => onDelete(journey) }],
        ]}
      />
    </>
  );
}

/** What is being recorded, newest step last. */
function Recording({ file, path }: { file: DesignFile; path: Path }) {
  const journey: Journey = { id: "recording", name: "", from: path.from, steps: path.steps };
  const said = journeyWords(file, journey);
  return (
    <section className="screens-journeys-recording" aria-live="polite">
      <p className="screens-journeys-said">
        <span className="screens-journeys-dot" aria-hidden="true" />
        Recording from {stepName(file, path.from)}
      </p>
      {said.length > 0 && (
        <ol className="screens-journeys-steps">
          {said.map((words, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps only grow at the end
            <li key={index} className="screens-journeys-step" data-mark="done">
              <span className="screens-journeys-words">{words}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** What a failed step met instead, in a sentence. */
function failedWords(journey: Journey, at: number, saw: string): string {
  const step = journey.steps[at];
  if (step && "expect" in step) return `Saw ${saw} instead.`;
  return `${saw.charAt(0).toUpperCase()}${saw.slice(1)}.`;
}

const marks = {
  done: "check",
  now: "dot",
  fail: "x",
  next: "dot",
} as const;

function Playback({
  file,
  journey,
  replay,
  onPlay,
}: {
  file: DesignFile;
  journey: Journey;
  replay: Replay;
  onPlay: (journey: Journey) => void;
}) {
  const said = journeyWords(file, journey);
  const status =
    replay.status === "playing"
      ? "Playing…"
      : replay.status === "passed"
        ? "Passes"
        : replay.at < 0
          ? "Its first screen is gone"
          : `Fails at step ${replay.at + 1}`;
  const markOf = (index: number): keyof typeof marks => {
    if (replay.status === "failed" && index === replay.at) return "fail";
    if (index < replay.at || replay.status === "passed") return "done";
    if (replay.status === "playing" && index === replay.at) return "now";
    return "next";
  };
  return (
    <div className="screens-journeys-body">
      <p
        className="screens-journeys-status"
        data-tone={
          replay.status === "failed" ? "fail" : replay.status === "passed" ? "ok" : undefined
        }
        aria-live="polite"
      >
        {status}
      </p>
      {replay.status === "failed" && replay.at < 0 && (
        <p className="screens-journeys-why">{replay.saw}</p>
      )}
      <ol className="screens-journeys-steps">
        {said.map((words, index) => {
          const mark = markOf(index);
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a journey's steps keep their order
              key={index}
              className="screens-journeys-step"
              data-mark={mark}
              aria-current={mark === "now" || mark === "fail" ? "step" : undefined}
            >
              <Glyph name={marks[mark]} size={12} className="screens-journeys-mark" />
              <span className="screens-journeys-words">{words}</span>
              {mark === "fail" && replay.status === "failed" && (
                <span className="screens-journeys-why">
                  {failedWords(journey, replay.at, replay.saw)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {replay.status !== "playing" && (
        <div className="screens-journeys-foot">
          <Button size="sm" icon={<Glyph name="play" />} onClick={() => onPlay(journey)}>
            Play again
          </Button>
        </div>
      )}
    </div>
  );
}
