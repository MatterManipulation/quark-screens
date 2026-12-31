// @vitest-environment jsdom
// The library's Deleted: a deleted file is listed apart, Restore brings it back and opens it,
// Delete for good asks first; Restore from a safety copy brings a file back as a new one.
import { testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Library } from "../src/service.js";
import { LibraryDeleted } from "../ui/editor/LibraryDeleted.js";
import { LibrarySafety } from "../ui/editor/LibrarySafety.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function draw(element: React.ReactElement, run: ReturnType<typeof testWindowPort>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(<Suspense>{element}</Suspense>);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return container;
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find(
    (item) => item.textContent?.trim() === name || item.getAttribute("aria-label") === name,
  );
const press = async (name: string) => {
  const found = button(name);
  if (!found) throw new Error(`No ${name}`);
  await act(async () => found.click());
  await settle();
};

test("Deleted lists a file apart; Restore brings it back and opens it", async () => {
  const run = testWindowPort();
  run.on(Library.restoreFile, () => undefined);
  run.on(Library.purge, () => undefined);
  const restored: string[] = [];
  const container = await draw(
    <LibraryDeleted
      trash={[{ id: "f2", title: "Mira's app", deleted: Date.now(), screens: 3 }]}
      onRestored={(id) => restored.push(id)}
    />,
    run,
  );
  expect(container.textContent).toBe("Deleted");
  await press("Deleted");
  expect(container.textContent).toContain("Mira's app");
  expect(container.textContent).toContain("Deleted today");

  await press("Actions for Mira's app");
  await press("Restore");
  expect(run.callsOf(Library.restoreFile)).toEqual([{ file: "f2" }]);
  expect(restored).toEqual(["f2"]);

  await press("Actions for Mira's app");
  await press("Delete for good…");
  expect(document.body.textContent).toContain("Delete Mira's app for good?");
  expect(document.body.textContent).toContain("A safety copy keeps it for 14 days.");
  expect(run.callsOf(Library.purge)).toEqual([]);
  await press("Delete for good");
  expect(run.callsOf(Library.purge)).toEqual([{ file: "f2" }]);
});

test("nothing is drawn while Deleted is empty", async () => {
  const run = testWindowPort();
  const container = await draw(<LibraryDeleted trash={[]} onRestored={() => undefined} />, run);
  expect(container.textContent).toBe("");
});

test("a safety copy opens to its files, and Bring back makes a new file", async () => {
  const run = testWindowPort();
  run.on(Library.safetyCopies, () => ({
    copies: [
      {
        name: "2026-12-06T09-20-22Z-delete",
        at: Date.now(),
        reason: "delete" as const,
        about: "Mira's app",
        files: [
          { id: "f1", title: "Studio desk" },
          { id: "f2", title: "Mira's app", deleted: Date.now() },
        ],
      },
    ],
  }));
  run.on(Library.restoreCopy, () => ({ id: "n1", title: "Mira's app" }));
  const back: string[] = [];
  await draw(<LibrarySafety onClose={() => undefined} onBack={(id) => back.push(id)} />, run);
  await settle();
  expect(document.body.textContent).toContain("Before deleting Mira's app for good");
  const pick = document.querySelector<HTMLButtonElement>(".screens-safety-pick");
  await act(async () => pick?.click());
  expect(document.body.textContent).toContain("Studio desk");
  const bring = [...document.querySelectorAll<HTMLButtonElement>(".screens-safety-file")].find(
    (row) => row.textContent?.includes("Mira's app"),
  );
  await act(async () => bring?.querySelector("button")?.click());
  await settle();
  expect(run.callsOf(Library.restoreCopy)).toEqual([
    { copy: "2026-12-06T09-20-22Z-delete", file: "f2" },
  ]);
  expect(back).toEqual(["n1"]);
});

test("while a file is brought back, no other copy can be opened in its place", async () => {
  const run = testWindowPort();
  const copy = (name: string, at: number) => ({
    name,
    at,
    reason: "timer" as const,
    files: [{ id: "f1", title: "Studio desk" }],
  });
  run.on(Library.safetyCopies, () => ({ copies: [copy("b", 2000), copy("a", 1000)] }));
  run.on(Library.restoreCopy, () => new Promise<never>(() => undefined));
  await draw(<LibrarySafety onClose={() => undefined} onBack={() => undefined} />, run);
  await settle();
  const picks = () => [...document.querySelectorAll<HTMLButtonElement>(".screens-safety-pick")];
  await act(async () => picks()[0]?.click());
  await press("Bring back");
  await act(async () => picks()[1]?.click());
  expect(picks().map((pick) => pick.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
  expect(document.body.textContent).toContain("Closing this stops it.");
});
