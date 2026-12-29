// @vitest-environment jsdom
// Regression tests for triaged P1 & P2 fixes on the 0.4.0 Components Sheet & Library UI:
// 1. Board selection cleared & board shortcuts disabled on Components Sheet + no breakpoint `at` on component ops
// 2. File-switch & stale-revision race protection on Library Preview, Pull, and Detach
// 3. Duplicate library link prevention in LinkLibraryDialog & rankLibraryCandidates
// 4. Pasting a linked component instance into a file without that library sanitizes component IDs
// 5. PictureField inside ComponentInspector emits component `set` op
// 6. FindBar Replace All scoped to local editable matches; MarksAndFonts weight & matter:* glyphs
import { testClient, testWindowPort } from "@matter/testing";
import { act, type ReactElement, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { applyOps, type Op } from "../src/model/edit.js";
import { partsOf } from "../src/model/parts.js";
import { blankFile } from "../src/model/starters.js";
import type { Component, DesignFile, Screen } from "../src/model/types.js";
import { opsAt } from "../src/model/widths.js";
import { type FileSummary, Library, Notes, type OpenFile } from "../src/service.js";
import { copyLayers, pasteOps } from "../ui/editor/clipboard/clip.js";
import { ComponentInspector } from "../ui/editor/components/ComponentInspector.js";
import {
  LibraryUpdateBar,
  type LibraryUpdatePreview,
} from "../ui/editor/components/LibraryUpdateBar.js";
import { LinkLibraryDialog } from "../ui/editor/components/LinkLibraryDialog.js";
import { MarksAndFonts } from "../ui/editor/components/MarksAndFonts.js";
import { rankLibraryCandidates } from "../ui/editor/components/model.js";
import { EditorPlace } from "../ui/editor/Editor.js";
import { FindBar } from "../ui/editor/FindBar.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  class Quiet {
    observe() {}
    disconnect() {}
    load() {
      return Promise.resolve();
    }
  }
  Object.assign(globalThis, { ResizeObserver: Quiet, FontFace: Quiet });
  Object.defineProperty(document, "fonts", { value: { add() {} }, configurable: true });
  Element.prototype.scrollIntoView = () => {};
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup?.();
  cleanup = undefined;
});

async function draw(element: ReactElement, run = testWindowPort()) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const win = run.window(<Suspense>{element}</Suspense>, { at: { view: "main", params: {} } });
  await act(async () => root.render(win.element));
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { container, run };
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const buttonByText = (text: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=menuitem], label")].find(
    (item) => item.textContent?.trim() === text || item.getAttribute("aria-label") === text,
  );

const buttonContaining = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) =>
    item.textContent?.includes(text),
  );

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function docWithKitAndBreakpoint(): DesignFile {
  const base = blankFile("neutral");
  const page = base.pages[0];
  const screen = page?.screens[0];
  if (!page || !screen) throw new Error("blankFile missing first screen");
  const nextScreen: Screen = {
    ...screen,
    id: "home",
    name: "Home",
    w: 390,
    widths: [768],
    root: {
      id: "root",
      type: "frame",
      children: [
        { id: "hero", type: "text", text: "Hello board" },
        { id: "cta", type: "instance", of: "kit.button" },
      ],
    },
  };
  const pill: Component = {
    name: "Status Pill",
    root: {
      id: "root",
      type: "frame",
      pad: 8,
      fill: "{color.surface}",
      children: [
        { id: "label", type: "text", text: "Ready", color: "{color.text}" },
        { id: "photo", type: "image", w: 24, h: 24 },
      ],
    },
  };
  const kitIcon: Component = {
    name: "Kit Icon",
    root: {
      id: "root",
      type: "frame",
      children: [{ id: "glyph", type: "icon", icon: "matter:mark" }],
    },
  };
  const kitButton: Component = {
    name: "Kit Button",
    root: {
      id: "root",
      type: "frame",
      pad: 10,
      children: [
        { id: "ico", type: "instance", of: "kit.icon" },
        { id: "text", type: "text", text: "Library Only Copy" },
      ],
    },
  };
  return {
    ...base,
    start: { screen: "home" },
    breakpoints: { tablet: 768 },
    components: { pill },
    assets: {
      "p-kit-logo": {
        name: "kit-logo.svg",
        type: "image/svg+xml",
        w: 32,
        h: 32,
        bytes: 210,
        kit: "kit",
      },
      "p-font-med": {
        name: "Satoshi-Medium.woff2",
        type: "font/woff2",
        w: 0,
        h: 0,
        bytes: 20_000,
        family: "Satoshi",
        weight: "500",
        style: "normal",
      },
      "p-font-var": {
        name: "Inter-Var.woff2",
        type: "font/woff2",
        w: 0,
        h: 0,
        bytes: 30_000,
        family: "Inter",
        weight: "500 800",
        style: "normal",
      },
    },
    libraries: {
      kit: {
        file: "lib-kit",
        title: "Kit System",
        rev: 3,
        tokens: {
          "color.kit": { type: "color", modes: { light: "#123456", dark: "#654321" } },
        },
        components: {
          icon: kitIcon,
          button: kitButton,
        },
        assets: ["p-kit-logo"],
      },
    },
    pages: [{ ...page, screens: [nextScreen] }],
  };
}

