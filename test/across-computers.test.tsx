// @vitest-environment jsdom
// Across-computers library and switching: each connected computer lists its own files
// under OnEach, clicks and acts route to that computer, away computers draw quiet with
// no mutation acts, and switching computers with the same file ID ("sample") never leaks
// the previous computer's open design.
import { useComputer, useEverywhere } from "@matter/sdk/window";
import { testClient, testFrame, testPeers, testWindowPort } from "@matter/testing";
import { SidebarLayout } from "@matter/ui";
import { act, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { partsOf } from "../src/model/parts.js";
import { stillOf } from "../src/model/still.js";
import type { DesignFile } from "../src/model/types.js";
import {
  type DeletedSummary,
  Design,
  FileChanged,
  type FileSummary,
  Library as LibraryService,
  Notes,
  type OpenFile,
} from "../src/service.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { Library } from "../ui/editor/Library.js";
import { type Design as DesignHandle, useDesign } from "../ui/editor/useDesign.js";
import { views } from "../ui/views.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const summary = (id: string, title: string, updated = 1000): FileSummary => ({
  id,
  title,
  rev: 1,
  pages: 1,
  screens: 3,
  components: 0,
  tokens: 0,
  updated,
});

const deleted = (id: string, title: string): DeletedSummary => ({
  id,
  title,
  screens: 2,
  deleted: Date.now() - 60_000,
});

const design = (heading: string): DesignFile => ({
  format: 2,
  pages: [
    {
      id: "p1",
      name: "Flows",
      screens: [
        {
          id: "home",
          name: "Home",
          w: 390,
          h: 844,
          x: 0,
          y: 0,
          root: {
            id: "root",
            type: "frame",
            children: [{ id: "h", type: "text", text: heading }],
          },
        },
      ],
    },
  ],
  tokens: { modes: ["light"], set: {} },
});

