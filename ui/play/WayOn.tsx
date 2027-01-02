import { ActionMenu, Button, useActionMenu } from "@matter/ui";
import type { CSSProperties } from "react";
import type { PlayNow, Prompt } from "../../src/model/play.js";
import type { Link } from "../../src/model/types.js";
import { splitWays, WAYS_WIDE } from "./ways.js";

export type WayOnProps = {
  readonly now: PlayNow;
  readonly autoPlay: boolean;
  /** The timer is counting down now (auto-play on, the window in sight). */
  readonly counting: boolean;
  readonly onFollow: (link: Link) => void;
  readonly onTimer: () => void;
  readonly onBack: () => void;
  readonly onRestart: () => void;
  readonly onHint: () => void;
  /** How many ways show as chips; the rest are under More ways. */
  readonly most?: number;
};

export function seconds(ms: number): string {
  const s = ms / 1000;
  return `${s < 10 ? Number(s.toFixed(1)) : Math.round(s)} s`;
}

/** What leads on from this step, said under the device: never hidden. */
export function WayOn({
  now,
  autoPlay,
  counting,
  onFollow,
  onTimer,
  onBack,
  onRestart,
  onHint,
  most = WAYS_WIDE,
}: WayOnProps) {
  if (now.finished)
    return (
      <div className="screens-player-wayon" data-tone="done" aria-live="polite">
        <span className="screens-player-said">Finished</span>
        <Button size="sm" onClick={onRestart}>
          Play again
        </Button>
      </div>
    );
  if (now.deadEnd)
    return (
      <div className="screens-player-wayon" data-tone="stuck" aria-live="polite">
        <span className="screens-player-said">Nothing leads on from here.</span>
        <span className="screens-player-group">
          {now.canBack && (
            <Button size="sm" onClick={onBack}>
              Go back
            </Button>
          )}
          <Button size="sm" onClick={onRestart}>
            Play again
          </Button>
        </span>
      </div>
    );
  const timer = now.timers[0];
  const { events, loose, more } = splitWays(now.prompts, most);
  const quiet = !timer && !now.prompts.length;
  return (
    <div className="screens-player-wayon" aria-live="polite">
      {timer &&
        (autoPlay ? (
          <span
            key={`${now.key}:${counting}`}
            className="screens-player-timer"
            data-paused={counting ? undefined : ""}
            style={{ "--screens-timer": `${timer.ms}ms` } as CSSProperties}
          >
            <span className="screens-player-track" aria-hidden="true">
              <span className="screens-player-left" />
            </span>
            <span className="screens-player-said">Moves on in {seconds(timer.ms)}</span>
          </span>
        ) : (
          <Button size="sm" onClick={onTimer}>
            {timer.link.label ?? "Continue"}
          </Button>
        ))}
      {events.length > 0 && (
        <span className="screens-player-group">
          {/* Beside a timer these are the other outcomes; alone, what the step waits for. */}
          <span className="screens-player-said">{timer ? "Or" : "Waiting for"}</span>
          {events.map((prompt) => (
            <PromptButton key={key(prompt)} prompt={prompt} onFollow={onFollow} />
          ))}
        </span>
      )}
      {loose.map((prompt) => (
        <PromptButton key={key(prompt)} prompt={prompt} onFollow={onFollow} />
      ))}
      {more.length > 0 && <MoreWays ways={more} onFollow={onFollow} />}
      {quiet && now.pressable.size > 0 && (
        <Button size="sm" variant="ghost" className="screens-player-hint" onClick={onHint}>
          Show where to press
        </Button>
      )}
    </div>
  );
}

const key = (prompt: Prompt) =>
  `${prompt.link.on ?? "press"}|${prompt.link.event ?? ""}|${JSON.stringify(prompt.link.to)}`;

function PromptButton({ prompt, onFollow }: { prompt: Prompt; onFollow: (link: Link) => void }) {
  return (
    <Button
      size="sm"
      className="screens-player-way"
      title={prompt.words}
      onClick={() => onFollow(prompt.link)}
    >
      <span className="screens-player-way-words">{prompt.words}</span>
    </Button>
  );
}

/** The ways on that don't fit as chips, in a menu that opens upward from the row. */
function MoreWays({ ways, onFollow }: { ways: readonly Prompt[]; onFollow: (link: Link) => void }) {
  const menu = useActionMenu();
  return (
    <>
      <Button size="sm" variant="ghost" className="screens-player-more" {...menu.button}>
        More ways ({ways.length})
      </Button>
      <ActionMenu
        menu={menu}
        label="More ways"
        groups={[
          ways.map((prompt) => ({
            id: key(prompt),
            label: prompt.words,
            onSelect: () => onFollow(prompt.link),
          })),
        ]}
      />
    </>
  );
}