function openFile(id: string, title: string, rev: number, doc: DesignFile): OpenFile {
  return { id, title, rev, doc: partsOf(doc), touched: false, proposals: [] };
}

describe("P1: Board shortcuts & breakpoint guard on Components Sheet", () => {
  test("opsAt never injects breakpoint `at` onto component set ops", () => {
    const ops: Op[] = [
      { op: "set", component: "pill", layers: ["root"], fields: { pad: 12 } },
      { op: "set", screen: "home", layers: ["hero"], fields: { text: "Wide" } },
    ];
    const mapped = opsAt(ops, "tablet");
    expect(mapped[0]).toEqual({
      op: "set",
      component: "pill",
      layers: ["root"],
      fields: { pad: 12 },
    });
    expect(mapped[1]).toEqual({
      op: "set",
      screen: "home",
      layers: ["hero"],
      fields: { text: "Wide" },
      at: "tablet",
    });

    const doc = docWithKitAndBreakpoint();
    const result = applyOps(doc, [mapped[0] as Op]);
    expect(result.ok ? [] : result.problems).toEqual([]);
  });

  test("switching to Components Sheet clears board selection, blocks Delete/Arrow shortcuts, and allows editing local components after viewing a breakpoint", async () => {
    const doc = docWithKitAndBreakpoint();
    const run = testWindowPort();
    const saves: unknown[] = [];
    run.set(Library.files, {
      files: [
        {
          id: "app",
          title: "App",
          updated: 1000,
          screens: 1,
          pages: 1,
          components: 1,
          tokens: 10,
          rev: 2,
        },
        {
          id: "lib-kit",
          title: "Kit System",
          updated: 2000,
          screens: 0,
          pages: 1,
          components: 2,
          tokens: 1,
          latestSavedRev: 5,
          rev: 5,
        },
      ],
      assets: "/assets",
      trash: [],
    });
    run.set(Library.fileParts, openFile("app", "App", 2, doc), { file: "app" });
    run.set(Notes.file, { notes: "[]", review: null }, { file: "app" });
    run.on(Library.savePatch, (input) => {
      saves.push(input);
      return { rev: 3 };
    });

    const client = testClient();
    const { container } = await draw(
      <EditorPlace params={{ at: "app/home" }} client={client} />,
      run,
    );

    // Pick the "hero" layer at the Tablet (768) breakpoint frame on the board
    const tabletFrame = container.querySelector<HTMLElement>(
      '.screens-width-frame[data-width="768"] [data-layer="hero"]',
    );
    if (tabletFrame) {
      await act(async () => tabletFrame.click());
    } else {
      const heroBtn = [...container.querySelectorAll<HTMLButtonElement>(".screens-row-pick")].find(
        (b) => b.textContent?.includes("Hello board"),
      );
      expect(heroBtn).toBeDefined();
      await act(async () => heroBtn?.click());
    }
    expect(container.querySelector(".screens-inspector")?.textContent).toContain("Hello board");

    // Switch to Components Sheet — must clear board selection and editing breakpoint
    const compBtn = container.querySelector<HTMLButtonElement>(".screens-components-row button");
    expect(compBtn).not.toBeNull();
    await act(async () => compBtn?.click());
    expect(container.querySelector(".screens-sheet")).not.toBeNull();

    // Press Delete & ArrowDown while on Components Sheet — must NOT delete or move hidden board layer!
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await settle();
    expect(saves).toHaveLength(0);

    // Select the local "Status Pill" component, edit its padding in ComponentInspector, and verify it applies cleanly (no breakpoint `at` rejection!)
    const pillCardBtn = container.querySelector<HTMLButtonElement>(
      '[data-component="pill"] .screens-comp-caption-name',
    );
    expect(pillCardBtn).not.toBeNull();
    await act(async () => pillCardBtn?.click());
    expect(container.textContent).toContain("Local component · pill");
    const padInput = container.querySelector<HTMLInputElement>(
      '.screens-inspector input[aria-label="Padding"]',
    );
    if (padInput) {
      await act(async () => {
        setInputValue(padInput, "14");
        padInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      await settle();
      expect(container.querySelector(".screens-notice")).toBeNull();
    }
  });
});

describe("P1: File-switch and stale-revision races on Library Preview, Pull, and Detach", () => {
  test("drops late previewLibraryUpdate response after switching to another file", async () => {
    const docA = docWithKitAndBreakpoint();
    const docB = blankFile("neutral");
    const run = testWindowPort();
    const files: FileSummary[] = [
      {
        id: "file-a",
        title: "File A",
        updated: 2000,
        screens: 1,
        pages: 1,
        components: 1,
        tokens: 10,
        rev: 4,
      },
      {
        id: "file-b",
        title: "File B",
        updated: 1500,
        screens: 1,
        pages: 1,
        components: 0,
        tokens: 8,
        rev: 1,
      },
      {
        id: "lib-kit",
        title: "Kit System",
        updated: 3000,
        screens: 0,
        pages: 1,
        components: 2,
        tokens: 1,
        latestSavedRev: 5,
        rev: 5,
      },
    ];
    run.set(Library.files, { files, assets: "/assets", trash: [] });
    run.set(Library.fileParts, openFile("file-a", "File A", 4, docA), { file: "file-a" });
    run.set(Library.fileParts, openFile("file-b", "File B", 1, docB), { file: "file-b" });
    run.set(Notes.file, { notes: "[]", review: null }, { file: "file-a" });
    run.set(Notes.file, { notes: "[]", review: null }, { file: "file-b" });

    let resolvePreview!: (value: {
      rev: number;
      currentDoc: string;
      updatedDoc: string;
      screens: string[];
      broken: [];
      canKeepRemoved: boolean;
    }) => void;
    run.on(
      Library.previewLibraryUpdate,
      () =>
        new Promise((resolve) => {
          resolvePreview = resolve;
        }),
    );

    const client = testClient();
    const { container } = await draw(
      <EditorPlace params={{ at: "file-a" }} client={client} />,
      run,
    );

    // Open Components Sheet on File A and trigger Review update from the library section header
    await act(async () =>
      container.querySelector<HTMLButtonElement>(".screens-components-row button")?.click(),
    );
    const reviewBtn = container.querySelector<HTMLButtonElement>(".screens-lib-update-pill");
    expect(reviewBtn).not.toBeNull();
    await act(async () => reviewBtn?.click());

    // Switch to File B BEFORE File A's preview RPC resolves
    const fileBBtn = [...container.querySelectorAll<HTMLButtonElement>(".screens-row-pick")].find(
      (b) => b.textContent?.includes("File B"),
    );
    expect(fileBBtn).toBeDefined();
    await act(async () => fileBBtn?.click());

    // Resolve File A's slow preview response — must be dropped so File B never opens File A's update bar!
    await act(async () => {
      resolvePreview({
        rev: 5,
        currentDoc: JSON.stringify(docA),
        updatedDoc: JSON.stringify(docA),
        screens: ["home"],
        broken: [],
        canKeepRemoved: false,
      });
    });
    await settle();
    expect(container.querySelector(".screens-lib-update-bar")).toBeNull();
  });

  test("LibraryUpdateBar passes preview.baseRev and blocks pulling into a different file", async () => {
    const doc = docWithKitAndBreakpoint();
    const preview: LibraryUpdatePreview = {
      fileId: "file-a",
      baseRev: 4,
      kit: "kit",
      title: "Kit System",
      fromRev: 3,
      toRev: 5,
      currentDoc: doc,
      updatedDoc: doc,
      screens: ["home"],
      broken: [],
      canKeepRemoved: false,
    };

    const run = testWindowPort();
    run.on(Library.pullLibraryUpdate, () => ({ rev: 5, version: 5 }));
    const onPulled = vi.fn();

    // Mismatched fileId disables Pull and never calls pullLibraryUpdate
    await draw(
      <LibraryUpdateBar
        fileId="file-b"
        preview={preview}
        mode="light"
        saved
        assetUrlOf={() => () => undefined}
        onCancel={() => undefined}
        onPulled={onPulled}
        onGoTo={() => undefined}
      />,
      run,
    );
    const disabledPull = buttonByText("Pull update") as HTMLButtonElement | undefined;
    expect(disabledPull?.disabled).toBe(true);
    await act(async () => disabledPull?.click());
    expect(run.callsOf(Library.pullLibraryUpdate)).toHaveLength(0);

    await cleanup?.();
    cleanup = undefined;

    // Matching fileId sends preview.baseRev (4)
    await draw(
      <LibraryUpdateBar
        fileId="file-a"
        preview={preview}
        mode="light"
        saved
        assetUrlOf={() => () => undefined}
        onCancel={() => undefined}
        onPulled={onPulled}
        onGoTo={() => undefined}
      />,
      run,
    );
    await act(async () => buttonByText("Pull update")?.click());
    await settle();
    expect(run.callsOf(Library.pullLibraryUpdate)).toEqual([
      { file: "file-a", base: 4, id: "kit", version: 5 },
    ]);
    expect(onPulled).toHaveBeenCalledWith("Kit System", 5);
  });

  test("preserves freshly-detached selectedComponent until the updated doc revision arrives", async () => {
    const doc = docWithKitAndBreakpoint();
    const run = testWindowPort();
    run.set(Library.files, {
      files: [
        {
          id: "file-a",
          title: "File A",
          updated: 2000,
          screens: 1,
          pages: 1,
          components: 1,
          tokens: 10,
          rev: 4,
        },
        {
          id: "lib-kit",
          title: "Kit System",
          updated: 3000,
          screens: 0,
          pages: 1,
          components: 2,
          tokens: 1,
          latestSavedRev: 3,
          rev: 3,
        },
      ],
      assets: "/assets",
      trash: [],
    });
    run.set(Library.fileParts, openFile("file-a", "File A", 4, doc), { file: "file-a" });
    run.set(Notes.file, { notes: "[]", review: null }, { file: "file-a" });
    // RPC resolves with rev: 5 BEFORE Library.fileParts subscription delivers rev: 5!
    run.on(Library.detachComponent, () => ({ rev: 5, component: "button" }));

    const client = testClient();
    const { container } = await draw(
      <EditorPlace params={{ at: "file-a" }} client={client} />,
      run,
    );

    await act(async () =>
      container.querySelector<HTMLButtonElement>(".screens-components-row button")?.click(),
    );
    const linkedPick = container.querySelector<HTMLButtonElement>(
      '[data-component="kit.button"] .screens-comp-caption-name',
    );
    await act(async () => linkedPick?.click());
    const copyBtn = [
      ...(container.querySelectorAll<HTMLButtonElement>(".screens-inspector button") ?? []),
    ].find((b) => b.textContent?.includes("Copy to this file"));
    await act(async () => copyBtn?.click());
    await settle();

    // Now the server pushes rev: 5 containing the detached local "button" component
    const kitBtn = doc.libraries?.kit?.components?.button;
    if (!kitBtn) throw new Error("missing kit.button");
    const updatedDoc: DesignFile = {
      ...doc,
      components: { ...doc.components, button: kitBtn },
    };
    await act(async () => {
      run.set(Library.fileParts, openFile("file-a", "File A", 5, updatedDoc), { file: "file-a" });
    });
    await settle();

    // The newly detached local component stayed selected and is now open in ComponentInspector!
    expect(container.textContent).toContain("Local component · button");
  });
});

describe("P2: Prevent linking the same library twice", () => {
  test("labels already-linked library, defaults kit to existing ID, offers Update <kit>, and blocks duplicate kit ID", async () => {
    const doc = docWithKitAndBreakpoint();
    const files: FileSummary[] = [
      {
        id: "app",
        title: "App",
        updated: 1000,
        screens: 1,
        pages: 1,
        components: 1,
        tokens: 10,
        rev: 4,
      },
      {
        id: "lib-kit",
        title: "Kit System",
        updated: 3000,
        screens: 0,
        pages: 1,
        components: 12,
        tokens: 20,
        latestSavedRev: 5,
        rev: 5,
      },
      {
        id: "lib-new",
        title: "Fresh Kit",
        updated: 2000,
        screens: 0,
        pages: 1,
        components: 4,
        tokens: 8,
        latestSavedRev: 2,
        rev: 2,
      },
    ];

    // Unlinked candidate ranks ahead of already-linked candidate
    const ranked = rankLibraryCandidates(files, "app", "", doc.libraries);
    expect(ranked.visible.map((f) => [f.id, f.linkedKit])).toEqual([
      ["lib-new", undefined],
      ["lib-kit", "kit"],
    ]);

    const run = testWindowPort();
    run.on(Library.linkLibrary, () => ({ rev: 5, version: 5 }));
    const onLinked = vi.fn();

    await draw(
      <LinkLibraryDialog
        fileId="app"
        rev={4}
        doc={doc}
        files={files}
        saved
        onCancel={() => undefined}
        onLinked={onLinked}
      />,
      run,
    );

    expect(document.body.textContent).toContain("Already linked as kit");

    // Pick the already-linked "Kit System"
    const kitOption = buttonContaining("Kit System");
    expect(kitOption).toBeDefined();
    await act(async () => kitOption?.click());

    const input = document.querySelector<HTMLInputElement>("#screens-link-kit-input");
    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(input?.value).toBe("kit");
    expect(submit?.textContent?.trim()).toBe("Update kit");
    expect(submit?.disabled).toBe(false);

    // Attempting to type a second kit ID ("kit-2") for the same file is blocked
    if (!input) throw new Error("missing kit input");
    await act(async () => setInputValue(input, "kit-2"));
    expect(submit?.disabled).toBe(true);
    expect(document.body.textContent).toContain("Already linked as kit");

    // Keeping "kit" updates the existing link cleanly
    await act(async () => setInputValue(input, "kit"));
    expect(submit?.disabled).toBe(false);
    await act(async () => submit?.click());
    await settle();
    expect(run.callsOf(Library.linkLibrary)).toEqual([
      { file: "app", base: 4, id: "kit", from: "lib-kit" },
    ]);
  });
});

describe("P2: Pasting a linked component instance into a file without that library", () => {
  test("sanitizes dotted component IDs (and nested library components), avoids collisions, and passes applyOps", () => {
    const source = docWithKitAndBreakpoint();
    const sourceScreen = source.pages[0]?.screens[0];
    if (!sourceScreen) throw new Error("missing source screen");

    const clip = copyLayers(
      source,
      "source-file",
      sourceScreen.id,
      sourceScreen.root,
      ["cta"],
      "s1",
    );
    expect(clip).toBeDefined();
    if (!clip) return;

    // Destination file has no `kit` library AND already has a local component named `kit-button`
    const baseDest = blankFile("neutral");
    const dest: DesignFile = {
      ...baseDest,
      components: {
        "kit-button": {
          name: "Existing Local",
          root: { id: "root", type: "frame", children: [] },
        },
      },
    };
    const destScreen = dest.pages[0]?.screens[0];
    if (!destScreen) throw new Error("missing dest screen");

    const made = pasteOps(clip, dest, destScreen, { screen: destScreen.id }, { parent: "root" });
    const applied = applyOps(dest, made.ops);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    // Colliding `kit-button` became `kit-button-2`, nested `kit.icon` became `kit-icon`, and both `of` refs updated
    expect(applied.file.components?.["kit-button-2"]?.name).toBe("Kit Button");
    expect(applied.file.components?.["kit-icon"]?.name).toBe("Kit Icon");
    const nestedIcon = applied.file.components?.["kit-button-2"]?.root.children?.[0];
    expect(nestedIcon?.of).toBe("kit-icon");
    const pastedInstance = applied.file.pages[0]?.screens[0]?.root.children?.find(
      (child) => child.id === made.ids[0],
    );
    expect(pastedInstance?.of).toBe("kit-button-2");
  });
});

describe("P2: Quick UI polish regressions", () => {
  test("PictureField in ComponentInspector emits component set op accepted by applyOps", async () => {
    const doc = docWithKitAndBreakpoint();
    const received: Op[][] = [];
    const run = testWindowPort();
    run.on(Library.addAsset, () => ({
      id: "p-uploaded",
      type: "image/png" as const,
      w: 64,
      h: 64,
      bytes: 120,
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer,
      })),
    );

    const { container } = await draw(
      <ComponentInspector
        doc={doc}
        componentId="pill"
        layerId="photo"
        mode="light"
        pictures={{
          client: {
            fileUrl: (p: string) => p,
            openPath: async () => undefined,
            pickFile: async () => "/tmp/avatar.png",
          } as never,
          dir: "/tmp",
        }}
        onApply={(ops) => {
          received.push([...ops]);
          const res = applyOps(doc, ops);
          return res.ok ? undefined : res.problems[0]?.message;
        }}
        onSelectLayer={() => undefined}
        onBack={() => undefined}
      />,
      run,
    );

    const uploadBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Upload picture or SVG"]',
    );
    expect(uploadBtn).not.toBeNull();
    await act(async () => uploadBtn?.click());
    await settle();

    expect(received).toHaveLength(1);
    expect(received[0]?.[1]).toEqual({
      op: "set",
      component: "pill",
      layers: ["photo"],
      fields: { src: "p-uploaded" },
    });
    const check = applyOps(doc, received[0] ?? []);
    expect(check.ok ? [] : check.problems).toEqual([]);
  });

  test("FindBar disables Replace All when matches exist only inside read-only linked libraries", async () => {
    const doc = docWithKitAndBreakpoint();
    const onApply = vi.fn(() => undefined);
    const { container } = await draw(
      <FindBar doc={doc} onGo={() => undefined} onApply={onApply} onClose={() => undefined} />,
    );

    const searchInput = container.querySelector<HTMLInputElement>(
      "input[type='search'], .screens-find-field input",
    );
    expect(searchInput).not.toBeNull();
    if (!searchInput) return;

    await act(async () => setInputValue(searchInput, "Library Only Copy"));
    expect(container.textContent).toContain("1 of 1");

    // Open replace row
    const toggleReplace = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Replace"]',
    );
    await act(async () => toggleReplace?.click());

    const replaceAllBtn = buttonByText("Replace all") as HTMLButtonElement | undefined;
    expect(replaceAllBtn?.disabled).toBe(true);
    expect(container.textContent).toContain("read-only linked libraries");
    await act(async () => replaceAllBtn?.click());
    expect(onApply).not.toHaveBeenCalled();
  });

  test("MarksAndFonts applies font weight to font samples and displays used matter:* glyphs", async () => {
    const doc = docWithKitAndBreakpoint();
    const { container } = await draw(
      <MarksAndFonts
        doc={doc}
        query=""
        appearance="light"
        backdrop="window"
        assetUrl={(id) => `/assets/${id}`}
      />,
    );

    const medSample = container.querySelector<HTMLElement>(
      '[data-font="p-font-med"] .screens-font-sample',
    );
    const varSample = container.querySelector<HTMLElement>(
      '[data-font="p-font-var"] .screens-font-sample',
    );
    expect(medSample?.style.fontWeight).toBe("500");
    expect(varSample?.style.fontWeight).toBe("500");

    // `matter:mark` is referenced by kit.icon, so it appears directly in the Marks & Fonts 56x56 grid
    const markGlyph = container.querySelector<HTMLElement>(
      '[data-glyph="matter:mark"] .screens-mark-well',
    );
    expect(markGlyph).not.toBeNull();
    expect(markGlyph?.getAttribute("aria-label")).toContain("matter:mark");
  });
});
