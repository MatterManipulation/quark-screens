import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { buildChart } from "../../src/model/chart.js";
import { templateOf } from "../../src/model/data.js";
import { screenById } from "../../src/model/edit.js";
import { GRAIN_DATA_URI } from "../../src/model/grain.js";
import { effectiveMotions, effectiveTokens } from "../../src/model/library-view.js";
import { starterPaint } from "../../src/model/paint.js";
import { runCss } from "../../src/model/run-style.js";
import { runsOf } from "../../src/model/runs.js";
import {
  type Axis,
  type Css,
  childAxis,
  nodeCss,
  paintCss,
  progressBarCss,
  rootCss,
  screenCss,
} from "../../src/model/style.js";
import { makeResolver, type Resolver } from "../../src/model/tokens.js";
import type { DesignFile, Motions, Node, Screen } from "../../src/model/types.js";
import { underChain } from "../../src/model/under.js";
import { insetsOf, isPhone, keyboardHeight, keyboardIn, shownAt } from "../../src/model/widths.js";
import { registerDocFonts, registerFonts } from "./fonts.js";
import { Dots, Icon, Vector } from "./Glyphs.js";
import { Keyboard } from "./Keyboard.js";
import { MotionLayer } from "./MotionLayer.js";
import { motionLight } from "./motion-light.js";
import { scrollAttrs, useScrolls } from "./scroll.js";

export type Play = {
  /** Layers with a press link in the current step. */
  readonly pressable: ReadonlySet<string>;
  /** A pressable layer's link label, its name when nothing inside it reads as one. */
  readonly labels?: ReadonlyMap<string, string>;
  readonly onPress: (layer: string, label?: string) => void;
  readonly values: Readonly<Record<string, string>>;
  readonly onType: (layer: string, remember: string | undefined, value: string) => void;
  /** A field took or lost the focus: a phone shows its keyboard meanwhile. */
  readonly onFocusField?: (layer: string | undefined) => void;
  /** Clicking outside an overlay or on its scrim dismisses it back. */
  readonly onDismiss?: () => void;
};

export type ArtProps = {
  readonly file: DesignFile;
  readonly screen: Screen;
  readonly state?: string;
  readonly mode: string;
  /** Draw at another width (responsive preview); the device width otherwise. */
  readonly width?: number;
  readonly assetUrl: (id: string) => string | undefined;
  readonly play?: Play;
  /** No motion (the board at rest, pictures). */
  readonly still?: boolean;
  /**
   * Canvas layers play live (a hovered or selected board screen, the Components Sheet, Try it,
   * Compare); otherwise they show their still and hold no WebGL context.
   */
  readonly liveMotion?: boolean;
  /** Headless `look` and picture export: canvas layers wait for `settleMotions`' stills. */
  readonly capture?: boolean;
  /** Nothing focusable or pressable (pictures and card stills). */
  readonly inert?: boolean;
  /** The editor's tree, when it isn't the screen's own (a draft in a state). */
  readonly tree?: Node;
  /** The field being typed in while playing: on a phone the keyboard comes up for it. */
  readonly typing?: string;
  /** Suppress `under` screens while Player stages a live outgoing backdrop beneath an overlay. */
  readonly hideUnder?: boolean;
  /** Decorative outgoing transition snapshot: omits `data-layer` so live queries hit the incoming screen. */
  readonly outgoing?: boolean;
  /**
   * One component drawn alone at its true size: a hug height takes its content's height (no
   * 200 px floor), and a width of 0 or less takes its content's width.
   */
  readonly specimen?: boolean;
};

