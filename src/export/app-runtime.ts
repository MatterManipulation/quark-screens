// The packet app's own code, the same for every file: how a flow plays (presses, timers,
// outside events, back), the small parts the screens use, and the page around them.
import { GRAIN_DATA_URI } from "../model/grain.js";

export const runtimeTs = `// How the flow plays: the links printed in flow.ts, followed as Screens' Try it follows them.
export type Step = { readonly screen: string; readonly state: string };
export type Link = {
  readonly from: { readonly screen: string; readonly state?: string; readonly layer?: string };
  readonly on?: "press" | "after" | "event";
  readonly after?: number;
  readonly event?: string;
  readonly label?: string;
  /** What the flow panel calls a way on that isn't a press of a layer. */
  readonly words?: string;
  readonly to: { readonly screen: string; readonly state?: string } | "back" | null;
};
export type Flow = {
  readonly start: Step;
  /** The links that apply at each step ("screen" or "screen:state"). */
  readonly steps: Readonly<Record<string, readonly Link[]>>;
  /** Steps that are an intended ending. */
  readonly ends: readonly string[];
};
export type Play = {
  readonly step: Step;
  readonly history: readonly Step[];
  readonly values: Readonly<Record<string, string>>;
  readonly finished: boolean;
  /** Counts arrivals, so a timer from an earlier one does nothing. */
  readonly visit: number;
};

export const keyOf = (step: Step) => (step.state === "default" ? step.screen : \`\${step.screen}:\${step.state}\`);
const stepOf = (to: { readonly screen: string; readonly state?: string }): Step => ({
  screen: to.screen,
  state: to.state ?? "default",
});
const onOf = (link: Link) => link.on ?? "press";

export function start(flow: Flow, at?: Step): Play {
  const step = at && flow.steps[keyOf(at)] ? at : flow.start;
  return { step, history: [], values: {}, finished: false, visit: 0 };
}

function usable(flow: Flow, play: Play): Link[] {
  if (play.finished) return [];
  return (flow.steps[keyOf(play.step)] ?? []).filter((link) => {
    if (link.to === "back") return play.history.length > 0;
    if (link.to === null) return true;
    // A timer or event back to the step it starts from changes nothing.
    return onOf(link) === "press" && link.from.layer !== undefined ? true : keyOf(stepOf(link.to)) !== keyOf(play.step);
  });
}

export function follow(play: Play, link: Link): Play {
  if (link.to === null) return { ...play, finished: true };
  if (link.to === "back") return back(play);
  return { ...play, step: stepOf(link.to), history: [...play.history, play.step], visit: play.visit + 1 };
}

export function back(play: Play): Play {
  if (play.finished) return { ...play, finished: false, visit: play.visit + 1 };
  const previous = play.history.at(-1);
  if (!previous) return play;
  return { ...play, step: previous, history: play.history.slice(0, -1), visit: play.visit + 1 };
}

export function press(flow: Flow, play: Play, layer: string, label?: string): Play {
  const candidates = usable(flow, play).filter((item) => onOf(item) === "press" && item.from.layer === layer);
  const link = label !== undefined
    ? (candidates.find((item) => item.label === label) ?? candidates.find((item) => item.label === undefined))
    : candidates[0];
  return link ? follow(play, link) : play;
}

/** An outside event your app raises ("Code read"): it moves the flow on where a link waits for it. */
export function emit(flow: Flow, play: Play, event: string): Play {
  const link = usable(flow, play).find((item) => item.on === "event" && item.event === event);
  return link ? follow(play, link) : play;
}

export function typed(play: Play, key: string, value: string): Play {
  return { ...play, values: { ...play.values, [key]: value } };
}

/** The soonest timer at this step. */
export function timer(flow: Flow, play: Play): Link | undefined {
  return usable(flow, play)
    .filter((link) => link.on === "after")
    .sort((a, b) => (a.after ?? 0) - (b.after ?? 0))[0];
}

/** What the step waits for besides presses: outside events and links with no layer. */
export function waits(flow: Flow, play: Play): readonly Link[] {
  return usable(flow, play).filter((link) => link.on === "event" || (onOf(link) === "press" && link.from.layer === undefined));
}

export const ends = (flow: Flow, play: Play) => play.finished || flow.ends.includes(keyOf(play.step));
`;

