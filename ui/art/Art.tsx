import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { templateOf } from "../../src/model/data.js";
import { screenById } from "../../src/model/edit.js";
import { starterPaint } from "../../src/model/paint.js";
import { runCss } from "../../src/model/run-style.js";
import { runsOf } from "../../src/model/runs.js";
import {
  type Axis,
  type Css,
  childAxis,
  nodeCss,
  progressBarCss,
  rootCss,
  screenCss,
} from "../../src/model/style.js";
import { makeResolver, type Resolver } from "../../src/model/tokens.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import { underChain } from "../../src/model/under.js";
import { insetsOf, isPhone, keyboardHeight, keyboardIn, shownAt } from "../../src/model/widths.js";
import { registerFonts } from "./fonts.js";
import { Dots, Icon, Vector } from "./Glyphs.js";
import { Keyboard } from "./Keyboard.js";
import { scrollAttrs, useScrolls } from "./scroll.js";

export type Play = {
  /** Layers with a press link in the current step. */
  readonly pressable: ReadonlySet<string>;
  /** A pressable layer's link label, its name when nothing inside it reads as one. */
  readonly labels?: ReadonlyMap<string, string>;
  readonly onPress: (layer: string) => void;
  readonly values: Readonly<Record<string, string>>;
  readonly onType: (layer: string, remember: string | undefined, value: string) => void;
  /** A field took or lost the focus: a phone shows its keyboard meanwhile. */
  readonly onFocusField?: (layer: string | undefined) => void;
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
  /** Nothing focusable or pressable (pictures and card stills). */
  readonly inert?: boolean;
  /** The editor's tree, when it isn't the screen's own (a draft in a state). */
  readonly tree?: Node;
  /** The field being typed in while playing: on a phone the keyboard comes up for it. */
  readonly typing?: string;
};

type Ctx = {
  readonly resolve: Resolver;
  readonly assetUrl: ArtProps["assetUrl"];
  readonly play?: Play;
  readonly still: boolean;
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
      return src ? (
        <img
          data-layer={layer}
          data-motion={motion}
          src={src}
          alt={typeof node.label === "string" ? node.label : ""}
          draggable={false}
          style={css(style)}
          {...press}
        />
      ) : (
        <div
          data-layer={layer}
          data-motion={motion}
          className="screens-missing-picture"
          style={css({ ...style, background: style.background ?? starterPaint.missing })}
          {...press}
        />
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
    default: {
      const inner = childAxis(node);
      return (
        <div
          data-layer={layer}
          data-motion={motion}
          style={css(style)}
          {...scrollAttrs(node, false)}
          {...press}
        >
          {(node.children ?? []).map((child) => (
            <Layer key={child.id} node={child} parent={inner} ctx={ctx} />
          ))}
        </div>
      );
    }
  }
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
  readonly beneath: boolean;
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
  tree,
  typing,
  beneath,
}: BodyProps) {
  const resolve = useMemo(
    () => makeResolver(file.tokens, screen.mode ?? mode),
    [file.tokens, screen.mode, mode],
  );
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
        data-motion={
          !still && typeof root.motion === "string" && root.motion !== "none"
            ? root.motion
            : undefined
        }
        style={css(
          rootCss(root, { resolve, parent: undefined, insets: ctx.insets }, screen.h, keys),
        )}
        {...scrollAttrs(root, true)}
        {...pressHandlers(root, ctx)}
      >
        {(root.children ?? []).map((child) => (
          <Layer key={child.id} node={child} parent={inner} ctx={ctx} />
        ))}
      </div>
      {keyboard && <Keyboard height={keys} bottom={insets.bottom} mode={screen.mode ?? mode} />}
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

export const Art = memo(function Art({
  file,
  screen,
  state,
  mode,
  width,
  assetUrl,
  play,
  still = false,
  inert = false,
  tree,
  typing,
}: ArtProps) {
  // Every place a design is drawn (board, Try it, card, review) uses Screens' own fonts:
  // registered once per window, so a fresh home doesn't fall back to Matter's.
  useEffect(() => {
    void registerFonts();
  }, []);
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
      style={css(screenCss(drawnWidth, screen.h))}
      inert={inert || undefined}
    >
      {beneath.length > 0 && (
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
        tree={tree}
        typing={typing}
        beneath={false}
      />
    </div>
  );
});
