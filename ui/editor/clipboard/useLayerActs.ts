// The hand's acts on picked layers, one set for keys, the layer menu and the dock: copy,
// cut, paste, duplicate, delete, wrap, unwrap, copy and paste properties, add a layer.
// Each act is one batch, so one undo step. Ctrl/Cmd+C, X and V go through the system
// clipboard's events (words out, words in) and fall back to the quark's own copy.
import { createContext, useContext, useEffect, useRef } from "react";
import { duplicateSteps, outermost } from "../../../src/model/duplicate.js";
import type { Op } from "../../../src/model/edit.js";
import { effectiveTokens } from "../../../src/model/library-view.js";
import { findNode } from "../../../src/model/states.js";
import type { DesignFile, Node, Screen } from "../../../src/model/types.js";
import { insertOps, type LayerKind, newLayer, unwrapOps, wrapOps } from "../layer-acts.js";
import {
  copyLayers,
  copyStyle,
  pasteOps,
  pastePlace,
  pasteStyleOps,
  textPasteOps,
} from "./clip.js";
import { clipboard, clipType, useClipboardHeld } from "./store.js";

type Inputs = {
  readonly doc: DesignFile | undefined;
  readonly file: string | undefined;
  readonly screen: Screen | undefined;
  readonly state: string | undefined;
  /** The chosen screen's tree as its state draws it. */
  readonly tree: Node | undefined;
  readonly layers: ReadonlySet<string>;
  readonly apply: (ops: readonly Op[], label: string) => string | undefined;
  /** Picks layers on a screen after an act. */
  readonly pick: (screen: string, layers: ReadonlySet<string>) => void;
  /** The screen to add to when none is chosen: the one in view, or the only one. */
  readonly fallback: () => Screen | undefined;
  readonly say: (words: string) => void;
};

export type LayerActs = {
  readonly copy: () => void;
  readonly cut: () => void;
  readonly paste: () => void;
  readonly duplicate: () => void;
  readonly remove: () => void;
  readonly wrap: () => void;
  readonly unwrap: () => void;
  readonly copyStyle: () => void;
  readonly pasteStyle: () => void;
  readonly insert: (kind: LayerKind) => void;
  readonly canPaste: boolean;
  readonly canPasteStyle: boolean;
  /** Keys the acts own; true when the key was taken. */
  readonly onKey: (event: KeyboardEvent) => boolean;
};

export const LayerActsContext = createContext<LayerActs | undefined>(undefined);
export const useLayerActsHere = (): LayerActs | undefined => useContext(LayerActsContext);

type Pending = { readonly kind: "copy" | "cut" | "paste"; readonly timer: number };