type Ctx = {
  readonly resolve: Resolver;
  readonly assetUrl: ArtProps["assetUrl"];
  readonly play?: Play;
  readonly still: boolean;
  /** Canvas layers play rather than show their still. */
  readonly liveMotion: boolean;
  /** Headless capture: canvas layers take the stills `settleMotions` paints. */
  readonly capture: boolean;
  /** The file's motions and its libraries' (`<kit>.<id>`). */
  readonly motions: Motions | undefined;
  /** The mode drawn and whether its ground reads light, for canvas layers. */
  readonly mode: string;
  readonly light: boolean;
  readonly insets: { readonly top: number; readonly bottom: number };
  /** The field with the keyboard's focus. */
  readonly focus?: string;
  /** Drawn beneath the screen being shown (`under`). */
  readonly beneath: boolean;
};

const css = (value: Css) => value as CSSProperties;

const readsAsText = (node: Node): boolean =>
  node.hidden !== true &&
  ((node.type === "text" && typeof node.text === "string" && node.text.trim() !== "") ||
    (node.children ?? []).some(readsAsText));

/** A hotspot's accessible name: its own label, else (when nothing inside reads) its link label or layer name. */
function pressName(node: Node, play: Play): string | undefined {
  if (typeof node.label === "string") return node.label;
  if (readsAsText(node)) return;
  return (
    play.labels?.get(templateOf(node.id)) ?? (typeof node.name === "string" ? node.name : undefined)
  );
}

/** What makes a layer pressable while playing; Icon and Dots take it too. */
export type Press = ReturnType<typeof pressHandlers>;

function pressHandlers(node: Node, ctx: Ctx) {
  const play = ctx.play;
  // Every row a repeat draws presses like the layer it copies.
  const id = templateOf(node.id);
  if (!play?.pressable.has(id)) return {};
  const press = (event: MouseEvent | KeyboardEvent) => {
    event.stopPropagation();
    play.onPress(id);
  };
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": pressName(node, play),
    onClick: press,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        press(event);
      }
    },
    "data-pressable": "",
  };
}