export const uiTsx = `// Small parts the printed screens share.
import { type KeyboardEvent, useId } from "react";
import fixtures from "./fixtures.json";
import { icons } from "./icons";

export type ScreenProps<State extends string> = {
  readonly state?: State;
  readonly mode?: string;
  /** What was typed, by the name a field remembers it as. */
  readonly values?: Readonly<Record<string, string>>;
  /** A layer with a link was pressed, by its layer ID (and optional tab label). */
  readonly onPress?: (layer: string, label?: string) => void;
  readonly onType?: (key: string, value: string) => void;
};

export function Icon({
  name,
  label,
  strokeWidth = 2,
  fill,
  ...rest
}: {
  readonly name: string;
  readonly label?: string;
  readonly strokeWidth?: number;
  /** Fill the button the icon sits in. */
  readonly fill?: boolean;
  readonly className?: string;
  readonly "data-testid"?: string;
}) {
  return (
    <svg
      {...rest}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={fill ? { width: "100%", height: "100%", display: "block" } : undefined}
      // The icon set's own markup, printed into icons.ts.
      dangerouslySetInnerHTML={{ __html: icons[name] ?? "" }}
    />
  );
}

/** Three dots that take turns while something works. */
export function Dots({ className, dotClassName, ...rest }: { readonly className: string; readonly dotClassName: string; readonly "data-testid"?: string }) {
  return (
    <span {...rest} className={\`\${className} screens-dots\`} role="presentation">
      <span className={dotClassName} />
      <span className={dotClassName} />
      <span className={dotClassName} />
    </span>
  );
}

/** A chart layer with per-instance scoped gradient IDs and crisp HTML axis labels. */
export function Chart({
  data,
  label,
  ...rest
}: {
  readonly data: {
    readonly kind: string;
    readonly slots: number;
    readonly viewBox: string;
    readonly preserveAspectRatio: string;
    readonly markup: string;
    readonly labels: readonly string[];
    readonly labelColor: string;
  } | null;
  readonly label?: string;
} & Record<string, unknown>) {
  const scope = useId().replace(/[^A-Za-z0-9_-]/g, "_");
  if (!data) return null;
  const scoped = data.markup.replaceAll("ch-S-", \`ch-\${scope}-\`);
  return (
    <div {...rest} role={label ? "img" : undefined} aria-label={label}>
      <svg
        viewBox={data.viewBox}
        preserveAspectRatio={data.preserveAspectRatio}
        aria-hidden={true}
        style={{ width: "100%", flex: "1 1 0", minHeight: 0, display: "block", overflow: "visible" }}
        dangerouslySetInnerHTML={{ __html: scoped }}
      />
      {data.labels.length > 0 && (
        <div
          style={{
            display: data.kind === "bar" ? "grid" : "flex",
            ...(data.kind === "bar"
              ? {
                  gridTemplateColumns: \`repeat(\${Math.max(data.slots, data.labels.length)}, minmax(0, 1fr))\`,
                  textAlign: "center",
                }
              : { justifyContent: "space-between" }),
            gap: 4,
            paddingTop: 6,
            fontFamily: "var(--font-sans, Inter, sans-serif)",
            fontSize: 11,
            fontVariantNumeric: "tabular-nums",
            color: data.labelColor,
          }}
        >
          {data.labels.map((item, i) => (
            <span key={i}>{item}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** The ID a repeated row's copy of a layer takes: the first keeps it, the rest add #2, #3… */
export const copy = (id: string, index: number) => (index === 0 ? id : \`\${id}#\${index + 1}\`);

/** Words with a row's fields filled in: "{data.name}" → the row's name. */
export const fill = (row: Readonly<Record<string, unknown>>, text: string | undefined) =>
  text?.replace(/\\{data\\.([A-Za-z0-9_-]+)\\}/g, (_, name: string) => String(row[name] ?? ""));

type Sets = Readonly<Record<string, Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>>>;
/** A data set's rows in one sample (fixtures.json). */
export const rows = (set: string, sample: string | null) =>
  (sample === null ? undefined : (fixtures as Sets)[set]?.[sample]) ?? [];

/** Enter or Space presses a layer that acts as a button without being one. */
export const pressKeys = (press: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  press();
};

const scrolledRefs = new Map<string, (element: HTMLElement | null) => void>();
/** A frame shown scrolled as it is drawn: px along its axis, "end", or null for its start.
 * One ref per place, so a re-render doesn't pull back a person who scrolled. */
export const scrolled = (at: number | "end" | null, axis: "x" | "y" = "y") => {
  const key = String(at) + ":" + axis;
  const known = scrolledRefs.get(key);
  if (known) return known;
  const ref = (element: HTMLElement | null) => {
    if (!element) return;
    const now = () => (axis === "x" ? element.scrollLeft : element.scrollTop);
    const go = () => {
      const room =
        axis === "x"
          ? element.scrollWidth - element.clientWidth
          : element.scrollHeight - element.clientHeight;
      const offset = at === null ? 0 : Math.max(0, at === "end" ? room : Math.min(at, room));
      if (axis === "x") element.scrollLeft = offset;
      else element.scrollTop = offset;
      return now();
    };
    const put = go();
    // Words take their room once the fonts are in: the end moves with them, unless the
    // person has scrolled meanwhile.
    if (at !== null)
      void document.fonts?.ready.then(() => {
        if (Math.abs(now() - put) <= 1) go();
      });
  };
  scrolledRefs.set(key, ref);
  return ref;
};
`;

