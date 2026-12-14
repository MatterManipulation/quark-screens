// @vitest-environment jsdom
// After Undo or Redo the window says what was undone, in a polite live region, then
// lets it go after a few seconds.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ActNote, actWords, noteMs, tookBackWords, useActNote } from "../ui/editor/ActNote.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  host?.remove();
  host = undefined;
  vi.useRealTimers();
});

function mount() {
  host = document.createElement("div");
  document.body.append(host);
  const target = host;
  let say: (words: string) => void = () => {};
  function Probe() {
    const note = useActNote();
    say = note.say;
    return <ActNote note={note.note} />;
  }
  act(() => createRoot(target).render(<Probe />));
  return { target, say: (words: string) => act(() => say(words)) };
}

test("words for an undo and a redo name the act as its tooltip does", () => {
  expect(actWords("undo", "Rename screen")).toBe("Undid rename screen");
  expect(actWords("redo", "Change device")).toBe("Redid change device");
  expect(actWords("undo", undefined)).toBeUndefined();
});

test("an agent's take-back is said by its name, and the option's when it took back one", () => {
  expect(tookBackWords({ by: "Sol" })).toBe("Sol took back its change.");
  expect(tookBackWords({ by: "Sol", option: "B · Bold" })).toBe("Sol took back option B · Bold.");
});

test("the note is said in a live region and gone after a few seconds", () => {
  const { target, say } = mount();
  const region = target.querySelector('[role="status"]');
  // The region is there before anything is said, so a reader hears the first note.
  expect(region).not.toBeNull();
  expect(region?.textContent).toBe("");
  say("Undid rename screen");
  expect(region?.textContent).toBe("Undid rename screen");
  act(() => vi.advanceTimersByTime(noteMs - 1));
  expect(region?.textContent).toBe("Undid rename screen");
  act(() => vi.advanceTimersByTime(1));
  expect(region?.textContent).toBe("");
});

test("a second act replaces the first and starts its own time", () => {
  const { target, say } = mount();
  const region = target.querySelector('[role="status"]');
  say("Undid rename screen");
  act(() => vi.advanceTimersByTime(noteMs - 500));
  say("Redid rename screen");
  act(() => vi.advanceTimersByTime(600));
  expect(region?.textContent).toBe("Redid rename screen");
});