export function useLayerActs(inputs: Inputs): LayerActs {
  const held = useClipboardHeld();
  const live = useRef(inputs);
  live.current = inputs;
  // Copies pasted from the latest clip: the next paste goes beside them, as beside the original.
  const besides = useRef<{ stamp: string; screen: string; ids: Set<string> }>({
    stamp: "",
    screen: "",
    ids: new Set(),
  });
  const pending = useRef<Pending | undefined>(undefined);

  const scope = () => {
    const { screen, state } = live.current;
    return screen ? { screen: screen.id, ...(state && { state }) } : undefined;
  };
  const picked = () => {
    const { tree, layers } = live.current;
    return tree
      ? outermost(
          tree,
          [...layers].filter((id) => id !== tree.id),
        )
      : [];
  };
  const run = (ops: readonly Op[], label: string, then?: ReadonlySet<string>, on?: string) => {
    const { apply, pick, screen } = live.current;
    const problem = apply(ops, label);
    const at = on ?? screen?.id;
    if (!problem && then && at) pick(at, then);
    return !problem;
  };

  const copy = (stamp = clipboard.stamp()) => {
    const { doc, file, screen, tree, layers } = live.current;
    if (!doc || !file || !screen || !tree) return undefined;
    const clip = copyLayers(doc, file, screen.id, tree, [...layers], stamp);
    if (!clip) return undefined;
    clipboard.keepLayers(clip);
    besides.current = { stamp, screen: screen.id, ids: new Set(clip.nodes.map((n) => n.id)) };
    return clip;
  };
  const remove = () => {
    const where = scope();
    const ids = picked();
    if (!where || !ids.length) return false;
    return run([{ op: "remove", ...where, layers: [...ids] }], "Delete", new Set());
  };
  const paste = () => {
    const clip = clipboard.layers();
    const { doc, file, screen, tree, layers } = live.current;
    const where = scope();
    if (!clip || !doc || !screen || !tree || !where) return;
    const seen = besides.current;
    const near =
      seen.stamp === clip.stamp && seen.screen === screen.id && clip.file === file
        ? seen.ids
        : new Set<string>();
    const place = pastePlace(tree, [...layers], near);
    const made = pasteOps(clip, doc, screen, where, place);
    if (run(made.ops, "Paste", new Set(made.ids)))
      besides.current = {
        stamp: clip.stamp,
        screen: screen.id,
        ids: new Set([...near, ...made.ids]),
      };
  };
  const pasteWords = (text: string) => {
    const { screen, tree, layers } = live.current;
    const where = scope();
    if (!screen || !tree || !where) return;
    const made = textPasteOps(text, tree, screen, where, [...layers]);
    if (made) run(made.ops, "Paste words", new Set(made.ids));
  };

  // The system clipboard's events follow the keys that asked for them, in the same task.
  const acts = useRef({ copy, remove, paste, pasteWords });
  acts.current = { copy, remove, paste, pasteWords };
  useEffect(() => {
    const take = (kind: Pending["kind"]) => {
      const waiting = pending.current;
      if (waiting?.kind !== kind) return false;
      window.clearTimeout(waiting.timer);
      pending.current = undefined;
      return true;
    };
    const onCopy = (event: ClipboardEvent) => {
      const kind = event.type === "cut" ? "cut" : "copy";
      if (!take(kind)) return;
      const clip = acts.current.copy();
      if (!clip) return;
      event.preventDefault();
      event.clipboardData?.setData("text/plain", clip.words);
      event.clipboardData?.setData(clipType, clip.stamp);
      if (kind === "cut") acts.current.remove();
    };
    const onPaste = (event: ClipboardEvent) => {
      if (!take("paste")) return;
      event.preventDefault();
      const data = event.clipboardData;
      const stamp = data?.getData(clipType);
      const text = data?.getData("text/plain") ?? "";
      const ours = clipboard.layers();
      if (ours && (stamp === ours.stamp || (!stamp && text === ours.words) || !text))
        acts.current.paste();
      else if (text) acts.current.pasteWords(text);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  const duplicate = () => {
    const { screen } = live.current;
    const where = scope();
    const ids = picked();
    if (!screen || !where || !ids.length) return;
    const op = { op: "duplicate" as const, ...where, layers: [...ids] };
    try {
      const steps = duplicateSteps(screen, op, (_at, message) => {
        throw new Error(message);
      });
      run([op], "Duplicate", new Set(steps.pairs.map(([, to]) => to)));
    } catch (error) {
      live.current.say(error instanceof Error ? error.message : "Couldn't duplicate that.");
    }
  };
  const wrap = () => {
    const { screen, tree, layers } = live.current;
    const where = scope();
    if (!screen || !tree || !where) return;
    const made = wrapOps(screen, tree, where, [...layers]);
    if (made) run(made.ops, "Wrap in frame", new Set([made.id]));
  };
  const unwrap = () => {
    const { tree } = live.current;
    const where = scope();
    const [only] = picked();
    if (!tree || !where || !only) return;
    const made = unwrapOps(tree, where, only);
    if (made) run(made.ops, "Remove wrapper", new Set(made.ids));
  };
  const copyLook = () => {
    const { doc, tree } = live.current;
    const [only] = picked();
    const node = tree && only ? findNode(tree, only) : undefined;
    if (doc && node) clipboard.keepStyle(copyStyle(doc, node));
  };
  const pasteLook = () => {
    const clip = clipboard.style();
    const { doc, tree } = live.current;
    const where = scope();
    if (!clip || !doc || !tree || !where) return;
    const nodes = picked().flatMap((id) => findNode(tree, id) ?? []);
    const ops = pasteStyleOps(clip, doc, where, nodes);
    if (ops.length) run(ops, "Paste properties");
  };
  const insert = (kind: LayerKind) => {
    const { doc, screen: chosen, tree: shown, state, layers, fallback, say } = live.current;
    const screen = chosen ?? fallback();
    if (!doc || !screen) return say("Add a screen first.");
    const tree = chosen && shown ? shown : screen.root;
    const where = { screen: screen.id, ...(chosen && state && { state }) };
    const node = newLayer(kind, screen, tree, effectiveTokens(doc));
    const first = chosen ? [...layers][0] : undefined;
    const label = {
      frame: "Add frame",
      text: "Add text",
      icon: "Add icon",
      image: "Add picture",
      field: "Add field",
      card: "Add card",
      pill: "Add pill",
      divider: "Add divider",
      circle: "Add circle",
      progress: "Add progress",
      switch: "Add switch",
      slider: "Add slider",
      segmented: "Add segmented tabs",
      chart: "Add chart",
    }[kind];
    run(insertOps(tree, where, first, node), label, new Set([node.id]), screen.id);
  };

  const onKey = (event: KeyboardEvent): boolean => {
    if (!(event.metaKey || event.ctrlKey)) return false;
    // The letter as the layout types it; Alt chords by the key's place (Alt changes the letter).
    const letter = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code;
    const key = event.altKey ? event.code : letter;
    const plain = !event.altKey && !event.shiftKey;
    const ask = (kind: Pending["kind"], fallback: () => void) => {
      if (pending.current) window.clearTimeout(pending.current.timer);
      // No clipboard event came (none is sent here): act on the quark's own copy.
      const timer = window.setTimeout(() => {
        if (pending.current?.timer !== timer) return;
        pending.current = undefined;
        fallback();
      }, 0);
      pending.current = { kind, timer };
    };
    if (plain && (key === "KeyC" || key === "KeyX")) {
      // Words chosen on the page copy as words.
      if (!picked().length || !(window.getSelection()?.isCollapsed ?? true)) return false;
      ask(key === "KeyC" ? "copy" : "cut", () => {
        if (copy() && key === "KeyX") remove();
      });
      return true;
    }
    if (plain && key === "KeyV") {
      ask("paste", paste);
      return true;
    }
    const acts: Record<string, () => void> = plain
      ? { KeyD: duplicate }
      : event.altKey && !event.shiftKey
        ? { KeyC: copyLook, KeyV: pasteLook, KeyG: wrap }
        : event.shiftKey && !event.altKey
          ? { KeyG: unwrap }
          : {};
    const act = acts[key];
    if (!act) return false;
    event.preventDefault();
    act();
    return true;
  };

  return {
    copy: () => void copy(),
    cut: () => void (copy() && remove()),
    paste,
    duplicate,
    remove: () => void remove(),
    wrap,
    unwrap,
    copyStyle: copyLook,
    pasteStyle: pasteLook,
    insert,
    canPaste: held.layers,
    canPasteStyle: held.style,
    onKey,
  };
}
