// @vitest-environment jsdom
// MATCH-B in the window: a frame shown scrolled is scrolled once drawn (and back when a state
// stops asking), the inspector's Scroll field, and an instance's own layout.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import type { Op } from "../src/model/edit.js";
import { stateTree } from "../src/model/states.js";
import type { DesignFile, Node, Screen } from "../src/model/types.js";
import { Art } from "../ui/art/Art.js";
import { applyScrolls } from "../ui/art/scroll.js";
import { overridesReset } from "../ui/editor/inspector/LayerActions.js";
import { LayoutSection } from "../ui/editor/inspector/LayoutSection.js";
import { makeTarget } from "../ui/editor/inspector/target.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const root: Node = {
  id: "root",
  type: "frame",
  children: [
    {
      id: "list",
      type: "frame",
      clip: true,
      h: 200,
      children: [{ id: "title", type: "text", text: "Studio desk" }],
    },
    { id: "row", type: "instance", of: "row" },
  ],
};
const screen: Screen = {
  id: "about",
  name: "About",
  w: 390,
  h: 844,
  x: 0,
  y: 0,
  root,
  states: [
    { id: "bottom", name: "Bottom", delta: { set: { scroll: "end" } } },
    {
      id: "lower",
      name: "Lower",
      delta: { edit: [{ id: "list", delta: { set: { scroll: 40 } } }] },
    },
  ],
};
const file: DesignFile = {
  format: 2,
  tokens: { modes: ["light", "dark"], set: {} },
  components: {
    row: {
      name: "Settings row",
      root: {
        id: "root",
        type: "frame",
        dir: "row",
        gap: 8,
        children: [{ id: "label", type: "text", text: "Mira" }],
      },
    },
  },
  pages: [{ id: "p", name: "Main", screens: [screen] }],
};

let host: HTMLDivElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  const reactRoot = createRoot(target);
  act(() => reactRoot.render(node));
  return { target, render: (next: React.ReactNode) => act(() => reactRoot.render(next)) };
}

/** jsdom lays nothing out: give an element the room it would scroll through. */
function room(element: HTMLElement, height: number, client: number) {
  Object.defineProperty(element, "scrollHeight", { configurable: true, value: height });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: client });
}

const art = (state?: string) => (
  <Art file={file} screen={screen} state={state} mode="light" assetUrl={() => undefined} still />
);
const layer = (el: HTMLElement, id: string) =>
  el.querySelector<HTMLElement>(`[data-layer="${id}"]`) as HTMLElement;

describe("a frame shown scrolled, drawn", () => {
  test("the state marks the root and the frame it scrolls", () => {
    const { target, render } = mount(art("bottom"));
    expect(layer(target, "root").dataset.scroll).toBe("end");
    expect(layer(target, "list").dataset.scroll).toBeUndefined();
    render(art("lower"));
    expect(layer(target, "list").dataset.scroll).toBe("40");
    expect(layer(target, "root").dataset.scroll).toBeUndefined();
  });

  test("scrolls to the end, follows growth while left there, and goes back when not asked", () => {
    const frame = document.createElement("div");
    frame.setAttribute("data-scroll", "end");
    const holder = document.createElement("div");
    holder.append(frame);
    document.body.append(holder);
    room(frame, 1227, 844);
    const owned = new Set<HTMLElement>();
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(383);
    // The page above grew (fonts came in): the end moves with it.
    room(frame, 1300, 844);
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(456);
    // A person scrolls up in Try it: neither the same ask nor new room pulls them back.
    frame.scrollTop = 100;
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(100);
    room(frame, 1400, 844);
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(100);
    // Another ask scrolls again.
    frame.setAttribute("data-scroll", "40");
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(40);
    // A state that doesn't ask: back at the start.
    frame.removeAttribute("data-scroll");
    applyScrolls(holder, owned);
    expect(frame.scrollTop).toBe(0);
    holder.remove();
  });

  test("an offset past the end stops at the end; across a row it scrolls left", () => {
    const frame = document.createElement("div");
    frame.setAttribute("data-scroll", "500");
    frame.setAttribute("data-scroll-axis", "x");
    Object.defineProperty(frame, "scrollWidth", { configurable: true, value: 700 });
    Object.defineProperty(frame, "clientWidth", { configurable: true, value: 390 });
    applyScrolls(frame);
    expect(frame.scrollLeft).toBe(310);
    expect(frame.scrollTop).toBe(0);
  });
});