export const baseCss = `/* The page around the screens, and a reset the screens' own rules build on. */
@layer reset {
  :where(.screens-app) *,
  :where(.screens-app) *::before,
  :where(.screens-app) *::after {
    box-sizing: border-box;
  }
  :where(.screens-app) :where(div, span, button, input, img, svg) {
    margin: 0;
  }
  :where(.screens-app) :where(button) {
    all: unset;
    display: block;
    box-sizing: border-box;
    cursor: pointer;
  }
  :where(.screens-app) :where(button:disabled) {
    cursor: default;
  }
  :where(.screens-app) :where(input) {
    border: 0;
    border-radius: 0;
    padding: 0;
    appearance: none;
    background-color: transparent;
    background-clip: padding-box;
    color: inherit;
    font: inherit;
    outline: none;
  }
  :where(.screens-app) ::-webkit-scrollbar {
    display: none;
  }
}

body {
  margin: 0;
}
.screens-app {
  display: flex;
  align-items: flex-start;
  gap: 24px;
  isolation: isolate;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
.screens-app :focus-visible {
  outline: 2px solid var(--color-accent, Highlight);
  outline-offset: 2px;
}
.screens-grain {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background-image: url("${GRAIN_DATA_URI}");
  background-repeat: repeat;
  background-size: 64px 64px;
  mix-blend-mode: overlay;
}
.screens-scrim {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.screens-switch {
  transition: background-color 140ms ease;
}
.screens-switch-thumb {
  display: block;
  height: 100%;
  aspect-ratio: 1;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  pointer-events: none;
}
.screens-slider-track {
  position: relative;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  overflow: hidden;
  pointer-events: none;
}
.screens-slider-fill {
  height: 100%;
  border-radius: inherit;
}
.screens-slider-thumb {
  position: absolute;
  top: 50%;
  width: 18px;
  height: 18px;
  border: 2px solid transparent;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.screens-slider-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.screens-slider:has(.screens-slider-input:focus-visible) .screens-slider-thumb {
  outline: 2px solid var(--color-accent, Highlight);
  outline-offset: 2px;
}
.screens-segmented-item {
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 5px 10px;
  border-radius: 7px;
  font: inherit;
  white-space: nowrap;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease;
}
.screens-segmented:not([data-chips]) .screens-segmented-item[aria-selected="true"] {
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
}

.screens-dots > span {
  opacity: 0.3;
  animation: screens-dots 1s steps(1, end) infinite;
}
.screens-dots > span:nth-child(2) {
  animation-delay: 0.333s;
}
.screens-dots > span:nth-child(3) {
  animation-delay: 0.667s;
}
[data-still] .screens-dots > span {
  animation: none;
}
[data-still] .screens-dots > span:first-child {
  opacity: 1;
}
@keyframes screens-dots {
  0%,
  66% {
    opacity: 0.3;
  }
  33% {
    opacity: 1;
  }
}
.screens-app [data-motion="spin"] {
  animation: screens-spin 12s linear infinite;
}
.screens-app [data-motion="pulse"] {
  animation: screens-pulse 2.4s ease-in-out infinite;
}
.screens-app [data-motion="float"] {
  animation: screens-float 3.6s ease-in-out infinite;
}
.screens-app [data-motion="shimmer"] {
  animation: screens-shimmer 1.8s ease-in-out infinite;
}
[data-still] [data-motion] {
  animation: none;
}
@keyframes screens-spin {
  to {
    rotate: 360deg;
  }
}
@keyframes screens-pulse {
  0%,
  100% {
    scale: 1;
  }
  50% {
    scale: 0.965;
  }
}
@keyframes screens-float {
  0%,
  100% {
    translate: 0 0;
  }
  50% {
    translate: 0 -8px;
  }
}
@keyframes screens-shimmer {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 0.9;
  }
}
@media (prefers-reduced-motion: reduce) {
  .screens-dots > span {
    animation: none;
    opacity: 0.6;
  }
  .screens-app [data-motion] {
    animation: none;
  }
}

/* The flow's controls beside the screen; ?bare hides them. */
.screens-panel {
  display: grid;
  gap: 8px;
  min-width: 220px;
  padding: 16px;
  font: 13px/1.4 system-ui, sans-serif;
  color: #3a3a38;
}
.screens-panel h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.screens-panel p {
  margin: 0;
  color: #6b6b68;
}
.screens-panel button {
  padding: 6px 10px;
  border: 1px solid #c9c9c5;
  border-radius: 6px;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
`;
