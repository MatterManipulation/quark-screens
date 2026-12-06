// @vitest-environment jsdom
// The second by-hand run in the window: words kept while typing (not only on a blur), keys
// in a field that stay the text's, and Escape that closes the open popover first.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Tokens, TokenValue } from "../src/model/types.js";
import { useDraft } from "../ui/editor/inspector/useDraft.js";
import { keyIsTheTarget } from "../ui/editor/layer-steps.js";
import { TypeCell } from "../ui/editor/tokens/TypeCell.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;
function mount(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.useRealTimers();
});

type Kept = { text: string; session: string };
function Words({ shown, kept, pause }: { shown: string; kept: Kept[]; pause?: number }) {
  const draft = useDraft(shown, "t", (text, session) => kept.push({ text, session }), {
    ...(pause !== undefined && { pause }),
  });
  return (
    <textarea
      aria-label="Text"
      value={draft.text}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onChange={(event) => draft.setText(event.target.value)}
    />
  );
}
let drafts: { setText?: (text: string) => void; revert?: () => void } = {};
function Probe({ kept }: { kept: Kept[] }) {
  const [shown] = useState("Studio");
  const draft = useDraft(shown, "t", (text, session) => kept.push({ text, session }), {
    pause: 400,
  });
  drafts = { setText: draft.setText, revert: draft.revert };
  return <input aria-label="Text" value={draft.text} onFocus={draft.onFocus} readOnly />;
}

describe("words kept while typing", () => {
  beforeEach(() => vi.useFakeTimers());

  test("a pause keeps what was typed, without leaving the field", () => {
    const kept: Kept[] = [];
    const box = mount(<Probe kept={kept} />);
    act(() => box.querySelector("input")?.focus());
    act(() => drafts.setText?.("Mira"));
    expect(kept).toEqual([]);
    act(() => vi.advanceTimersByTime(399));
    expect(kept).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(kept.map((k) => k.text)).toEqual(["Mira"]);
    act(() => drafts.setText?.("Mira's desk"));
    act(() => vi.advanceTimersByTime(400));
    expect(kept.map((k) => k.text)).toEqual(["Mira", "Mira's desk"]);
    // One focus, one run of typing: the steps share a session, so Undo takes them as one.
    expect(new Set(kept.map((k) => k.session)).size).toBe(1);
  });

  test("a field that goes away (the pick moved) keeps what waited", () => {
    const kept: Kept[] = [];
    const box = mount(<Probe kept={kept} />);
    act(() => box.querySelector("input")?.focus());
    act(() => drafts.setText?.("Tomas"));
    act(() => root?.render(<span />));
    expect(kept.map((k) => k.text)).toEqual(["Tomas"]);
  });

  test("Escape puts back what the field opened with, even after a pause kept some", () => {
    const kept: Kept[] = [];
    const box = mount(<Probe kept={kept} />);
    act(() => box.querySelector("input")?.focus());
    act(() => drafts.setText?.("Mira"));
    act(() => vi.advanceTimersByTime(400));
    act(() => drafts.revert?.());
    expect(kept.map((k) => k.text)).toEqual(["Mira", "Studio"]);
    expect(box.querySelector("input")?.value).toBe("Studio");
  });

  test("a field without a pause still waits for Enter or leaving", () => {
    const kept: Kept[] = [];
    const box = mount(<Words shown="Studio" kept={kept} />);
    const area = box.querySelector("textarea") as HTMLTextAreaElement;
    act(() => area.focus());
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      set?.call(area, "Mira");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => vi.advanceTimersByTime(2000));
    expect(kept).toEqual([]);
    act(() => area.blur());
    expect(kept.map((k) => k.text)).toEqual(["Mira"]);
  });
});

describe("keys typed in a field", () => {
  test("every key and chord in a field is the text's, never the layers'", () => {
    const area = document.createElement("textarea");
    const input = document.createElement("input");
    const words = document.createElement("div");
    words.setAttribute("contenteditable", "");
    for (const field of [area, input, words]) {
      expect(keyIsTheTarget(field, "d")).toBe(true);
      expect(keyIsTheTarget(field, "Enter")).toBe(true);
    }
  });

  test("a focused control keeps its own Enter; elsewhere keys reach the board", () => {
    const button = document.createElement("button");
    const board = document.createElement("div");
    expect(keyIsTheTarget(button, "Enter")).toBe(true);
    expect(keyIsTheTarget(button, "d")).toBe(false);
    expect(keyIsTheTarget(board, "Enter")).toBe(false);
    expect(keyIsTheTarget(null, "Enter")).toBe(false);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inside = document.createElement("p");
    dialog.append(inside);
    expect(keyIsTheTarget(inside, "Enter")).toBe(true);
    // A layers list row is the layers: Enter steps from it.
    const row = document.createElement("button");
    row.setAttribute("data-layer-pick", "");
    expect(keyIsTheTarget(row, "Enter")).toBe(false);
  });
});

describe("Escape and the type style popover", () => {
  const tokens: Tokens = {
    modes: ["light"],
    set: {
      "font.sans": { type: "fontFamily", value: "Inter" },
      "type.heading": {
        type: "typography",
        value: { family: "{font.sans}", size: 18, weight: 600, leading: 1.3 },
      },
    },
  };
  const heading = tokens.set["type.heading"]?.value as TokenValue;

  function open(commits: TokenValue[]) {
    const box = mount(
      <div>
        <TypeCell
          name="type.heading"
          mode={undefined}
          own={heading}
          tokens={tokens}
          onCommit={(value) => commits.push(value)}
        />
        <button type="button" className="row-below">
          title
        </button>
      </div>,
    );
    const trigger = box.querySelector<HTMLButtonElement>(".screens-tok-value");
    act(() => trigger?.click());
    expect(box.querySelector("[role=dialog]")).not.toBeNull();
    return { box, trigger };
  }

  test("Escape in a field inside it puts the field back and closes it, focus on its button", () => {
    const commits: TokenValue[] = [];
    const { box, trigger } = open(commits);
    const spacing = box.querySelector<HTMLInputElement>('input[aria-label="Letter spacing"]');
    if (!spacing) throw new Error("no letter spacing field");
    act(() => spacing.focus());
    act(() => {
      spacing.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(box.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(commits).toEqual([]);
  });

  test("a press outside closes it and still acts", () => {
    const { box } = open([]);
    const below = box.querySelector<HTMLButtonElement>(".row-below");
    let pressed = 0;
    below?.addEventListener("click", () => {
      pressed += 1;
    });
    act(() => {
      below?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      below?.click();
    });
    expect(box.querySelector("[role=dialog]")).toBeNull();
    expect(pressed).toBe(1);
  });
});