function inspect(ids: string[], state?: string) {
  const ops: { ops: readonly Op[]; label: string }[] = [];
  const t = makeTarget({
    doc: file,
    mode: "light",
    screen,
    state,
    tree: stateTree(screen, state),
    ids,
    apply: (next, label) => {
      ops.push({ ops: next, label });
      return undefined;
    },
  });
  if (!t) throw new Error("no target");
  return { t, ops };
}

const field = (el: HTMLElement, name: string) =>
  el.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);

function type(input: HTMLInputElement, text: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

describe("the inspector", () => {
  test("a frame that clips has a Scroll field: px, or end with its button", () => {
    const { t, ops } = inspect(["list"]);
    const { target } = mount(<LayoutSection t={t} />);
    const scroll = field(target, "Scrolled down");
    expect(scroll).not.toBeNull();
    type(scroll as HTMLInputElement, "120");
    expect(ops.at(-1)?.ops).toEqual([
      { op: "set", screen: "about", layers: ["list"], fields: { scroll: 120 } },
    ]);
    act(() =>
      target.querySelector<HTMLButtonElement>('button[aria-label="Show at the end"]')?.click(),
    );
    expect(ops.at(-1)?.ops).toEqual([
      { op: "set", screen: "about", layers: ["list"], fields: { scroll: "end" } },
    ]);
  });

  test("a state's end shows as End, and the button takes it back to the start", () => {
    const { t, ops } = inspect(["root"], "bottom");
    const { target } = mount(<LayoutSection t={t} />);
    expect(field(target, "Scrolled down")?.value).toBe("End");
    act(() =>
      target.querySelector<HTMLButtonElement>('button[aria-label="Show from the start"]')?.click(),
    );
    expect(ops.at(-1)?.ops).toEqual([
      { op: "set", screen: "about", state: "bottom", layers: ["root"], fields: { scroll: null } },
    ]);
  });

  test("a root set not to scroll has no Scroll field until Scrolls is on", () => {
    const still = { ...screen, root: { ...root, scroll: false }, states: [] };
    const t = makeTarget({
      doc: file,
      mode: "light",
      screen: still,
      state: undefined,
      tree: still.root,
      ids: ["root"],
      apply: () => undefined,
    });
    if (!t) throw new Error("no target");
    const { target } = mount(<LayoutSection t={t} />);
    expect(field(target, "Scrolled down")).toBeNull();
  });

  test("a frame that neither clips nor scrolls has no Scroll field", () => {
    const { t } = inspect(["title"]);
    expect(t.has("scroll")).toBe(false);
    const plain = makeTarget({
      doc: file,
      mode: "light",
      screen: { ...screen, root: { ...root, children: [{ id: "box", type: "frame" }] } },
      state: undefined,
      tree: { ...root, children: [{ id: "box", type: "frame" }] },
      ids: ["box"],
      apply: () => undefined,
    });
    if (!plain) throw new Error("no target");
    const { target } = mount(<LayoutSection t={plain} />);
    expect(field(target, "Scrolled down")).toBeNull();
  });

  test("an instance shows its component's layout and sets its own gap", () => {
    const { t, ops } = inspect(["row"]);
    const { target } = mount(<LayoutSection t={t} />);
    const gap = field(target, "Gap") as HTMLInputElement;
    expect(gap.value).toBe("8");
    // Clipping, scrolling and overlay stay the component's.
    expect(target.textContent).not.toContain("Clip content");
    expect(target.textContent).not.toContain("Scrolls");
    type(gap, "5");
    expect(ops.at(-1)?.ops).toEqual([
      { op: "set", screen: "about", layers: ["row"], fields: { gap: 5 } },
    ]);
  });

  test("Reset overrides takes an instance's own layout away too", () => {
    expect(overridesReset({ id: "row", type: "instance", of: "row" })).toBeUndefined();
    expect(
      overridesReset({
        id: "row",
        type: "instance",
        of: "row",
        gap: 5,
        dir: "column",
        props: { title: "Mira" },
        w: "fill",
      }),
    ).toEqual({ props: null, dir: null, gap: null });
  });
});
