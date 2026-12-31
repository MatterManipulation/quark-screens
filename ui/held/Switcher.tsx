// The card's quiet row at rest: which screen and state it shows (or Now / Proposed
// while comparing), and Play at its end.
import { Button, Icon, MenuField, Tooltip } from "@matter/ui";
import type { Names } from "../../src/model/still.js";
import type { Screen } from "../../src/model/types.js";
import { Glyph } from "../editor/glyph.js";
import { screenChoices, stateChoices } from "./choices.js";

type Side = "now" | "proposed";

type Props = {
  readonly names: Names;
  readonly screen: Screen;
  readonly state: string;
  readonly attached: { readonly screen?: string; readonly state?: string };
  /** Which side of Compare shows; none when not comparing. */
  readonly side: Side | undefined;
  /** The proposed side's name: the picked option's, else "Proposed". */
  readonly proposedLabel?: string;
  readonly onScreen: (id: string) => void;
  readonly onState: (id: string) => void;
  readonly onSide: (side: Side) => void;
  readonly onPlay: () => void;
  /** The screen picked, while the one before still shows. */
  readonly next: string | undefined;
  /** Point a note at this still; on while a note is being pointed. */
  readonly commenting?: boolean;
  readonly onComment?: () => void;
};

const sides = [
  { value: "now", label: "Now" },
  { value: "proposed", label: "Proposed" },
] as const;

export function Switcher({
  names,
  screen,
  state,
  attached,
  side,
  proposedLabel,
  onScreen,
  onState,
  onSide,
  onPlay,
  next,
  commenting,
  onComment,
}: Props) {
  const screens = screenChoices(names, attached.screen);
  const states = stateChoices(screen, screen.id === attached.screen ? attached.state : undefined);
  return (
    <div className="screens-card-row" role="toolbar" aria-label="Design">
      <span className="screens-card-picks">
        {screens.length > 1 ? (
          <MenuField
            label="Screen"
            size="sm"
            className="screens-card-pick"
            value={next ?? screen.id}
            options={screens}
            onChange={onScreen}
          />
        ) : (
          <span className="screens-card-name">{screen.name}</span>
        )}
        {side ? (
          // Two buttons rather than Segmented: one height with the row's other controls.
          <fieldset className="screens-card-sides" aria-label="Compare">
            {sides.map((option) => (
              <Button
                key={option.value}
                size="sm"
                variant="ghost"
                active={side === option.value}
                aria-pressed={side === option.value}
                onClick={() => onSide(option.value)}
              >
                {option.value === "proposed" && proposedLabel ? proposedLabel : option.label}
              </Button>
            ))}
          </fieldset>
        ) : (
          !next &&
          states.length > 0 && (
            <MenuField
              label="State"
              size="sm"
              className="screens-card-pick"
              value={state}
              options={states}
              onChange={onState}
            />
          )
        )}
      </span>
      {!side && onComment && (
        <Tooltip label={commenting ? "Stop commenting" : "Comment"}>
          <Button
            size="sm"
            variant="ghost"
            icon={<Glyph name="message-circle" />}
            aria-label="Comment"
            aria-pressed={Boolean(commenting)}
            active={commenting}
            onClick={onComment}
          />
        </Tooltip>
      )}
      {!side && (
        <Button
          size="sm"
          variant="ghost"
          className="screens-card-play"
          icon={<Icon name="run" />}
          onClick={onPlay}
        >
          Play
        </Button>
      )}
    </div>
  );
}