function Layer({
  node,
  parent,
  ctx,
}: {
  node: Node;
  parent: Axis | undefined;
  ctx: Ctx;
}): ReactNode {
  if (node.hidden === true) return null;
  const style = nodeCss(node, { resolve: ctx.resolve, parent, insets: ctx.insets });
  const press = pressHandlers(node, ctx);
  if (press.role) style.cursor = "pointer";
  // A screen drawn beneath another has no layers of its own to find, pick or measure.
  const layer = ctx.beneath ? undefined : node.id;
  const motion =
    !ctx.still && typeof node.motion === "string" && node.motion !== "none"
      ? node.motion
      : undefined;
  switch (node.type) {
    case "text": {
      const shown = typeof node.shows === "string" ? ctx.play?.values[node.shows] : undefined;
      const runs = shown === undefined ? runsOf(node) : undefined;
      return (
        <div data-layer={layer} data-motion={motion} style={css(style)} {...press}>
          {runs
            ? runs.map((run, index) => (
                // Runs are positions in one paragraph: the index is their identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: runs have no IDs of their own
                <span key={index} style={css(runCss(run, ctx.resolve))}>
                  {run.text}
                </span>
              ))
            : (shown ?? (typeof node.text === "string" ? node.text : ""))}
        </div>
      );
    }
    case "canvas":
      return (
        <MotionLayer
          node={node}
          layer={layer}
          style={css(style)}
          motions={ctx.motions}
          resolve={ctx.resolve}
          mode={ctx.mode}
          light={ctx.light}
          still={ctx.capture}
          live={ctx.liveMotion && !ctx.beneath}
          press={press.role ? press : undefined}
        />
      );
    case "icon":
      // A pressable icon takes the press and the focus itself (a wrapper of display: contents
      // can't be focused).
      return (
        <Icon
          node={node}
          layer={layer}
          motion={motion}
          style={style}
          press={press.role ? press : undefined}
        />
      );
    case "vector":
      return (
        <Vector
          node={node}
          layer={layer}
          motion={motion}
          style={style}
          resolve={ctx.resolve}
          press={press.role ? press : undefined}
        />
      );
    case "image": {
      // A picture per mode draws the one for the mode it is drawn in.
      const id = ctx.resolve.picture(node.src);
      const src = id === undefined ? undefined : ctx.assetUrl(id);
      const scrim = node.scrim !== undefined ? paintCss(ctx.resolve.value(node.scrim)) : undefined;
      const grain = typeof node.grain === "number" && node.grain > 0 ? node.grain : 0;
      const brief = typeof node.prompt === "string" && node.prompt.trim() ? node.prompt.trim() : "";
      if (src && !scrim && !grain)
        return (
          <img
            data-layer={layer}
            data-motion={motion}
            src={src}
            alt={typeof node.label === "string" ? node.label : ""}
            draggable={false}
            style={css(style)}
            {...press}
          />
        );
      if (src) {
        const { objectFit, ...wrapStyle } = style;
        return (
          <div
            data-layer={layer}
            data-motion={motion}
            className="screens-image-wrap"
            style={css({
              ...wrapStyle,
              position: wrapStyle.position ?? "relative",
              overflow: "hidden",
            })}
            {...press}
          >
            <img
              src={src}
              alt={typeof node.label === "string" ? node.label : ""}
              draggable={false}
              style={{
                width: "100%",
                height: "100%",
                display: "block",
                objectFit: (objectFit as CSSProperties["objectFit"]) ?? "cover",
                borderRadius: "inherit",
              }}
            />
            {scrim && (
              <span className="screens-scrim" aria-hidden="true" style={{ background: scrim }} />
            )}
            {grain > 0 && <GrainOverlay opacity={grain} />}
          </div>
        );
      }
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          className="screens-missing-picture"
          style={css({
            ...style,
            ...(scrim || grain > 0 || brief
              ? { position: style.position ?? "relative", overflow: "hidden" }
              : {}),
            background: style.background ?? starterPaint.missing,
          })}
          {...press}
        >
          {scrim && (
            <span className="screens-scrim" aria-hidden="true" style={{ background: scrim }} />
          )}
          {grain > 0 && <GrainOverlay opacity={grain} />}
          {brief && (
            <span
              className="screens-image-brief"
              aria-hidden="true"
              style={{
                color: starterPaint.briefText,
                fontFamily: (() => {
                  const sans = ctx.resolve.value("{font.sans}");
                  return typeof sans === "string" && !sans.startsWith("{")
                    ? sans
                    : starterPaint.font;
                })(),
              }}
            >
              {brief}
            </span>
          )}
        </div>
      );
    }
    case "field": {
      const remember = typeof node.remember === "string" ? node.remember : undefined;
      // While playing, what was typed is kept under "Remember as", else under the field itself.
      const value =
        ctx.play?.values[remember ?? node.id] ?? (typeof node.value === "string" ? node.value : "");
      const placeholder = typeof node.placeholder === "string" ? node.placeholder : "";
      if (ctx.play && !ctx.still)
        return (
          <input
            data-layer={layer}
            data-motion={motion}
            className="screens-field"
            value={value}
            placeholder={placeholder}
            aria-label={typeof node.label === "string" ? node.label : placeholder || "Text field"}
            aria-invalid={node.invalid === true || undefined}
            onChange={(event) => ctx.play?.onType(node.id, remember, event.target.value)}
            onFocus={() => ctx.play?.onFocusField?.(node.id)}
            onBlur={() => ctx.play?.onFocusField?.(undefined)}
            // A field with a press link keeps taking text; Enter presses it, like sending a form.
            onKeyDown={(event) => {
              if (!press.role || event.key !== "Enter") return;
              event.preventDefault();
              ctx.play?.onPress(node.id);
            }}
            data-pressable={press.role ? "" : undefined}
            style={css({ ...style, outline: "none", fontFamily: style.fontFamily ?? "inherit" })}
          />
        );
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          data-overlay={typeof node.overlay === "string" ? node.overlay : undefined}
          style={css(style)}
          aria-invalid={node.invalid === true || undefined}
          {...press}
        >
          {ctx.focus === node.id && !value && <Caret />}
          <span style={value ? undefined : { opacity: 0.62 }}>{value || placeholder}</span>
          {ctx.focus === node.id && value && <Caret />}
        </div>
      );
    }
    case "progress":
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          data-overlay={typeof node.overlay === "string" ? node.overlay : undefined}
          style={css(style)}
          {...(press.role
            ? press
            : {
                role: "progressbar",
                "aria-valuenow": Number(node.value ?? 0),
                "aria-valuemin": 0,
                "aria-valuemax": 100,
              })}
        >
          <div style={css(progressBarCss(node, ctx.resolve))} />
        </div>
      );
    case "dots":
      return (
        <Dots
          node={node}
          layer={layer}
          motion={motion}
          style={style}
          still={ctx.still}
          press={press}
        />
      );
    case "chart":
      return (
        <ChartLayer
          node={node}
          layer={layer}
          motion={motion}
          style={style}
          resolve={ctx.resolve}
          press={press}
        />
      );
    case "switch": {
      const remember = typeof node.remember === "string" ? node.remember : undefined;
      const raw =
        ctx.play?.values[remember ?? node.id] ??
        (typeof node.value === "string" ? node.value : "off");
      const on = raw === "on" || raw === "true";
      const accentRaw = ctx.resolve.value(node.color ?? "{color.accent}");
      const accent =
        typeof accentRaw === "string" && !accentRaw.startsWith("{")
          ? accentRaw
          : starterPaint.accent;
      const offBg = style.background ?? starterPaint.missing;
      const trackStyle: Css = {
        ...style,
        background: on ? accent : offBg,
        justifyContent: on ? "flex-end" : "flex-start",
        border: style.border ?? "none",
        ...(ctx.play && !ctx.still && { cursor: "pointer" }),
      };
      const label =
        typeof node.label === "string"
          ? node.label
          : typeof node.name === "string"
            ? node.name
            : "Switch";
      const onThumbRaw = ctx.resolve.value("{color.on-accent}");
      const onThumb =
        typeof onThumbRaw === "string" && !onThumbRaw.startsWith("{")
          ? onThumbRaw
          : starterPaint.ground;
      const thumb = (
        <span
          className="screens-switch-thumb"
          aria-hidden="true"
          style={{
            background: on ? onThumb : starterPaint.ground,
            boxShadow: starterPaint.controlShadow,
          }}
        />
      );
      if (ctx.play && !ctx.still) {
        return (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={label}
            data-layer={layer}
            data-motion={motion}
            data-pressable=""
            className="screens-switch"
            style={css(trackStyle)}
            onClick={(event) => {
              event.stopPropagation();
              ctx.play?.onType(node.id, remember, on ? "off" : "on");
              if (press.role) ctx.play?.onPress(templateOf(node.id));
            }}
          >
            {thumb}
          </button>
        );
      }
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          className="screens-switch"
          style={css(trackStyle)}
          {...press}
        >
          {thumb}
        </div>
      );
    }
    case "slider": {
      const remember = typeof node.remember === "string" ? node.remember : undefined;
      const raw =
        ctx.play?.values[remember ?? node.id] ??
        (typeof node.value === "string" ? node.value : "50");
      const num = Math.max(0, Math.min(100, Number.isFinite(Number(raw)) ? Number(raw) : 50));
      const accentRaw = ctx.resolve.value(node.color ?? "{color.accent}");
      const accent =
        typeof accentRaw === "string" && !accentRaw.startsWith("{")
          ? accentRaw
          : starterPaint.accent;
      const trackBg = style.background ?? starterPaint.missing;
      const label =
        typeof node.label === "string"
          ? node.label
          : typeof node.name === "string"
            ? node.name
            : "Slider";
      const { background: _bg, ...holderStyle } = style;
      const sliderH = typeof node.h === "number" ? node.h : 24;
      const trackH = Math.max(3, Math.round(sliderH * 0.2));
      const thumbSize = Math.max(10, Math.min(24, Math.round(sliderH * 0.72)));
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          className="screens-slider"
          style={css(holderStyle)}
        >
          <div
            className="screens-slider-track"
            style={{ height: trackH, background: String(trackBg) }}
          >
            <div className="screens-slider-fill" style={{ width: `${num}%`, background: accent }} />
          </div>
          <span
            className="screens-slider-thumb"
            aria-hidden="true"
            style={{
              left: `${num}%`,
              width: thumbSize,
              height: thumbSize,
              background: starterPaint.ground,
              borderColor: accent,
              boxShadow: starterPaint.controlShadow,
            }}
          />
          {ctx.play && !ctx.still && (
            <input
              type="range"
              className="screens-slider-input"
              aria-label={label}
              min={0}
              max={100}
              value={num}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => ctx.play?.onType(node.id, remember, event.target.value)}
            />
          )}
        </div>
      );
    }
    case "segmented": {
      const remember = typeof node.remember === "string" ? node.remember : undefined;
      const opts =
        Array.isArray(node.labels) && node.labels.length > 0
          ? node.labels.filter((l): l is string => typeof l === "string")
          : ["First", "Second"];
      const current =
        ctx.play?.values[remember ?? node.id] ??
        (typeof node.value === "string" && opts.includes(node.value)
          ? node.value
          : (opts[0] ?? ""));
      const chips = node.fill === "transparent";
      const pickColor = (tokens: readonly string[], fallback: string) => {
        for (const token of tokens) {
          const v = ctx.resolve.value(token);
          if (typeof v === "string" && !v.startsWith("{")) return v;
        }
        return fallback;
      };
      const activeBg = chips
        ? pickColor(["{color.accent-tint}", "{color.accent-soft}"], starterPaint.fill)
        : pickColor(["{color.surface}"], starterPaint.ground);
      const activeFg = pickColor(
        [typeof node.color === "string" ? node.color : "{color.text}", "{color.text}"],
        starterPaint.ink,
      );
      const mutedFg = pickColor(
        ["{color.text-muted}", "{color.text-secondary}"],
        starterPaint.colour,
      );
      const chipActiveBorder = chips
        ? pickColor(["{color.accent}"], starterPaint.accent)
        : undefined;
      const chipIdleBorder = chips
        ? pickColor(["{color.border}", "{color.border-subtle}"], starterPaint.stroke)
        : undefined;
      const itemRadius =
        typeof node.radius === "number"
          ? node.radius >= 999
            ? 999
            : Math.max(2, node.radius - (chips ? 0 : 3))
          : 7;
      const live = Boolean(ctx.play && !ctx.still);
      const segLabel =
        typeof node.label === "string"
          ? node.label
          : typeof node.name === "string"
            ? node.name
            : "Segmented control";
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          data-chips={chips || undefined}
          className="screens-segmented"
          {...(live ? { role: "tablist" as const, "aria-label": segLabel } : {})}
          style={css(style)}
        >
          {opts.map((opt, index) => {
            const active = opt === current;
            const itemStyle: CSSProperties = {
              background: active ? activeBg : "transparent",
              color: active ? activeFg : mutedFg,
              fontWeight: active ? 600 : 500,
              borderRadius: itemRadius,
              ...(chips
                ? {
                    border: `1px solid ${active ? chipActiveBorder : chipIdleBorder}`,
                    padding: "4px 12px",
                  }
                : active
                  ? { boxShadow: starterPaint.controlShadow }
                  : {}),
              cursor: live ? "pointer" : "default",
            };
            const selectOpt = (next: string) => {
              ctx.play?.onType(node.id, remember, next);
              if (press.role) ctx.play?.onPress(templateOf(node.id), next);
            };
            return live ? (
              <button
                key={opt}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-pressable=""
                className="screens-segmented-item"
                data-active={active || undefined}
                style={itemStyle}
                onClick={(event) => {
                  event.stopPropagation();
                  selectOpt(opt);
                }}
                onKeyDown={(event) => {
                  const delta =
                    event.key === "ArrowRight"
                      ? 1
                      : event.key === "ArrowLeft"
                        ? -1
                        : event.key === "Home"
                          ? -index
                          : event.key === "End"
                            ? opts.length - 1 - index
                            : 0;
                  if (!delta) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const nextIndex = (index + delta + opts.length) % opts.length;
                  const nextOpt = opts[nextIndex];
                  if (nextOpt !== undefined) selectOpt(nextOpt);
                  const tabs =
                    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                      '[role="tab"]',
                    );
                  tabs?.[nextIndex]?.focus();
                }}
              >
                {opt}
              </button>
            ) : (
              <span
                key={opt}
                className="screens-segmented-item"
                data-active={active || undefined}
                style={itemStyle}
              >
                {opt}
              </span>
            );
          })}
        </div>
      );
    }
    default: {
      const inner = childAxis(node);
      const grain = typeof node.grain === "number" && node.grain > 0 ? node.grain : 0;
      const dismissOverlay =
        typeof node.overlay === "string" && !press.role && ctx.play?.onDismiss && !ctx.still;
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          data-overlay={typeof node.overlay === "string" ? node.overlay : undefined}
          style={css(style)}
          {...scrollAttrs(node, false)}
          {...press}
          {...(dismissOverlay && {
            onClick: (event: MouseEvent) => {
              if (event.target === event.currentTarget) {
                event.stopPropagation();
                ctx.play?.onDismiss?.();
              }
            },
          })}
        >
          {(node.children ?? []).map((child) => (
            <Layer key={child.id} node={child} parent={inner} ctx={ctx} />
          ))}
          {grain > 0 && <GrainOverlay opacity={grain} />}
        </div>
      );
    }
  }
}