const fileAt = (id: string, title: string, rev: number, doc: DesignFile): OpenFile => ({
  id,
  title,
  rev,
  doc: partsOf(doc),
  touched: true,
  proposals: [],
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

function LibraryHarness({
  current,
  onFile,
  client = testClient(),
}: {
  current?: string;
  onFile: (id: string, screen?: string) => void;
  client?: ReturnType<typeof testClient>;
}) {
  const everywhere = useEverywhere(LibraryService.files);
  return (
    <SidebarLayout
      sidebar={
        <Library
          everywhere={everywhere}
          current={current}
          doc={undefined}
          save={{ kind: "saved" }}
          screen={undefined}
          tree={undefined}
          selected={new Set()}
          state={undefined}
          onFile={onFile}
          onDeletedCurrent={() => {}}
          onVersions={() => {}}
          onSay={() => {}}
          onScreen={() => {}}
          onLayer={() => {}}
          onAddScreen={() => {}}
          onApply={() => undefined}
          onGoTo={() => {}}
          client={client}
        />
      }
    >
      <div />
    </SidebarLayout>
  );
}

async function mountTwoComputers({
  hand = false,
  own = [summary("sample", "Sprout", 100)],
  ownTrash = [],
  theirs = [
    summary("desktop", "Matter for Desktop", 300),
    summary("planto", "Planto", 200),
    summary("sample", "Sprout", 100),
  ],
  client,
}: {
  readonly hand?: boolean;
  readonly own?: readonly FileSummary[];
  readonly ownTrash?: readonly DeletedSummary[];
  readonly theirs?: readonly FileSummary[];
  readonly client?: ReturnType<typeof testClient>;
} = {}) {
  const mac = testWindowPort();
  const spark = testWindowPort();
  mac.set(LibraryService.files, {
    files: own,
    assets: "/mac/assets",
    trash: ownTrash,
  });
  spark.set(LibraryService.files, {
    files: theirs,
    assets: "/spark/assets",
    trash: theirs.length > 0 ? [deleted("old-1", "Old Draft")] : [],
  });
  const peers = testPeers(
    [
      { name: "MacBook Pro", port: mac, icon: "laptop", here: true },
      { name: "Spark", port: spark, icon: "server", here: false },
    ],
    { views },
  );
  const pickedOwn: Array<{ id: string; screen?: string }> = [];
  const library = (
    <Suspense>
      <LibraryHarness
        current="sample"
        client={client}
        onFile={(id, screen) => pickedOwn.push({ id, ...(screen && { screen }) })}
      />
    </Suspense>
  );
  const win = peers.window(hand ? testFrame({ hand }).wrap(library) : library, {
    at: { view: "main", params: {} },
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { container, mac, spark, peers, win, pickedOwn };
}

test("two computers show both libraries with no active-row collision on shared file IDs", async () => {
  const { container } = await mountTwoComputers();
  const headings = [...container.querySelectorAll("h2")].map((h) => h.textContent?.trim());
  expect(headings).toEqual(["MacBook Pro", "Spark"]);

  const titles = [...container.querySelectorAll(".screens-file-row .screens-row-title")].map((el) =>
    el.textContent?.trim(),
  );
  expect(titles).toEqual(["Sprout", "Matter for Desktop", "Planto", "Sprout"]);

  // Only Mac's Sprout (own) is current — Spark's Sprout with the same ID ("sample") is not.
  const current = [...container.querySelectorAll('.screens-file-row[aria-current="true"]')];
  expect(current).toHaveLength(1);
  expect(current[0]?.textContent).toContain("Sprout");

  // Per-computer + buttons sit in each heading line; no ambiguous top-bar New file button.
  expect(container.querySelector('button[aria-label="New file"]')).toBeNull();
  expect(container.querySelector('button[aria-label="New file on MacBook Pro"]')).not.toBeNull();
  expect(container.querySelector('button[aria-label="New file on Spark"]')).not.toBeNull();
});

test("clicking a file on another computer navigates that computer's window to that file", async () => {
  const { container, win, pickedOwn } = await mountTwoComputers();
  const buttons = [...container.querySelectorAll<HTMLButtonElement>(".screens-row-pick")];
  const sparkDesktop = buttons.find((b) => b.textContent?.includes("Matter for Desktop"));
  expect(sparkDesktop).toBeDefined();
  await act(async () => sparkDesktop?.click());
  expect(pickedOwn).toEqual([]);
  expect(win.navigationRequests.at(-1)).toEqual({
    view: "main",
    params: { at: "desktop" },
    on: "Spark",
    how: "navigate",
  });
});

test("creating a file via another computer's + calls Design.create on that computer and opens it there", async () => {
  const { container, mac, spark, win } = await mountTwoComputers();
  spark.on(Design.create, () => ({ file: "new-spark", screen: "screen-1" }));
  const addSpark = container.querySelector<HTMLButtonElement>(
    'button[aria-label="New file on Spark"]',
  );
  expect(addSpark).not.toBeNull();
  await act(async () => addSpark?.click());
  expect(document.body.textContent).toContain("New file on Spark");

  const form = document.querySelector<HTMLFormElement>("form");
  expect(form).not.toBeNull();
  await act(async () => {
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(mac.callsOf(Design.create)).toEqual([]);
  expect(spark.callsOf(Design.create)).toHaveLength(1);
  expect(win.navigationRequests.at(-1)).toEqual({
    view: "main",
    params: { at: "new-spark/screen-1" },
    on: "Spark",
    how: "navigate",
  });
});

test("in the hand New file opens its dialog though this computer, empty, isn't listed", async () => {
  const { container, mac, pickedOwn } = await mountTwoComputers({ hand: true, own: [] });
  mac.on(Design.create, () => ({ file: "new-mac", screen: "screen-1" }));
  expect(container.textContent).not.toContain("MacBook Pro");
  const add = [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === "New file",
  );
  await act(async () => add?.click());
  const form = document.querySelector<HTMLFormElement>("form");
  expect(form).not.toBeNull();
  await act(async () => {
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(mac.callsOf(Design.create)).toHaveLength(1);
  expect(pickedOwn).toEqual([{ id: "new-mac", screen: "screen-1" }]);
  expect(document.querySelector("form")).toBeNull();
});

test("in the hand a computer whose last file was deleted keeps its Deleted list and New file", async () => {
  const { container } = await mountTwoComputers({
    hand: true,
    own: [],
    ownTrash: [deleted("sample", "Sprout")],
  });
  expect(container.textContent).toContain("MacBook Pro");
  const named = [...container.querySelectorAll("button")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent?.trim(),
  );
  expect(named.filter((each) => each === "Deleted")).toHaveLength(2);
  expect(named).toContain("New file on MacBook Pro");
});

test("in the hand another computer with nothing in it stays listed for its New file while it is reached", async () => {
  const { container, peers } = await mountTwoComputers({ hand: true, theirs: [] });
  const add = () => container.querySelector('[aria-label="New file on Spark"]');
  expect(container.textContent).toContain("Sprout");
  expect(add()).not.toBeNull();
  let back = () => {};
  await act(async () => {
    back = peers.away("Spark");
  });
  expect(container.textContent).toContain("Sprout");
  expect(container.textContent).not.toContain("Spark");
  await act(async () => back());
  expect(add()).not.toBeNull();
});

test("in the hand a cover asks this computer for the pictures of its own designs alone", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(seen: (entries: readonly { isIntersecting: boolean }[]) => void) {
        queueMicrotask(() => act(() => seen([{ isIntersecting: true }])));
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "FontFace",
    class {
      load = () => Promise.resolve();
    },
  );
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  const asked: string[] = [];
  const client = testClient({
    fileUrl: (path: string) => {
      asked.push(path);
      return path;
    },
  });
  const { mac, spark } = await mountTwoComputers({
    hand: true,
    client,
    theirs: [summary("sample", "Sprout")],
  });
  const plain = design("Sprout");
  const page = plain.pages[0];
  const home = page?.screens[0];
  if (!page || !home) throw new Error("The design has a screen");
  const leaf = { id: "leaf", type: "image" as const, src: "leaf", w: 10, h: 10 };
  const pictured: DesignFile = {
    ...plain,
    assets: { leaf: { name: "leaf.png", type: "image/png", bytes: 1, w: 10, h: 10 } },
    pages: [{ ...page, screens: [{ ...home, root: { ...home.root, children: [leaf] } }] }],
  };
  await act(async () => {
    for (const run of [mac, spark])
      run.set(LibraryService.still, stillOf(pictured, undefined), { file: "sample" });
  });
  expect(new Set(asked)).toEqual(new Set(["/mac/assets/leaf.png"]));
  vi.unstubAllGlobals();
});

test("restoring a deleted file on another computer runs on that computer and navigates there", async () => {
  const { container, mac, spark, win } = await mountTwoComputers();
  spark.on(LibraryService.restoreFile, () => undefined);
  const deletedToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    b.textContent?.includes("Deleted"),
  );
  expect(deletedToggle).toBeDefined();
  await act(async () => deletedToggle?.click());
  expect(container.textContent).toContain("Old Draft");
  const menuBtn = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Actions for Old Draft"]',
  );
  expect(menuBtn).not.toBeNull();
  await act(async () => menuBtn?.click());
  const restoreItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
    el.textContent?.includes("Restore"),
  );
  expect(restoreItem).toBeDefined();
  await act(async () => restoreItem?.click());
  expect(mac.callsOf(LibraryService.restoreFile)).toEqual([]);
  expect(spark.callsOf(LibraryService.restoreFile)).toEqual([{ file: "old-1" }]);
  expect(win.navigationRequests.at(-1)).toEqual({
    view: "main",
    params: { at: "old-1" },
    on: "Spark",
    how: "navigate",
  });
});

test("when another computer goes away its rows stay quiet with no mutation acts, then recover", async () => {
  const { container, peers } = await mountTwoComputers();
  let release: (() => void) | undefined;
  await act(async () => {
    release = peers.away("Spark");
  });
  expect(container.textContent).toContain("Can't reach Spark now.");
  expect(container.querySelectorAll(".screens-computer[data-away]")).toHaveLength(1);
  expect(container.querySelector('button[aria-label="New file on Spark"]')).toBeNull();
  expect(container.querySelector('button[aria-label="Actions for Matter for Desktop"]')).toBeNull();
  // Mac's actions remain active.
  expect(container.querySelector('button[aria-label="New file on MacBook Pro"]')).not.toBeNull();

  await act(async () => release?.());
  expect(container.querySelectorAll(".screens-computer[data-away]")).toHaveLength(0);
  expect(container.querySelector('button[aria-label="New file on Spark"]')).not.toBeNull();
  expect(
    container.querySelector('button[aria-label="Actions for Matter for Desktop"]'),
  ).not.toBeNull();
});

test("single computer hides computer headings and keeps top-bar New file", async () => {
  const mac = testWindowPort();
  mac.set(LibraryService.files, { files: [], assets: "/mac/assets", trash: [] });
  const peers = testPeers([{ name: "MacBook Pro", port: mac, icon: "laptop", here: true }], {
    views,
  });
  const win = peers.window(
    <Suspense>
      <LibraryHarness onFile={() => {}} />
    </Suspense>,
    { at: { view: "main", params: {} } },
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  expect(container.querySelectorAll("h2")).toHaveLength(0);
  expect(container.querySelector('button[aria-label="New file"]')).not.toBeNull();
  expect(container.textContent).toContain(
    "No files yet. Add one with +, or ask Matter to design one.",
  );
});

test("useDesign isolates the same file ID across computers and never adopts a stale read.last", async () => {
  const run = testWindowPort();
  run.set(LibraryService.file, fileAt("sample", "Sprout", 2, design("Mac Sprout")), {
    file: "sample",
  });
  const seen: { current?: DesignHandle } = {};
  let switchComputer: ((on: string) => void) | undefined;
  function Probe() {
    const [computer, setComputer] = useState("mac/screens");
    switchComputer = setComputer;
    seen.current = useDesign("sample", computer);
    return null;
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(
    <Suspense>
      <Probe />
    </Suspense>,
  );
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  expect(seen.current?.doc?.pages[0]?.screens[0]?.root.children?.[0]?.text).toBe("Mac Sprout");
  // Make a local edit on Mac so Undo has an entry.
  await act(async () => {
    seen.current?.apply(
      [{ op: "set", screen: "home", layers: ["h"], fields: { text: "Mac Edited" } }],
      "Edit text",
    );
  });
  expect(seen.current?.canUndo).toBe("Edit text");

  // Switch computer to Spark while keeping the exact same file ID ("sample"):
  // first simulate the port updating to Spark's Sprout.
  await act(async () => {
    run.set(LibraryService.file, fileAt("sample", "Sprout", 5, design("Spark Sprout")), {
      file: "sample",
    });
    switchComputer?.("spark/screens");
  });
  expect(seen.current?.doc?.pages[0]?.screens[0]?.root.children?.[0]?.text).toBe("Spark Sprout");
  expect(seen.current?.rev).toBe(5);
  expect(seen.current?.canUndo).toBeUndefined();
});

test("mounted useDesign retains and rebases a rejected Mac save across Mac → Spark → Mac without remounting", async () => {
  const mac = testWindowPort();
  const spark = testWindowPort();
  let macSaveCount = 0;
  let sparkRev = 5;
  mac.on(LibraryService.save, () => {
    macSaveCount += 1;
    // First detached save arrives after an agent moved Mac to rev 3 → rejected with FileChanged.
    if (macSaveCount === 1) throw new FileChanged({ rev: 3 });
    return { rev: 4 };
  });
  spark.on(LibraryService.save, () => ({ rev: ++sparkRev }));

  const macDoc = (heading: string, sub: string): DesignFile => ({
    format: 2,
    pages: [
      {
        id: "p1",
        name: "Flows",
        screens: [
          {
            id: "home",
            name: "Home",
            w: 390,
            h: 844,
            x: 0,
            y: 0,
            root: {
              id: "root",
              type: "frame",
              children: [
                { id: "h", type: "text", text: heading },
                { id: "s", type: "text", text: sub },
              ],
            },
          },
        ],
      },
    ],
    tokens: { modes: ["light"], set: {} },
  });

  mac.set(LibraryService.file, fileAt("sample", "Sprout", 2, macDoc("Mac Sprout", "Original")), {
    file: "sample",
  });
  spark.set(LibraryService.file, fileAt("sample", "Sprout", 5, design("Spark Sprout")), {
    file: "sample",
  });

  const macPeers = testPeers(
    [
      { name: "MacBook Pro", port: mac, icon: "laptop", here: true },
      { name: "Spark", port: spark, icon: "server", here: false },
    ],
    { views },
  );
  const sparkPeers = testPeers(
    [
      { name: "Spark", port: spark, icon: "server", here: false },
      { name: "MacBook Pro", port: mac, icon: "laptop", here: true },
    ],
    { views },
  );

  let mounts = 0;
  const seen: { current?: DesignHandle } = {};
  function Probe() {
    useEffect(() => {
      mounts += 1;
    }, []);
    const computer = useComputer();
    seen.current = useDesign("sample", computer?.on);
    return null;
  }

  const macWin = macPeers.window(
    <Suspense>
      <Probe />
    </Suspense>,
    { at: { view: "main", params: { at: "sample" } } },
  );
  const sparkWin = sparkPeers.window(
    <Suspense>
      <Probe />
    </Suspense>,
    { at: { view: "main", params: { at: "sample" } } },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(macWin.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  expect(mounts).toBe(1);

  // Edit Mac's heading within the 250ms debounce, then switch to Spark without remounting.
  await act(async () => {
    seen.current?.apply(
      [{ op: "set", screen: "home", layers: ["h"], fields: { text: "Mac Edited" } }],
      "Edit heading",
    );
  });

  await act(async () => root.render(sparkWin.element));
  expect(mounts).toBe(1);
  // Detached save fired immediately to Mac and was rejected with FileChanged; Spark is unaffected.
  expect(mac.callsOf(LibraryService.save)).toHaveLength(1);
  expect(seen.current?.doc?.pages[0]?.screens[0]?.root.children?.[0]?.text).toBe("Spark Sprout");

  // Edit Spark and confirm Spark saves cleanly without being blocked by Mac's failure.
  await act(async () => {
    seen.current?.apply(
      [{ op: "set", screen: "home", layers: ["h"], fields: { text: "Spark Edited" } }],
      "Edit Spark",
    );
  });
  await act(() => new Promise((done) => setTimeout(done, 320)));
  expect(spark.callsOf(LibraryService.save)).toHaveLength(1);

  // Meanwhile an agent updated Mac's subtitle (non-conflicting rev 3). Return to Mac!
  await act(async () => {
    mac.set(LibraryService.file, fileAt("sample", "Sprout", 3, macDoc("Mac Sprout", "Agent Sub")), {
      file: "sample",
    });
    root.render(macWin.element);
  });
  expect(mounts).toBe(1);
  // Returning to Mac rebases the retained edit ("Mac Edited") over rev 3 ("Agent Sub") and saves!
  await act(() => new Promise((done) => setTimeout(done, 320)));
  expect(mac.callsOf(LibraryService.save)).toHaveLength(2);
  const rebased = seen.current?.doc?.pages[0]?.screens[0]?.root.children;
  expect(rebased?.[0]?.text).toBe("Mac Edited");
  expect(rebased?.[1]?.text).toBe("Agent Sub");
});

test("useDesign clears the open draft when Library.file returns null (deleted)", async () => {
  const run = testWindowPort();
  run.set(LibraryService.file, fileAt("sample", "Sprout", 2, design("Live Sprout")), {
    file: "sample",
  });
  const seen: { current?: DesignHandle } = {};
  function Probe() {
    seen.current = useDesign("sample", "mac/screens");
    return null;
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      run.window(
        <Suspense>
          <Probe />
        </Suspense>,
      ).element,
    ),
  );
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  expect(seen.current?.doc).toBeDefined();

  await act(async () => run.set(LibraryService.file, null, { file: "sample" }));
  expect(seen.current?.open).toBeNull();
  expect(seen.current?.doc).toBeUndefined();
  expect(seen.current?.canUndo).toBeUndefined();
});

test("mounted EditorPlace switches between two real ports without remounting and clears deleted files", async () => {
  const mac = testWindowPort();
  const spark = testWindowPort();
  mac.set(LibraryService.files, {
    files: [summary("sample", "Sprout", 100)],
    assets: "/mac/assets",
    trash: [],
  });
  spark.set(LibraryService.files, {
    files: [summary("sample", "Sprout", 100), summary("desktop", "Matter for Desktop", 200)],
    assets: "/spark/assets",
    trash: [],
  });
  mac.set(LibraryService.file, fileAt("sample", "Sprout", 2, design("Mac Sprout")), {
    file: "sample",
  });
  mac.set(Notes.file, { notes: "[]", review: null }, { file: "sample" });
  spark.set(Notes.file, { notes: "[]", review: null }, { file: "sample" });
  // Hold Spark's Library.file("sample") initially (not set yet) to test the loading handoff!

  const macPeers = testPeers(
    [
      { name: "MacBook Pro", port: mac, icon: "laptop", here: true },
      { name: "Spark", port: spark, icon: "server", here: false },
    ],
    { views },
  );
  const sparkPeers = testPeers(
    [
      { name: "Spark", port: spark, icon: "server", here: false },
      { name: "MacBook Pro", port: mac, icon: "laptop", here: true },
    ],
    { views },
  );
  const client = testClient();

  let mounts = 0;
  function TrackedEditor({ at }: { at?: string }) {
    useEffect(() => {
      mounts += 1;
    }, []);
    return <EditorPlace params={{ ...(at && { at }) }} client={client} />;
  }

  const macWin = macPeers.window(
    <Suspense>
      <TrackedEditor />
    </Suspense>,
    { at: { view: "main", params: {} } },
  );
  const sparkWin = sparkPeers.window(
    <Suspense>
      <TrackedEditor at="sample" />
    </Suspense>,
    { at: { view: "main", params: { at: "sample" } } },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(macWin.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  expect(mounts).toBe(1);
  expect(container.textContent).toContain("Mac Sprout");

  // Switch the mounted window to Spark's "sample" without remounting while Spark's read is pending.
  await act(async () => root.render(sparkWin.element));
  expect(mounts).toBe(1);
  expect(container.textContent).not.toContain("Mac Sprout");
  expect(container.textContent).toContain("Opening");

  // Now Spark's "sample" arrives — board switches cleanly to Spark Sprout.
  await act(async () => {
    spark.set(LibraryService.file, fileAt("sample", "Sprout", 4, design("Spark Sprout")), {
      file: "sample",
    });
  });
  expect(container.textContent).toContain("Spark Sprout");
  expect(container.textContent).not.toContain("Mac Sprout");

  // Authoritative deletion clears the board instead of leaving a ghost or hanging on Opening.
  await act(async () => {
    spark.set(LibraryService.file, null, { file: "sample" });
  });
  expect(container.textContent).toContain("That file isn't here any more.");
  expect(mac.callsOf(LibraryService.save)).toEqual([]);
  expect(spark.callsOf(LibraryService.save)).toEqual([]);
});

test("closing and reopening Screens recovers a conflicted draft via the page-level retained store", async () => {
  const spark = testWindowPort();
  let calls = 0;
  spark.on(LibraryService.save, () => {
    calls += 1;
    if (calls === 1) throw new FileChanged({ rev: 6 });
    return { rev: 7 };
  });
  spark.set(LibraryService.file, fileAt("reopen", "Spark App", 5, design("Original")), {
    file: "reopen",
  });
  const peers = testPeers([{ name: "Spark", port: spark, icon: "server", here: true }], { views });

  const seen: { current?: DesignHandle } = {};
  function Probe() {
    const computer = useComputer();
    seen.current = useDesign("reopen", computer?.on);
    return null;
  }

  // Open window #1, edit, close (unmount) while the detached save rejects with FileChanged.
  const c1 = document.createElement("div");
  document.body.append(c1);
  const r1 = createRoot(c1);
  await act(async () =>
    r1.render(
      peers.window(
        <Suspense>
          <Probe />
        </Suspense>,
        { at: { view: "main", params: { at: "reopen" } } },
      ).element,
    ),
  );
  await act(async () => {
    seen.current?.apply(
      [{ op: "set", screen: "home", layers: ["h"], fields: { text: "My Local Edit" } }],
      "Edit heading",
    );
  });
  await act(async () => r1.unmount());
  c1.remove();
  expect(spark.callsOf(LibraryService.save)).toHaveLength(1);

  // Meanwhile another editor wrote a conflicting rev 6 on the same layer.
  spark.set(LibraryService.file, fileAt("reopen", "Spark App", 6, design("Agent Edit")), {
    file: "reopen",
  });

  // Reopen Screens in a brand-new window root — it recovers the unsettled draft and shows the clash!
  const c2 = document.createElement("div");
  document.body.append(c2);
  const r2 = createRoot(c2);
  cleanup = async () => {
    await act(async () => r2.unmount());
    c2.remove();
  };
  await act(async () =>
    r2.render(
      peers.window(
        <Suspense>
          <Probe />
        </Suspense>,
        { at: { view: "main", params: { at: "reopen" } } },
      ).element,
    ),
  );
  expect(seen.current?.save.kind).toBe("clash");
  expect(seen.current?.doc?.pages[0]?.screens[0]?.root.children?.[0]?.text).toBe("My Local Edit");

  // Resolving with "mine" saves the recovered draft cleanly onto rev 6 -> rev 7.
  await act(async () => seen.current?.resolve("mine"));
  await act(() => new Promise((done) => setTimeout(done, 320)));
  expect(spark.callsOf(LibraryService.save)).toHaveLength(2);
  expect(seen.current?.save.kind).toBe("saved");
  expect(seen.current?.rev).toBe(7);
});

test("clicking the currently open project collapses and re-expands its screen tree", async () => {
  const mac = testWindowPort();
  mac.set(LibraryService.files, {
    files: [summary("desktop", "Matter for Desktop", 300), summary("planto", "Planto", 200)],
    assets: "/mac/assets",
    trash: [],
  });
  const peers = testPeers([{ name: "MacBook Pro", port: mac, icon: "laptop", here: true }], {
    views,
  });
  const doc = design("Hello");
  const opened: string[] = [];

  function Shell() {
    const everywhere = useEverywhere(LibraryService.files);
    const [current, setCurrent] = useState("desktop");
    return (
      <SidebarLayout
        sidebar={
          <Library
            everywhere={everywhere}
            current={current}
            doc={doc}
            save={{ kind: "saved" }}
            screen="home"
            tree={doc.pages[0]?.screens[0]?.root}
            selected={new Set()}
            state={undefined}
            onFile={(id) => {
              opened.push(id);
              setCurrent(id);
            }}
            onDeletedCurrent={() => {}}
            onVersions={() => {}}
            onSay={() => {}}
            onScreen={() => {}}
            onLayer={() => {}}
            onAddScreen={() => {}}
            onApply={() => undefined}
            onGoTo={() => {}}
            client={testClient()}
          />
        }
      >
        <div />
      </SidebarLayout>
    );
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  await act(async () =>
    root.render(
      peers.window(
        <Suspense>
          <Shell />
        </Suspense>,
      ).element,
    ),
  );

  const projectButton = (title: string) =>
    [...container.querySelectorAll<HTMLButtonElement>(".screens-file-row .screens-row-pick")].find(
      (b) => b.textContent?.includes(title),
    );

  // Initially expanded: Home screen shows under Matter for Desktop.
  expect(projectButton("Matter for Desktop")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("Home");

  // Click active project -> collapses its screen list without re-calling onFile.
  await act(async () => projectButton("Matter for Desktop")?.click());
  expect(projectButton("Matter for Desktop")?.getAttribute("aria-expanded")).toBe("false");
  expect(container.textContent).not.toContain("Home");
  expect(opened).toEqual([]);

  // Click active project again -> expands its screen list again.
  await act(async () => projectButton("Matter for Desktop")?.click());
  expect(projectButton("Matter for Desktop")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("Home");

  // Collapse Matter for Desktop, then switch to Planto -> Planto opens expanded.
  await act(async () => projectButton("Matter for Desktop")?.click());
  expect(container.textContent).not.toContain("Home");
  await act(async () => projectButton("Planto")?.click());
  expect(opened).toEqual(["planto"]);
  expect(projectButton("Planto")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("Home");
});

test("a file with a change waiting shows a dot before its menu instead of a second line of text", async () => {
  const mac = testWindowPort();
  mac.set(LibraryService.files, {
    files: [
      { ...summary("waiting", "Fieldnote Market · Pickup flow", 200), proposal: true },
      summary("quiet", "Sprout", 100),
    ],
    assets: "/mac/assets",
    trash: [],
  });
  const peers = testPeers([{ name: "MacBook Pro", port: mac, icon: "laptop", here: true }], {
    views,
  });
  const win = peers.window(
    <Suspense>
      <LibraryHarness current="waiting" onFile={() => {}} />
    </Suspense>,
    { at: { view: "main", params: {} } },
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  const rows = [...container.querySelectorAll(".screens-file-row")];
  expect(rows).toHaveLength(2);
  const [waitingRow, quietRow] = rows;
  expect(waitingRow?.textContent).not.toContain("A change waits for you");

  const dot = waitingRow?.querySelector<HTMLElement>('.screens-row-waiting[role="img"]');
  const menu = waitingRow?.querySelector<HTMLElement>(".screens-row-menu");
  expect(dot?.getAttribute("aria-label")).toBe("A change waits for you");
  expect(
    dot && menu && Boolean(dot.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING),
  ).toBe(true);
  expect(quietRow?.querySelector(".screens-row-waiting")).toBeNull();
});