/** Procedural film-grain texture overlay — keeps parent backgroundImage clear for contrast checks. */
function GrainOverlay({ opacity }: { readonly opacity: number }) {
  return (
    <span
      className="screens-grain"
      aria-hidden="true"
      style={{ opacity, backgroundImage: `url("${GRAIN_DATA_URI}")` }}
    />
  );
}

/** Editable SVG chart layer with scoped gradient IDs and crisp HTML X-axis labels. */
function ChartLayer({
  node,
  layer,
  motion,
  style,
  resolve,
  press,
}: {
  readonly node: Node;
  readonly layer: string | undefined;
  readonly motion: string | undefined;
  readonly style: Css;
  readonly resolve: Resolver;
  readonly press: Press;
}) {
  const scope = useId();
  const built = buildChart(node, resolve, `${node.id}-${scope}`);
  const roleAttrs = press.role
    ? press
    : {
        role: "img" as const,
        "aria-label":
          typeof node.label === "string"
            ? node.label
            : typeof node.name === "string"
              ? node.name
              : "Chart",
      };
  return (
    <div
      data-layer={layer}
      data-motion={motion}
      className="screens-chart"
      style={css(style)}
      {...roleAttrs}
    >
      <svg
        className="screens-chart-svg"
        viewBox={built.viewBox}
        preserveAspectRatio={built.preserveAspectRatio}
        aria-hidden="true"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: deterministic internal SVG generated by buildChart
        dangerouslySetInnerHTML={{ __html: built.markup }}
      />
      {built.labels.length > 0 && (
        <div
          className="screens-chart-labels"
          data-kind={built.kind}
          style={{
            color: built.labelColor,
            fontFamily: (() => {
              const sans = resolve.value("{font.sans}");
              return typeof sans === "string" && !sans.startsWith("{") ? sans : starterPaint.font;
            })(),
            ...(built.kind === "bar" && {
              gridTemplateColumns: `repeat(${Math.max(built.slots, built.labels.length)}, minmax(0, 1fr))`,
            }),
          }}
        >
          {built.labels.map((label, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: axis labels are positional
            <span key={index}>{label}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Where typing goes in a still picture of a focused field. */
function Caret() {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 2,
        height: "1.2em",
        marginInline: 1,
        borderRadius: 1,
        background: "currentColor",
        flexShrink: 0,
      }}
    />
  );
}

/** Scroll the root so the focused field sits above the keyboard, as a phone does. */
function useFocusInView(
  holder: { readonly current: HTMLElement | null },
  focus: string | undefined,
  room: number,
) {
  useLayoutEffect(() => {
    const root = holder.current;
    if (!root || !focus || !room) return;
    const field = root.querySelector<HTMLElement>(`[data-layer="${CSS.escape(focus)}"]`);
    if (!field) return;
    const scale = root.getBoundingClientRect().height / (root.offsetHeight || 1) || 1;
    const box = root.getBoundingClientRect();
    const own = field.getBoundingClientRect();
    const below = (own.bottom - box.bottom) / scale + 16;
    const above = (box.top - own.top) / scale + 16;
    if (below > 0) root.scrollTop += below;
    else if (above > 0) root.scrollTop -= above;
  }, [holder, focus, room]);
}

type BodyProps = Pick<
  ArtProps,
  "file" | "screen" | "state" | "mode" | "assetUrl" | "play" | "tree" | "typing"
> & {
  readonly width: number;
  readonly still: boolean;
  readonly liveMotion: boolean;
  readonly capture: boolean;
  readonly beneath: boolean;
  /** A hug-width specimen: the root takes its content's width. */
  readonly fit?: boolean;
};

/** One screen's layers (and its keyboard), inside the frame Art draws. */
function Body({
  file,
  screen,
  state,
  mode,
  width,
  assetUrl,
  play,
  still,
  liveMotion,
  capture,
  tree,
  typing,
  beneath,
  fit = false,
}: BodyProps) {
  // Linked libraries' tokens sit beneath the file's own (memoised per file, so this holds).
  const tokens = effectiveTokens(file);
  const drawnMode = screen.mode ?? mode;
  const resolve = useMemo(() => makeResolver(tokens, drawnMode), [tokens, drawnMode]);
  // Instances drawn as layers, data sets filled, then the width's changes: the one path
  // every viewer uses (shownAt), so they all show the same thing, beneath or not.
  const root = shownAt(file, screen, { state, width, tree });
  const phone = isPhone(width, screen.h);
  const keyboard = phone
    ? (keyboardIn(screen, state, root) ?? (typing ? { focus: typing } : undefined))
    : undefined;
  const insets = insetsOf(screen, width);
  const keys = keyboard ? keyboardHeight(insets) : 0;
  // The keyboard covers the home indicator, so nothing pads for it while it is up.
  const ctx: Ctx = {
    resolve,
    assetUrl,
    play,
    still,
    liveMotion: liveMotion && !capture,
    capture,
    motions: effectiveMotions(file),
    mode: drawnMode,
    light: motionLight(resolve, drawnMode, root.fill),
    insets: keyboard ? { top: insets.top, bottom: 0 } : insets,
    focus: keyboard?.focus,
    beneath,
  };
  const inner = childAxis(root);
  const holder = useRef<HTMLDivElement>(null);
  useScrolls(holder);
  useFocusInView(holder, beneath ? undefined : keyboard?.focus, keys);
  return (
    <>
      <div
        ref={holder}
        data-layer={beneath ? undefined : root.id}
        data-root=""
        data-motion={
          !still && typeof root.motion === "string" && root.motion !== "none"
            ? root.motion
            : undefined
        }
        style={css(
          rootCss(root, { resolve, parent: undefined, insets: ctx.insets }, screen.h, keys, fit),
        )}
        {...scrollAttrs(root, true)}
        {...pressHandlers(root, ctx)}
        {...(!beneath &&
          !still &&
          root.fill === undefined &&
          play?.onDismiss &&
          !pressHandlers(root, ctx).role && {
            onClick: (event: MouseEvent) => {
              if (event.target === event.currentTarget) {
                event.stopPropagation();
                play.onDismiss?.();
              }
            },
          })}
      >
        {(root.children ?? []).map((child) => (
          <Layer key={child.id} node={child} parent={inner} ctx={ctx} />
        ))}
        {typeof root.grain === "number" && root.grain > 0 && <GrainOverlay opacity={root.grain} />}
      </div>
      {keyboard && <Keyboard height={keys} bottom={insets.bottom} mode={drawnMode} />}
    </>
  );
}

// Each screen beneath is a layer of its own at the frame's size; its overlays stay inside it.
const underCss: CSSProperties = {
  position: "absolute",
  inset: 0,
  overflow: "hidden",
  isolation: "isolate",
  pointerEvents: "none",
};

/** What every screen draws from beside its own layers; the pages only reach it through `under`. */
export const drawnFrom = [
  "tokens",
  "components",
  "motions",
  "libraries",
  "breakpoints",
  "data",
  "assets",
] as const satisfies readonly (keyof DesignFile)[];

const drawsUnder = (screen: Screen) =>
  screen.under !== undefined || (screen.states ?? []).some((state) => state.under !== undefined);

/**
 * Art draws again only when what it draws from changed: another screen's edit gives the file a
 * new identity but keeps these fields, so the board's other screens stay as they are. A screen
 * with a screen beneath it reads the pages, so it draws again with any change to the file.
 */
export function sameArtProps(prev: ArtProps, next: ArtProps): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<keyof ArtProps>;
  for (const key of keys) if (key !== "file" && !Object.is(prev[key], next[key])) return false;
  if (prev.file === next.file) return true;
  if (drawsUnder(prev.screen) || drawsUnder(next.screen)) return false;
  return drawnFrom.every((key) => prev.file[key] === next.file[key]);
}

export const Art = memo(function Art({
  file,
  screen,
  state,
  mode,
  width,
  assetUrl,
  play,
  still = false,
  liveMotion = false,
  capture = false,
  inert = false,
  tree,
  typing,
  hideUnder = false,
  outgoing = false,
  specimen = false,
}: ArtProps) {
  // Every place a design is drawn (board, Try it, card, review) uses Screens' own fonts:
  // registered once per window, so a fresh home doesn't fall back to Matter's.
  useEffect(() => {
    void registerFonts();
  }, []);
  useEffect(() => {
    void registerDocFonts(file, assetUrl);
  }, [file, assetUrl]);
  // A sheet or menu over another screen: the screens beneath, bottom first, never pressable.
  const beneath = useMemo(
    () => [...underChain((id) => screenById(file, id), screen, state)].reverse(),
    [file, screen, state],
  );
  const drawnWidth = width ?? screen.w;
  return (
    <div
      className="screens-art"
      data-screen={screen.id}
      style={css(screenCss(drawnWidth, screen.h, specimen))}
      data-specimen={specimen || undefined}
      inert={inert || undefined}
    >
      {!hideUnder && beneath.length > 0 && (
        <div className="screens-under" aria-hidden="true" inert style={{ ...underCss, zIndex: 0 }}>
          {beneath.map((item) => (
            <div key={`${item.screen.id}:${item.state ?? ""}`} style={underCss}>
              <Body
                file={file}
                screen={item.screen}
                state={item.state}
                mode={mode}
                width={drawnWidth}
                assetUrl={assetUrl}
                still
                liveMotion={false}
                capture={capture}
                beneath
              />
            </div>
          ))}
        </div>
      )}
      <Body
        file={file}
        screen={screen}
        state={state}
        mode={mode}
        width={drawnWidth}
        assetUrl={assetUrl}
        play={play}
        still={still}
        liveMotion={liveMotion}
        capture={capture}
        tree={tree}
        typing={typing}
        beneath={outgoing}
        fit={specimen && drawnWidth <= 0}
      />
    </div>
  );
}, sameArtProps);
