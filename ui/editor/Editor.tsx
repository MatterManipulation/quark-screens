import {
  type PlaceProps,
  useCall,
  useCommand,
  useComputer,
  useEverywhere,
  useNavigate,
  useWindowName,
} from "@matter/sdk/window";
import {
  ListState,
  SidebarLayout,
  useCompact,
  useEscapeToClose,
  useFinger,
  useInHand,
  useWindowKeys,
} from "@matter/ui";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { pageOf, screenById } from "../../src/model/edit.js";
import { assetPath, assetUrlIn } from "../../src/model/files.js";
import {
  componentProvenance,
  effectiveComponents,
  effectiveTokens,
} from "../../src/model/library-view.js";
import { starterPaint } from "../../src/model/paint.js";
import type { Step } from "../../src/model/routes.js";
import { stateTree } from "../../src/model/states.js";
import { makeResolver } from "../../src/model/tokens.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import type { Use } from "../../src/model/uses.js";
import { atWidth, editingAt, opsAt, widthLabel } from "../../src/model/widths.js";
import { commands, type FileSummary, Library } from "../../src/service.js";
import { deckOptionOf } from "../deck/Deck.js";
import { pickedOption } from "../held/choices.js";
import type { Alone } from "../phone/FullScreens.js";
import { FullStage } from "../phone/FullStage.js";
import { PhoneActs } from "../phone/PhoneActs.js";
import { PhonePanel } from "../phone/PhonePanel.js";
import { PhoneScreens } from "../phone/PhoneScreens.js";
import { Player } from "../play/Player.js";
import type { views } from "../views.js";
import { ActNote, actWords, lowerFirst, tookBackWords, useActNote } from "./ActNote.js";
import { Board, type BoardHandle } from "./Board.js";
import { showsCompare } from "./board-mode.js";
import { statesThere } from "./board-view.js";
import { LayerActsContext, useLayerActs } from "./clipboard/useLayerActs.js";
import { useBoardComments } from "./comments/useBoardComments.js";
import { ComponentInspector } from "./components/ComponentInspector.js";
import { ComponentsSheet, type SheetViewState } from "./components/ComponentsSheet.js";
import { ComponentWorkbench } from "./components/ComponentWorkbench.js";
import { LibraryUpdateBar, type LibraryUpdatePreview } from "./components/LibraryUpdateBar.js";
import { LinkLibraryDialog } from "./components/LinkLibraryDialog.js";
import { isPureDesignSystem } from "./components/model.js";
import { layerGroups, modeLabel } from "./Dock.js";
import { EditorDocks, EditorLead, EditorNotice } from "./EditorDialogs.js";
import { FindBar } from "./FindBar.js";
import { keyNudge } from "./hand.js";
import { Inspector } from "./Inspector.js";
import type { ActiveVariant } from "./inspector/target.js";
import { type FileAct, fileGroups, Library as LibraryList } from "./Library.js";
import { keyIsTheTarget, layerStep } from "./layer-steps.js";
import { endPanelWidth, NARROW_STAGE, sidebarWidthFor, stepScreen, useWidth } from "./narrow.js";
import { EndPanelShown, PanelCue } from "./PanelCue.js";
import { ProposalBar } from "./Proposal.js";
import { parseDoc, useDesign } from "./useDesign.js";
import { useVersionView } from "./versions/useVersionView.js";
import { VersionBar } from "./versions/VersionBar.js";
import { VersionsPanel } from "./versions/VersionsPanel.js";

function parseAt(at: string | undefined) {
  if (!at) return {};
  const [file, screen, state] = at.split("/");
  return { file, screen, state };
}

export function EditorPlace({ params, client }: PlaceProps<typeof views, "main">) {
  const everywhere = useEverywhere(Library.files);
  const computer = useComputer();
  const computerOn = computer?.on;
  const ownAway = computer?.reached === false;
  const navigate = useNavigate<typeof views>();
  const ownEntry = everywhere.find((each) => each.own);
  const ownReady = ownEntry?.read.state === "ready";
  const ownLibrary = ownReady ? ownEntry.read.value : undefined;
  const files = ownLibrary?.files ?? EMPTY_FILES;
  const assets = ownLibrary?.assets ?? "";
  const target = parseAt(params.at);
  const firstFile = files.find((file) => !file.archived)?.id;
  // Latch the default file on the first ready own-library read so recency reorders or
  // temporary unreachability never jump the board to another file under the user.
  const [pickedFile, setPickedFile] = useState<{
    readonly on: string | undefined;
    readonly id: string | undefined;
    readonly latched: boolean;
  }>(() => ({
    on: computerOn,
    id: target.file ?? firstFile,
    latched: target.file !== undefined || ownReady,
  }));
  const sameComputer = pickedFile.on === computerOn;
  const fileId = sameComputer
    ? pickedFile.latched
      ? pickedFile.id
      : (target.file ?? firstFile)
    : (target.file ?? firstFile);
  useEffect(() => {
    if (target.file) {
      setPickedFile({ on: computerOn, id: target.file, latched: true });
      return;
    }
    if (ownReady && (!sameComputer || !pickedFile.latched)) {
      setPickedFile({ on: computerOn, id: firstFile, latched: true });
    }
  }, [computerOn, target.file, ownReady, sameComputer, pickedFile.latched, firstFile]);
  const design = useDesign(fileId, computerOn);
  // Undo and Redo say what they did, briefly: the label is otherwise only in Undo's tooltip.
  const acts = useActNote();
  const undo = () => {
    const words = actWords("undo", design.canUndo);
    design.undo();
    if (words) acts.say(words);
  };
  const redo = () => {
    const words = actWords("redo", design.canRedo);
    design.redo();
    if (words) acts.say(words);
  };
  // An agent taking back its waiting change is said as it happens, never for one before the
  // file was open here: Matter shows no notification while Screens is in front.
  const said = acts.say;
  const seenTake = useRef<{ readonly file?: string; readonly at?: number }>({});
  useEffect(() => {
    const open = design.open;
    if (!open) return;
    const seen = seenTake.current;
    seenTake.current = { file: open.id, at: open.tookBack?.at };
    if (open.tookBack && seen.file === open.id && open.tookBack.at !== seen.at)
      said(tookBackWords(open.tookBack));
  }, [design.open, said]);
  const doc = design.doc;
  // A phone (or any compact page): one screen at a time, Matter's dock, panels as sheets.
  const compact = useCompact();
  // In the hand: a page of screens, each a tap from filling the phone; the panels are pages.
  const inHand = useInHand();
  const [alone, setAlone] = useState<Alone | undefined>(
    inHand && target.screen ? { screen: target.screen } : undefined,
  );
  const fileAct = useRef<((act: FileAct) => void) | undefined>(undefined);
  const finger = useFinger();
  const room = useRef<HTMLDivElement>(null);
  const stageRoom = useRef<HTMLDivElement>(null);
  const roomWidth = useWidth(room);
  // Whether the end panel shows: a phone's put-away sheet leaves the sidebar its width.
  const [endShown, setEndShown] = useState(true);
  const stageWidth = useWidth(stageRoom, computerOn);
  // On a phone the design panel is a sheet the person opens; each ask has its own key.
  const [designAsk, setDesignAsk] = useState<number>();
  const summary = files.find((file) => file.id === fileId);

  const [screenId, setScreenId] = useState<string | undefined>(target.screen);
  // Opened again at a screen (a gluon, a note): the open window goes to it. On opening, the
  // first screen state above has it, and the board fits the page.
  const openedAt = useRef(target.screen);
  const [stage, setStage] = useState<"board" | "components">("board");
  // The component open in the Workbench (and the Component Inspector) on the Components stage;
  // none: the gallery.
  const [selectedComponent, setSelectedComponent] = useState<{
    readonly id: string;
    readonly layer?: string;
    readonly pendingRev?: number;
    /** While a copy into this file is on its way: the linked component it copies, still shown. */
    readonly from?: string;
    /** The variant the Workbench opens on. */
    readonly variant?: string;
  }>();
  // The person asked for the design panel while browsing the gallery, which otherwise has the
  // whole stage.
  const [galleryPanel, setGalleryPanel] = useState(false);
  const [workbenchMode, setWorkbenchMode] = useState<"edit" | "try">("edit");
  const [workbenchVariant, setWorkbenchVariant] = useState<ActiveVariant | undefined>();
  const [linkingLibrary, setLinkingLibrary] = useState(false);
  const [libraryUpdate, setLibraryUpdate] = useState<LibraryUpdatePreview>();
  const [busyUpdateKit, setBusyUpdateKit] = useState<string>();
  const [busyDetachId, setBusyDetachId] = useState<string>();
  const activeFileRef = useRef<{
    readonly on: string | undefined;
    readonly id: string | undefined;
  }>({
    on: computerOn,
    id: fileId,
  });
  activeFileRef.current = { on: computerOn, id: fileId };
  const previewRunRef = useRef(0);
  const detachRunRef = useRef(0);
  const pendingStage = useRef<
    { readonly file: string; readonly stage: "board" | "components" } | undefined
  >(undefined);
  const stageFile = useRef<string | undefined>(undefined);
  const previewUpdateCall = useCall(Library.previewLibraryUpdate);
  const unlinkCall = useCall(Library.unlinkLibrary);
  const detachCall = useCall(Library.detachComponent);
  const sheetViewRef = useRef<{ fileId?: string; state?: SheetViewState }>({});

  useEffect(() => {
    previewRunRef.current += 1;
    detachRunRef.current += 1;
    sheetViewRef.current = { fileId };
    setBusyUpdateKit(undefined);
    setBusyDetachId(undefined);
    setLibraryUpdate((current) => (current?.fileId === fileId ? current : undefined));
  }, [computerOn, fileId]);

  useEffect(() => {
    if (!target.screen || openedAt.current === target.screen) return;
    openedAt.current = target.screen;
    setStage("board");
    setSelectedComponent(undefined);
    setScreenId(target.screen);
    setLayers(new Set());
    const id = target.screen;
    if (inHand) setAlone({ screen: id });
    requestAnimationFrame(() => board.current?.goTo(id));
  }, [target.screen, inHand]);

  // Open pure Design System files (0 screens, >= 1 component or linked library) directly on
  // the Components Sheet, and honour explicit jumps into a library source file's Components Sheet.
  useEffect(() => {
    if (!fileId || !doc) return;
    if (pendingStage.current?.file === fileId) {
      const next = pendingStage.current.stage;
      pendingStage.current = undefined;
      stageFile.current = fileId;
      setStage(next);
      setSelectedComponent(undefined);
      setLibraryUpdate(undefined);
      setLinkingLibrary(false);
      if (next === "components") {
        setLayers(new Set());
        setEditing(undefined);
      }
      return;
    }
    if (stageFile.current !== fileId) {
      stageFile.current = fileId;
      const next = !target.screen && isPureDesignSystem(doc) ? "components" : "board";
      setStage(next);
      setSelectedComponent(undefined);
      setLibraryUpdate(undefined);
      setLinkingLibrary(false);
      if (next === "components") {
        setLayers(new Set());
        setEditing(undefined);
      }
    }
  }, [fileId, doc, target.screen]);

  useEffect(() => {
    if (!doc || !selectedComponent) return;
    if (effectiveComponents(doc)?.[selectedComponent.id]) {
      if (selectedComponent.pendingRev !== undefined) {
        setSelectedComponent((prev) => {
          if (!prev) return prev;
          const { pendingRev: _rev, from: _from, ...rest } = prev;
          return rest;
        });
      }
      return;
    }
    if (selectedComponent.pendingRev !== undefined && design.rev < selectedComponent.pendingRev) {
      return;
    }
    setSelectedComponent(undefined);
  }, [doc, design.rev, selectedComponent]);
  const [layers, setLayers] = useState<ReadonlySet<string>>(new Set());
  const [pickedStates, setStates] = useState<Readonly<Record<string, string>>>(
    target.screen && target.state ? { [target.screen]: target.state } : {},
  );
  const states = useMemo(() => statesThere(doc, pickedStates), [doc, pickedStates]);
  const [mode, setMode] = useState<string>("light");
  const [notice, setNotice] = useState<string | undefined>();
  // A screen picked at one of its other widths: edits land at that width's breakpoint.
  const [editing, setEditing] = useState<{ screen: string; width: number }>();
  const [finding, setFinding] = useState(false);
  // Inspect: the board measures and the panel reads, for whoever builds it.
  const [inspecting, setInspecting] = useState(false);
  const board = useRef<BoardHandle>(null);
  // Try it: where playing began, while it plays.
  const [playing, setPlaying] = useState<{ at?: Step } | undefined>(() =>
    params.play
      ? { at: target.screen ? { screen: target.screen, state: target.state } : undefined }
      : undefined,
  );
  useEffect(() => {
    if (params.play) setPlaying((current) => current ?? {});
  }, [params.play]);

  const modes = doc?.tokens.modes ?? ["light"];
  useEffect(() => {
    if (!modes.includes(mode)) setMode(modes[0] ?? "light");
  }, [modes, mode]);

  const screen = doc && screenId ? screenById(doc, screenId) : undefined;
  // The screen alone on a phone names the page it fills.
  const aloneIn = alone && doc ? screenById(doc, alone.screen) : undefined;
  useWindowName(
    aloneIn?.name ?? (inHand && stage === "components" && doc ? "Components" : summary?.title),
  );
  const page = useMemo(() => {
    if (!doc) return undefined;
    return doc.pages.find((item) => item.screens.some((s) => s.id === screenId)) ?? doc.pages[0];
  }, [doc, screenId]);
  const tree: Node | undefined = screen ? stateTree(screen, states[screen.id]) : undefined;
  const editingWidth =
    screen && editing?.screen === screen.id && editing.width !== screen.w
      ? editing.width
      : undefined;
  const at = doc && screen ? editingAt(doc, screen.w, editingWidth) : undefined;
  // The inspector shows the layers as drawn at the width being edited.
  const shownTree =
    doc && screen && tree && editingWidth ? atWidth(tree, doc, screen.w, editingWidth) : tree;

  // Kept while the pictures stay the same, so an edit doesn't redraw every screen on the board.
  const docAssets = doc?.assets;
  const assetUrl = useCallback(
    (id: string) => {
      const asset = docAssets?.[id];
      return asset ? client.fileUrl(assetPath(assets, id, asset.type)) : undefined;
    },
    [docAssets, assets, client],
  );
  /** Pictures of another document (a proposal's side in Compare), from that document. */
  const assetUrlOf = useCallback(
    (other: DesignFile) => assetUrlIn(other, assets, (path) => client.fileUrl(path)),
    [assets, client],
  );

  const pickScreen = useCallback((item: Screen) => {
    setStage("board");
    setSelectedComponent(undefined);
    setLibraryUpdate(undefined);
    setEditing(undefined);
    setScreenId(item.id);
    setLayers(new Set());
    requestAnimationFrame(() => board.current?.goTo(item.id));
  }, []);

  const apply = useCallback(
    (ops: Parameters<typeof design.apply>[0], label: string, join?: string) => {
      const problem = design.apply(ops, label, join);
      setNotice(problem);
      return problem;
    },
    [design],
  );
  /** Edits from the inspector and keys: at the breakpoint being edited, if any (never on component ops). */
  const applyHere = useCallback(
    (ops: Parameters<typeof design.apply>[0], label: string, join?: string) =>
      apply(at && stage !== "components" ? opsAt(ops, at) : ops, label, join),
    [apply, at, stage],
  );

  const goToUse = (use: Use) => {
    if (!use.screen) return;
    setAlone(undefined);
    const id = use.screen;
    setStage("board");
    setSelectedComponent(undefined);
    setEditing(undefined);
    setScreenId(id);
    pickState(id, use.state);
    setLayers(new Set([use.layer]));
    requestAnimationFrame(() => board.current?.goTo(id));
  };

  const pickState = (id: string, state: string | undefined) =>
    setStates((current) => {
      const { [id]: _old, ...rest } = current;
      return state ? { ...rest, [id]: state } : rest;
    });

  const comments = useBoardComments({
    file: fileId,
    sheet: compact && roomWidth < SHEET_BELOW,
    doc,
    rev: design.rev,
    mode,
    cropUrl: (id) => client.fileUrl(`${assets}/${id}.png`),
    onGo: (note) => {
      const target = doc && screenById(doc, note.where.screen);
      if (target)
        goToUse({
          screen: target.id,
          ...(note.where.state && { state: note.where.state }),
          layer: note.layer ?? target.root.id,
          field: "",
        });
    },
  });
  const selectOwnFile = useCallback(
    (id: string, screen?: string) => {
      setPickedFile({ on: computerOn, id, latched: true });
      setEditing(undefined);
      setScreenId(screen);
      setLayers(new Set());
      setAlone(undefined);
      navigate("main", { at: screen && !inHand ? `${id}/${screen}` : id });
    },
    [computerOn, navigate, inHand],
  );
  // Versions beside the work: a saved Version picked there shows on the board, read only.
  const versions = useVersionView(
    fileId,
    doc ? { rev: design.rev, doc, ...(design.open && { saved: design.open }) } : undefined,
  );
  const onVersion = design.open !== null && versions.showing !== undefined;
  const [versionsAsk, setVersionsAsk] = useState(0);
  const closeVersions = versions.close;
  useEffect(() => {
    if (design.open === null && versions.open) closeVersions();
  }, [design.open, versions.open, closeVersions]);
  const openVersions = (file: FileSummary) => {
    if (file.id !== fileId) selectOwnFile(file.id);
    setInspecting(false);
    if (comments.on) comments.toggle();
    // Versions shows a past board in the file's place; Compare's would leave it blank.
    setAsked(undefined);
    setLibraryUpdate(undefined);
    versions.openFor(file.id);
    setVersionsAsk((n) => n + 1);
  };
  // Comment, Inspect and Versions each take the right panel: one at a time.
  useEffect(() => {
    if (comments.on || inspecting) closeVersions();
  }, [comments.on, inspecting, closeVersions]);
  const toggleComments = () => {
    if (!comments.on) setInspecting(false);
    comments.toggle();
  };
  const toggleInspect = () => {
    if (!inspecting && comments.on) comments.toggle();
    // Inspect reads in the design panel: on a phone, it opens as a sheet.
    if (!inspecting && compact) askDesign();
    setInspecting((on) => !on);
  };
  const askDesign = () => setDesignAsk((n) => (n ?? 0) + 1);

  const hand = useLayerActs({
    doc,
    file: fileId,
    screen,
    state: screen ? states[screen.id] : undefined,
    tree,
    layers,
    apply,
    pick: (id, picked) => {
      if (id !== screenId) {
        setEditing(undefined);
        setScreenId(id);
      }
      setLayers(picked);
    },
    fallback: () => {
      const id = board.current?.inView();
      return (id && doc ? screenById(doc, id) : undefined) ?? page?.screens[0];
    },
    say: setNotice,
  });

  const addScreen = (pageId?: string) => {
    if (!doc || ownAway) return;
    let n = 1;
    while (screenById(doc, `screen-${n}`)) n++;
    const id = `screen-${n}`;
    const tokens = effectiveTokens(doc);
    const ground = tokens.set["color.ground"]
      ? "{color.ground}"
      : tokens.set["color.window"]
        ? "{color.window}"
        : starterPaint.ground;
    if (
      !apply(
        [
          {
            op: "screen",
            id,
            name: `Screen ${n}`,
            page: pageId ?? page?.id,
            root: {
              id: "root",
              type: "frame",
              pad: tokens.set["space.6"] ? "{space.6}" : 24,
              gap: tokens.set["space.4"] ? "{space.4}" : 16,
              fill: ground,
              children: [],
            },
          },
        ],
        "Add screen",
      )
    ) {
      setStage("board");
      setSelectedComponent(undefined);
      setScreenId(id);
      setLayers(new Set());
      requestAnimationFrame(() => board.current?.goTo(id));
    }
  };

  const openLibraryFile = useCallback(
    (sourceFileId: string) => {
      pendingStage.current = { file: sourceFileId, stage: "components" };
      selectOwnFile(sourceFileId);
    },
    [selectOwnFile],
  );

  const reviewLibraryUpdate = useCallback(
    async (kit: string) => {
      if (!fileId || !doc || ownAway || onVersion) return;
      const lib = doc.libraries?.[kit];
      if (!lib) return;
      const startedFile = fileId;
      const startedOn = computerOn;
      const baseRev = design.rev;
      const run = ++previewRunRef.current;
      setBusyUpdateKit(kit);
      const answer = await previewUpdateCall.run({ file: startedFile, id: kit });
      if (
        previewRunRef.current !== run ||
        activeFileRef.current.id !== startedFile ||
        activeFileRef.current.on !== startedOn
      ) {
        return;
      }
      setBusyUpdateKit(undefined);
      if (!answer.ok) {
        const problem = answer.problem as { message?: string } | undefined;
        setNotice(problem?.message ?? "Screens couldn't preview that library update.");
        return;
      }
      setLibraryUpdate({
        fileId: startedFile,
        baseRev,
        kit,
        title: lib.title,
        fromRev: lib.rev,
        toRev: answer.value.rev,
        ...(answer.value.note && { note: answer.value.note }),
        currentDoc: parseDoc(answer.value.currentDoc),
        updatedDoc: parseDoc(answer.value.updatedDoc),
        screens: answer.value.screens,
        broken: answer.value.broken,
        canKeepRemoved: answer.value.canKeepRemoved,
      });
    },
    [fileId, computerOn, doc, design.rev, ownAway, onVersion, previewUpdateCall],
  );

  const unlinkLibrary = useCallback(
    async (kit: string, keep: "used" | "none") => {
      if (!fileId || !doc || ownAway || onVersion) return;
      if (design.save.kind !== "saved") {
        setNotice("Saving your last change first.");
        return;
      }
      const startedFile = fileId;
      const startedOn = computerOn;
      const title = doc.libraries?.[kit]?.title ?? kit;
      const answer = await unlinkCall.run({ file: startedFile, base: design.rev, id: kit, keep });
      if (activeFileRef.current.id !== startedFile || activeFileRef.current.on !== startedOn) {
        return;
      }
      if (!answer.ok) {
        const problem = answer.problem as { message?: string } | undefined;
        setNotice(problem?.message ?? "Screens couldn't unlink that library.");
        return;
      }
      acts.say(`Unlinked ${title}`);
    },
    [fileId, computerOn, doc, ownAway, onVersion, design.save.kind, design.rev, unlinkCall, acts],
  );

  const detachComponent = useCallback(
    async (componentId: string) => {
      if (!fileId || !doc || ownAway || onVersion) return;
      if (design.save.kind !== "saved") {
        setNotice("Saving your last change first.");
        return;
      }
      const startedFile = fileId;
      const startedOn = computerOn;
      const run = ++detachRunRef.current;
      setBusyDetachId(componentId);
      const answer = await detachCall.run({
        file: startedFile,
        base: design.rev,
        component: componentId,
      });
      if (
        detachRunRef.current !== run ||
        activeFileRef.current.id !== startedFile ||
        activeFileRef.current.on !== startedOn
      ) {
        return;
      }
      setBusyDetachId(undefined);
      if (!answer.ok) {
        const problem = answer.problem as { message?: string } | undefined;
        setNotice(problem?.message ?? "Screens couldn't copy that component.");
        return;
      }
      // Only auto-switch Studio selection to the copy if the user is still viewing that exact source component.
      setSelectedComponent((current) => {
        const viewing = current?.from ?? current?.id;
        if (viewing !== componentId) return current;
        return {
          id: answer.value.component,
          pendingRev: answer.value.rev,
          from: componentId,
        };
      });
      acts.say("Copied component into this file");
    },
    [fileId, computerOn, doc, ownAway, onVersion, design.save.kind, design.rev, detachCall, acts],
  );

  const proposal = design.open?.proposals[0];
  // The offer whose review the person asked for: any other waits in its bar.
  const [asked, setAsked] = useState<{ readonly offer: string; readonly card?: string }>();
  const [holdingDeck, setHoldingDeck] = useState(false);
  // A chat card asks in the window's place. That ask is used up once its file is here, so the
  // same card can ask again and a reload asks nothing.
  const asking = Boolean(params.review) && (!target.file || target.file === fileId);
  useLayoutEffect(() => {
    if (!asking || design.open === undefined) return;
    const { review: _review, card, ...place } = params;
    setAsked(proposal && { offer: proposal.id, ...(card && { card }) });
    navigate("main", place);
  }, [asking, design.open, proposal, params, navigate]);
  const comparingNow = asking || (asked !== undefined && asked.offer === proposal?.id);
  const comparing = showsCompare(comparingNow, proposal !== undefined, onVersion);
  const deckOpen = Boolean((deckOptionOf(proposal) && comparing) || holdingDeck);
  const reviewingDeck = comparing || holdingDeck;
  const reviewingUpdate = Boolean(
    libraryUpdate && fileId && libraryUpdate.fileId === fileId && doc && !onVersion,
  );
  const showingComponents = Boolean(
    doc && stage === "components" && !onVersion && !reviewingDeck && !reviewingUpdate,
  );
  // The component open in the Workbench, in place of the gallery.
  const benchId = showingComponents
    ? (selectedComponent?.from ?? selectedComponent?.id)
    : undefined;
  useEffect(() => {
    if (!showingComponents) setGalleryPanel(false);
  }, [showingComponents]);
  useEffect(() => {
    setWorkbenchMode("edit");
    if (!benchId) setWorkbenchVariant(undefined);
  }, [benchId]);

  const openWorkbench = (id: string, variant?: string) => {
    setWorkbenchMode("edit");
    setWorkbenchVariant(undefined);
    setSelectedComponent({ id, ...(variant !== undefined && { variant }) });
    if (compact && !inHand) askDesign();
  };

  /** `+ New` on the gallery: a plain starter component, opened straight in the Workbench. */
  const createComponent = () => {
    if (!doc || ownAway || onVersion) return;
    let n = 1;
    while (doc.components?.[`component-${n}`]) n++;
    const id = `component-${n}`;
    const tokens = effectiveTokens(doc);
    const paint = (names: readonly string[], fallback: string) => {
      const name = names.find((each) => tokens.set[each]);
      return name ? `{${name}}` : fallback;
    };
    const problem = apply(
      [
        {
          op: "component",
          id,
          name: "Untitled component",
          root: {
            id: "root",
            type: "frame",
            w: 320,
            h: 80,
            pad: 16,
            align: "center",
            justify: "center",
            radius: 8,
            fill: paint(["color.raised"], starterPaint.fill),
            stroke: paint(["color.border"], starterPaint.stroke),
            strokeW: 1,
            children: [
              {
                id: "label",
                type: "text",
                text: "Component",
                color: paint(["color.text-muted", "color.text"], starterPaint.colour),
              },
            ],
          },
        },
      ],
      "New component",
    );
    if (!problem) openWorkbench(id);
  };
  // The agent's options: the one the person picked.
  const [picked, setPicked] = useState<string | undefined>();
  const option = pickedOption(proposal, picked);

  // Find and replace is a window command, so Matter's Shortcuts bind its keys.
  useCommand(commands.find, () => {
    if (!doc || playing || onVersion || showingComponents) return;
    if (finding) document.querySelector<HTMLInputElement>(".screens-find input")?.focus();
    else setFinding(true);
  });

  useWindowKeys((event) => {
    if (playing || reviewingDeck || reviewingUpdate) return;
    const mod = event.metaKey || event.ctrlKey;
    // Keys and chords typed in a field are the text's, never the layers'.
    if (keyIsTheTarget(event.target, event.key)) return;
    // Escape closes Versions; while a Version is on the board, no key reaches the file.
    if (versions.onKey(event)) return;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
      return;
    }
    // Board layer shortcuts never fire while the Components Sheet is active; in the Workbench,
    // Escape is its own (inner layer, parent, root, then back to the gallery).
    if (showingComponents) return;
    if (doc && !comments.on && !mod && !event.altKey && event.key.toLowerCase() === "c")
      setInspecting(false);
    if (doc && comments.onKey(event)) return;
    // Inspect only reads: the hand's copy, paste and wrap wait for it to end.
    if (!inspecting && hand.onKey(event)) return;
    if ((event.key === "Delete" || event.key === "Backspace") && screen && layers.size) {
      event.preventDefault();
      hand.remove();
    } else if (event.key.startsWith("Arrow") && screen && tree && layers.size === 1) {
      // A free layer moves by a pixel (ten with Shift) from where the width on show draws
      // it; one in a layout swaps places, but only at the screen's own width.
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      const nudge = doc
        ? keyNudge(
            { tree, file: doc, base: screen.w, ...(editingWidth && { width: editingWidth }) },
            { screen: screen.id, ...(states[screen.id] && { state: states[screen.id] }) },
            [...layers][0] ?? "",
            dx,
            dy,
            makeResolver(effectiveTokens(doc), screen.mode ?? mode).value,
          )
        : undefined;
      if (nudge) event.preventDefault();
      if (nudge && "note" in nudge) acts.say(nudge.note);
      else if (nudge) applyHere(nudge.ops, "Move layer");
    } else if (event.key === "Enter" && !mod && !event.altKey && !event.repeat && screen && tree) {
      // Into the picked frame's first layer; Shift+Enter back out to its parent.
      const step = layerStep(tree, [...layers][0], event.shiftKey ? "out" : "in");
      if (step && layers.size <= 1) {
        event.preventDefault();
        setLayers(new Set(step.layer ? [step.layer] : []));
      }
    } else if (!mod && !event.altKey && event.key.toLowerCase() === "i" && doc) {
      event.preventDefault();
      toggleInspect();
    } else if (event.key === "Escape") {
      if (finding) setFinding(false);
      else if (selectedComponent) setSelectedComponent(undefined);
      else if (layers.size) setLayers(new Set());
      else setScreenId(undefined);
    }
  });

  // Switching the window to another computer keeps the sidebar mounted and resets the open
  // stage cleanly to that computer's target file.
  const prevComputer = useRef(computerOn);
  const resetComments = comments.reset;
  useEffect(() => {
    if (prevComputer.current === computerOn) return;
    prevComputer.current = computerOn;
    setPickedFile({
      on: computerOn,
      id: target.file ?? firstFile,
      latched: target.file !== undefined || ownReady,
    });
    openedAt.current = target.screen;
    setScreenId(target.screen);
    setLayers(new Set());
    setStates(target.screen && target.state ? { [target.screen]: target.state } : {});
    setEditing(undefined);
    setFinding(false);
    setHoldingDeck(false);
    setStage("board");
    setSelectedComponent(undefined);
    setLinkingLibrary(false);
    setLibraryUpdate(undefined);
    stageFile.current = undefined;
    pendingStage.current = undefined;
    setPicked(undefined);
    setNotice(undefined);
    setDesignAsk(undefined);
    setInspecting(false);
    setPlaying(
      params.play
        ? { at: target.screen ? { screen: target.screen, state: target.state } : undefined }
        : undefined,
    );
    closeVersions();
    resetComments();
  }, [
    computerOn,
    target.file,
    target.screen,
    target.state,
    params.play,
    firstFile,
    ownReady,
    closeVersions,
    resetComments,
  ]);

  const showComponents = () => {
    setAlone(undefined);
    // The panel beside shows the picked component, not the notes or Versions.
    if (comments.on) comments.toggle();
    closeVersions();
    setStage("components");
    setSelectedComponent(undefined);
    setLibraryUpdate(undefined);
    setAsked(undefined);
    setFinding(false);
    setLayers(new Set());
    setEditing(undefined);
  };
  // In the hand the components stand over the screens, and Back returns from them.
  useEscapeToClose(
    () => (selectedComponent ? setSelectedComponent(undefined) : setStage("board")),
    inHand &&
      showingComponents &&
      !endShown &&
      (selectedComponent !== undefined || Boolean(page?.screens.length)),
  );

  useEscapeToClose(
    () => setFinding(false),
    inHand && finding && !endShown && !playing && !onVersion && !showingComponents,
  );

  const sidebar = (
    <LibraryList
      everywhere={everywhere}
      current={fileId}
      doc={doc}
      save={design.save}
      screen={screenId}
      tree={tree}
      selected={layers}
      onFile={selectOwnFile}
      onDeletedCurrent={(next) => {
        setPickedFile({ on: computerOn, id: next, latched: true });
        setEditing(undefined);
        setScreenId(undefined);
        setLayers(new Set());
        navigate("main", next ? { at: next } : {});
      }}
      onVersions={openVersions}
      onSay={acts.say}
      onScreen={pickScreen}
      onLayer={(layer, extend) =>
        setLayers((current) => (extend ? toggle(current, layer) : new Set([layer])))
      }
      onAddScreen={addScreen}
      onApply={onVersion ? refuseOnVersion : ownAway ? refuseWhenAway : apply}
      locked={onVersion ? BACK_FIRST : ownAway ? AWAY_LOCKED : undefined}
      state={screen ? states[screen.id] : undefined}
      onGoTo={(id) => {
        setStage("board");
        setSelectedComponent(undefined);
        setEditing(undefined);
        setScreenId(id);
        setLayers(new Set());
        requestAnimationFrame(() => board.current?.goTo(id));
      }}
      showingComponents={showingComponents}
      fileAct={fileAct}
      onComponents={showComponents}
      client={client}
    />
  );

  const selectedProv = doc && benchId ? componentProvenance(doc, benchId) : undefined;
  const selectedLib =
    selectedProv?.kind === "library" ? doc?.libraries?.[selectedProv.kit] : undefined;
  const lockedReason = onVersion ? BACK_FIRST : ownAway ? AWAY_LOCKED : undefined;
  const canOpenSelectedLibrary = selectedLib
    ? files.some((item) => item.id === selectedLib.file)
    : false;
  const selectLayer = (layerId: string | undefined) =>
    setSelectedComponent((prev) => {
      if (!prev) return prev;
      const { layer: _layer, ...rest } = prev;
      return layerId === undefined ? rest : { ...rest, layer: layerId };
    });
  const backToGallery = () => setSelectedComponent(undefined);

  const drawnPanel = doc ? (
    // The layer menu's hand acts; Inspect only reads, so it offers none.
    <LayerActsContext.Provider value={inspecting ? undefined : hand}>
      {showingComponents && selectedComponent && benchId ? (
        <ComponentInspector
          doc={doc}
          componentId={benchId}
          layerId={selectedComponent.layer}
          mode={mode}
          pictures={{ client, dir: assets }}
          {...(workbenchVariant !== undefined && { activeVariant: workbenchVariant })}
          inWorkbench
          canOpenLibrary={canOpenSelectedLibrary}
          busyDetach={busyDetachId === benchId}
          locked={lockedReason}
          onApply={apply}
          onSelectLayer={selectLayer}
          onBack={backToGallery}
          onOpenLibrary={openLibraryFile}
          onDetach={(id) => void detachComponent(id)}
        />
      ) : (
        <Inspector
          key={computerOn ?? "here"}
          doc={doc}
          screen={showingComponents ? undefined : screen}
          state={screen ? states[screen.id] : undefined}
          tree={showingComponents ? undefined : shownTree}
          layers={layers}
          mode={mode}
          pictures={{ client, dir: assets }}
          onApply={showingComponents ? apply : applyHere}
          width={
            !showingComponents && screen && editingWidth && doc
              ? {
                  label: widthLabel(doc, editingWidth),
                  ...(at && { at }),
                  onBase: () => setEditing(undefined),
                }
              : undefined
          }
          {...(inspecting && !showingComponents && { inspect: { width: editingWidth } })}
          onLinkLibrary={fileId ? () => setLinkingLibrary(true) : undefined}
          locked={lockedReason}
          onState={(state) => screen && pickState(screen.id, state)}
        />
      )}
    </LayerActsContext.Provider>
  ) : (
    <ListState>Open a file to see its design.</ListState>
  );
  const designPanel =
    inHand && doc && screen && tree && !showingComponents ? (
      <PhonePanel
        screen={screen.name}
        shown={endShown}
        onScreen={() => setLayers(new Set())}
        layers={{
          tree,
          scope: { screen: screen.id, ...(states[screen.id] && { state: states[screen.id] }) },
          label: `Layers of ${screen.name}`,
          selected: layers,
          components: effectiveComponents(doc),
          onLayer: (layer) => setLayers(new Set([layer])),
          onApply: applyHere,
          ...(lockedReason && { locked: lockedReason }),
        }}
      >
        {drawnPanel}
      </PhonePanel>
    ) : (
      drawnPanel
    );
  // Playing is for using the design, so the stage takes the room the panel had. On a phone
  // the panel is a sheet that comes only when asked for: notes while commenting, else the
  // design panel from the title's sheet; the board keeps the window meanwhile.
  // The panel is a sheet over the board below the kit's 680 px (SidebarLayout).
  const sheet = compact && roomWidth < SHEET_BELOW;
  // Browsing the Components gallery takes the whole stage; opening a component brings the
  // design panel back beside the Workbench, except in Try mode (where TryStrip owns the right).
  const galleryWide = showingComponents && !benchId && !galleryPanel;
  const benchTry = Boolean(benchId && workbenchMode === "try");
  const endPanel =
    playing || deckOpen ? undefined : doc && versions.open ? (
      <VersionsPanel view={versions} sheet={sheet} />
    ) : doc && comments.on ? (
      comments.panel
    ) : galleryWide || benchTry ? undefined : !compact || designAsk !== undefined ? (
      designPanel
    ) : undefined;
  const panelAsk = versions.open
    ? `versions-${versionsAsk}`
    : !compact
      ? benchId && !benchTry
        ? "workbench"
        : undefined
      : comments.on
        ? comments.asked > 0
          ? `notes-${comments.asked}`
          : undefined
        : designAsk !== undefined
          ? `design-${designAsk}`
          : undefined;
  // A saved Version on the board in the file's place, at the page the file shows.
  const versionDoc = onVersion ? versions.board?.doc : undefined;
  const versionPage = versionDoc
    ? (versionDoc.pages.find((item) => item.id === page?.id) ?? versionDoc.pages[0])
    : undefined;
  const versionAssetUrl = useMemo(
    () => (versionDoc ? assetUrlOf(versionDoc) : undefined),
    [versionDoc, assetUrlOf],
  );
  // The screen a phone shows, and those before and after it.
  const boardDoc = onVersion ? versionDoc : doc;
  const shownId = screenId ?? (onVersion ? versionPage : page)?.screens[0]?.id;
  const previous = boardDoc ? stepScreen(boardDoc, shownId, -1) : undefined;
  const next = boardDoc ? stepScreen(boardDoc, shownId, 1) : undefined;
  const tryIt = {
    label: "Try it",
    icon: "run" as const,
    disabled: !doc ? "Open a file to try it" : onVersion ? BACK_FIRST : undefined,
    onSelect: () => {
      // In the hand from the screen in sight, as nothing is picked there.
      const id = inHand ? board.current?.inView() : screen?.id;
      setPlaying({ at: id ? { screen: id, state: states[id] } : undefined });
    },
  };
  const stopIt = {
    label: "Stop trying it",
    icon: "stop" as const,
    onSelect: () => setPlaying(undefined),
  };
  // On a phone the player takes the window; the way back is the dock's one act.
  const backToBoard = {
    label: "Back to the board",
    icon: "arrowLeft" as const,
    onSelect: () => setPlaying(undefined),
  };
  const undoIt = {
    label: design.canUndo ? `Undo ${lowerFirst(design.canUndo)}` : "Undo",
    icon: "undo" as const,
    disabled: onVersion ? BACK_FIRST : design.canUndo ? undefined : "Nothing to undo",
    onSelect: undo,
  };
  const showDesign = () => {
    if (comments.on) comments.toggle();
    closeVersions();
    if (showingComponents) setGalleryPanel(true);
    askDesign();
  };
  /** What can be done to a screen in the hand: its states, then what opens from it. */
  const screenGroups = (item: Screen) => [
    item.states?.length
      ? [{ id: undefined, name: "Default" }, ...item.states].map((state) => ({
          kind: "choice" as const,
          label: state.name,
          checked: states[item.id] === state.id,
          onSelect: () => pickState(item.id, state.id),
        }))
      : [],
    [
      {
        label: "Try it from here",
        icon: "run" as const,
        onSelect: () => setPlaying({ at: { screen: item.id, state: states[item.id] } }),
      },
      {
        label: "Design",
        icon: "sliders" as const,
        onSelect: () => {
          setScreenId(item.id);
          setLayers(new Set());
          showDesign();
        },
      },
      {
        label: "Inspect",
        icon: "read" as const,
        onSelect: () => {
          setScreenId(item.id);
          setLayers(new Set());
          setInspecting(true);
          showDesign();
        },
      },
      {
        kind: "submenu" as const,
        label: "Add a layer",
        icon: "add" as const,
        groups: layerGroups({
          canInsert: true,
          onInsert: (kind) => {
            // The hand adds to the screen picked, so this one is first.
            flushSync(() => {
              setScreenId(item.id);
              setLayers(new Set());
            });
            hand.insert(kind);
            showDesign();
          },
        }),
      },
    ],
  ];
  const phoneScreens = (
    shown: DesignFile,
    pictures: (id: string) => string | undefined,
    past = false,
  ) => (
    <PhoneScreens
      key={`${computerOn}:${fileId}:${past}`}
      ref={board}
      doc={shown}
      mode={mode}
      states={past ? NO_STATES : states}
      alone={alone}
      onAlone={setAlone}
      covered={endShown || Boolean(playing)}
      assetUrl={pictures}
      {...(!past && {
        pins: comments.pins,
        commenting: comments.on,
        menu: screenGroups,
      })}
    />
  );

  return (
    <div ref={room} className="screens-editor" data-hand={inHand || undefined}>
      <SidebarLayout
        sidebar={sidebar}
        width={sidebarWidthFor(roomWidth, Boolean(endPanel) && endShown)}
        endPanelWidth={endPanelWidth}
        endPanel={endPanel}
        endPanelLabel={
          versions.open
            ? "Versions"
            : comments.on
              ? "Comments"
              : inHand && inspecting
                ? "Inspect"
                : "Design"
        }
        endPanelIcon={versions.open ? "history" : comments.on ? "conversation" : "sliders"}
      >
        <FullStage>
          <div
            ref={stageRoom}
            className="screens-stage"
            data-compact={compact || undefined}
            data-playing={Boolean(playing && doc) || undefined}
          >
            <EndPanelShown onChange={setEndShown} />
            {(compact || versions.open || benchId) && (
              <PanelCue
                ask={panelAsk}
                onAway={() => {
                  // Put away with nothing picked, Versions is done; with a Version on the
                  // board, it stays there until Back to now or Restore.
                  if (versions.open) {
                    if (!onVersion) versions.close();
                  } else if (!comments.on) {
                    setDesignAsk(undefined);
                    setInspecting(false);
                  }
                }}
              />
            )}
            {fileId && design.open !== null && (
              <VersionBar
                file={fileId}
                view={versions}
                covered={endShown}
                {...(sheet && { onList: () => setVersionsAsk((n) => n + 1) })}
                onRestored={(rev) => acts.say(`Restored Version ${rev}`)}
              />
            )}
            {reviewingUpdate && libraryUpdate && fileId && doc && (
              <LibraryUpdateBar
                fileId={fileId}
                preview={libraryUpdate}
                mode={mode}
                saved={design.save.kind === "saved"}
                assetUrlOf={assetUrlOf}
                onCancel={() => setLibraryUpdate(undefined)}
                onPulled={(title, version) => {
                  setLibraryUpdate(undefined);
                  acts.say(`Updated ${title} to v${version}`);
                }}
                onGoTo={(id) => {
                  setStage("board");
                  setSelectedComponent(undefined);
                  setScreenId(id);
                  setLayers(new Set());
                  requestAnimationFrame(() => board.current?.goTo(id));
                }}
              />
            )}
            {(proposal || holdingDeck) &&
              design.open &&
              doc &&
              !onVersion &&
              !reviewingUpdate &&
              !(inHand && showingComponents) && (
                <ProposalBar
                  key={design.open.id}
                  open={design.open}
                  current={doc}
                  mode={mode}
                  saved={design.save.kind === "saved"}
                  assetUrlOf={assetUrlOf}
                  comparing={comparing}
                  onCompare={(on) => setAsked(on && proposal ? { offer: proposal.id } : undefined)}
                  picked={option?.name}
                  onPick={setPicked}
                  initialCard={asking ? params.card : asked?.card}
                  holdingDeck={holdingDeck}
                  barTaken={Boolean(playing) || (comments.on && !reviewingDeck)}
                  onHoldChange={setHoldingDeck}
                  onGoTo={(id) => {
                    setStage("board");
                    setSelectedComponent(undefined);
                    setScreenId(id);
                    setLayers(new Set());
                    requestAnimationFrame(() => board.current?.goTo(id));
                  }}
                />
              )}
            {reviewingDeck || reviewingUpdate ? null : onVersion ? (
              versionDoc && versionPage && inHand ? (
                phoneScreens(versionDoc, versionAssetUrl ?? assetUrl, true)
              ) : versionDoc && versionPage ? (
                <Board
                  key={computerOn ? `${computerOn}:version` : "version"}
                  ref={board}
                  still
                  paused={Boolean(playing)}
                  doc={versionDoc}
                  page={versionPage}
                  mode={mode}
                  assetUrl={versionAssetUrl ?? assetUrl}
                  screen={screenId}
                  selected={NO_LAYERS}
                  states={NO_STATES}
                  onScreen={nothing}
                  onLayer={nothing}
                  onPickAt={nothing}
                  onMove={nothing}
                  onApply={nothing}
                  {...(compact && {
                    single: {
                      onSwipe: (by: -1 | 1) => {
                        const to = by === 1 ? next : previous;
                        if (to) pickScreen(to);
                      },
                    },
                  })}
                />
              ) : (
                <ListState tone={versions.doc.kind === "gone" ? "danger" : "loading"}>
                  {versions.doc.kind === "gone"
                    ? "That Version isn't kept any more."
                    : versionDoc
                      ? "This Version has no screens."
                      : "Opening…"}
                </ListState>
              )
            ) : showingComponents && doc && benchId ? (
              <ComponentWorkbench
                doc={doc}
                componentId={benchId}
                {...(selectedComponent?.variant !== undefined && {
                  initialVariant: selectedComponent.variant,
                })}
                assetUrl={assetUrl}
                selectedLayer={selectedComponent?.layer}
                onSelectLayer={selectLayer}
                onBack={backToGallery}
                onModeChange={setWorkbenchMode}
                onVariantChange={setWorkbenchVariant}
              />
            ) : showingComponents && doc ? (
              <ComponentsSheet
                doc={doc}
                files={files}
                assetUrl={assetUrl}
                selectedComponent={selectedComponent?.id}
                busyUpdateKit={busyUpdateKit}
                busyDetachId={busyDetachId}
                locked={lockedReason}
                viewState={
                  sheetViewRef.current.fileId === fileId ? sheetViewRef.current.state : undefined
                }
                onViewStateChange={(next) => {
                  sheetViewRef.current = { fileId, state: next };
                }}
                onSelectComponent={(id) => setSelectedComponent(id ? { id } : undefined)}
                onOpenWorkbench={openWorkbench}
                onCreateComponent={createComponent}
                onLinkLibrary={() => setLinkingLibrary(true)}
                onReviewUpdate={(kit) => void reviewLibraryUpdate(kit)}
                onUnlinkLibrary={(kit, keep) => void unlinkLibrary(kit, keep)}
                onOpenLibrary={openLibraryFile}
                onDetachComponent={(id) => void detachComponent(id)}
                onApply={apply}
              />
            ) : !doc || !page ? (
              <ListState
                tone={
                  (fileId && design.open === undefined) ||
                  (!fileId && ownEntry?.read.state === "reading")
                    ? "loading"
                    : undefined
                }
              >
                {fileId && design.open === null
                  ? "That file isn't here any more. Pick another, or add one with +."
                  : (fileId && design.open === undefined) ||
                      (!fileId && ownEntry?.read.state === "reading")
                    ? "Opening…"
                    : "Pick a file, or add one with +."}
              </ListState>
            ) : inHand ? (
              phoneScreens(doc, assetUrl)
            ) : (
              <Board
                key={computerOn ? `${computerOn}:now` : "now"}
                ref={board}
                paused={Boolean(playing)}
                doc={doc}
                page={page}
                mode={mode}
                assetUrl={assetUrl}
                screen={screenId}
                selected={layers}
                states={states}
                onScreen={(id) => {
                  setEditing(undefined);
                  setScreenId(id);
                  setLayers(new Set());
                }}
                onLayer={(id, layer, extend) => {
                  const same = id === screenId && editingWidth === undefined;
                  setEditing(undefined);
                  setScreenId(id);
                  setLayers((current) =>
                    extend && same ? toggle(current, layer) : new Set([layer]),
                  );
                }}
                editingWidth={editingWidth}
                onPickAt={(id, layer, extend, width) => {
                  const same = id === screenId && editingWidth === width;
                  setEditing({ screen: id, width });
                  setScreenId(id);
                  setLayers((current) =>
                    !layer ? new Set() : extend && same ? toggle(current, layer) : new Set([layer]),
                  );
                }}
                onMove={(id, x, y) => apply([{ op: "screen", id, x, y }], "Move screen")}
                onApply={apply}
                onNote={acts.say}
                pins={comments.pins}
                inspect={inspecting}
                commenting={comments.on}
                {...(compact && {
                  single: {
                    onSwipe: (by: -1 | 1) => {
                      const to = by === 1 ? next : previous;
                      if (to) pickScreen(to);
                    },
                  },
                })}
              />
            )}
            {comments.composer}
            {inHand && <ActNote note={acts.note} />}
            {inHand && !playing && !reviewingDeck && !(showingComponents && !benchId) && (
              <PhoneActs
                tryIt={tryIt}
                waiting={Boolean(proposal)}
                still={!doc || onVersion || showingComponents || reviewingUpdate}
                commenting={comments.on}
                covered={endShown}
                onComment={toggleComments}
                undo={design.canUndo && !onVersion ? undoIt : undefined}
                more={
                  !summary
                    ? []
                    : [
                        ...(aloneIn ? screenGroups(aloneIn).slice(0, 1) : []),
                        modes.length > 1
                          ? modes.map((value) => ({
                              kind: "choice" as const,
                              label: modeLabel(value),
                              checked: value === mode,
                              onSelect: () => setMode(value),
                            }))
                          : [],
                        [
                          ...(design.canRedo && !onVersion
                            ? [{ label: "Redo", icon: "redo" as const, onSelect: redo }]
                            : []),
                          ...(doc && !onVersion && !showingComponents
                            ? [
                                {
                                  label: "Find and replace…",
                                  icon: "search" as const,
                                  onSelect: () => {
                                    setAlone(undefined);
                                    setFinding(true);
                                  },
                                },
                                {
                                  label: "Add a screen",
                                  icon: "add" as const,
                                  onSelect: () => {
                                    const near = board.current?.inView();
                                    setAlone(undefined);
                                    addScreen(near && pageOf(doc, near)?.id);
                                  },
                                },
                              ]
                            : []),
                          {
                            label: "Design",
                            icon: "sliders" as const,
                            onSelect: () => {
                              setScreenId(undefined);
                              setLayers(new Set());
                              showDesign();
                            },
                          },
                          ...(showingComponents
                            ? []
                            : [
                                {
                                  label: "Components",
                                  icon: "squareMenu" as const,
                                  onSelect: showComponents,
                                },
                              ]),
                        ],
                        ...fileGroups(summary, true, (act) => fileAct.current?.(act)),
                      ]
                }
              />
            )}
            {!inHand && (
              <EditorDocks
                compact={compact}
                finger={finger}
                sheet={sheet}
                hasDoc={Boolean(doc)}
                comparing={reviewingDeck || reviewingUpdate || showingComponents}
                playing={Boolean(playing)}
                onVersion={onVersion}
                narrow={stageWidth < NARROW_STAGE}
                modes={modes}
                mode={mode}
                onMode={setMode}
                canInsert={Boolean(page?.screens.length)}
                onAddScreen={() => addScreen()}
                onInsert={(kind) => hand.insert(kind)}
                commenting={comments.on}
                hasOpenNotes={comments.hasOpen}
                openNotesCount={comments.openCount}
                onShowNotes={comments.showList}
                onComment={toggleComments}
                inspecting={inspecting}
                onInspect={toggleInspect}
                onZoom={(factor) => board.current?.zoomBy(factor)}
                onFit={() => board.current?.fit()}
                tryIt={tryIt}
                backToBoard={backToBoard}
                onPrevious={previous && (() => pickScreen(previous))}
                onNext={next && (() => pickScreen(next))}
              />
            )}
            {playing && doc && (
              <Player
                key={`${computerOn ?? ""}:${fileId ?? ""}`}
                file={doc}
                at={playing.at}
                mode={mode}
                assetUrl={assetUrl}
                variant="window"
                onStop={() => setPlaying(undefined)}
                comment={{
                  key: comments.api.key,
                  notes: comments.api.notes,
                  onPin: async (note) => {
                    const done = await comments.api.pin({
                      ...note,
                      version: design.rev,
                      from: "play",
                    });
                    return "problem" in done ? done.problem : undefined;
                  },
                }}
                onEdit={apply}
              />
            )}
            {!inHand && (
              <EditorLead
                note={acts.note}
                compact={compact}
                hasDoc={Boolean(doc)}
                playing={Boolean(playing)}
                onVersion={onVersion}
                backFirst={BACK_FIRST}
                tryIt={tryIt}
                stopIt={stopIt}
                backToBoard={backToBoard}
                undoIt={undoIt}
                canRedo={design.canRedo}
                onRedo={redo}
                onShowDesign={showDesign}
                inspecting={inspecting}
                onToggleInspect={toggleInspect}
                onFind={() => setFinding(true)}
                modes={modes}
                mode={mode}
                onMode={setMode}
              />
            )}
            {finding && doc && !playing && !onVersion && !showingComponents && (
              <FindBar doc={doc} onGo={goToUse} onApply={apply} onClose={() => setFinding(false)} />
            )}
            {linkingLibrary && fileId && doc && !ownAway && !onVersion && (
              <LinkLibraryDialog
                fileId={fileId}
                rev={design.rev}
                doc={doc}
                files={files}
                saved={design.save.kind === "saved"}
                onCancel={() => setLinkingLibrary(false)}
                onLinked={(title, kit, version) => {
                  setLinkingLibrary(false);
                  acts.say(`Linked ${title} (v${version}) as ${kit}`);
                }}
              />
            )}
            <EditorNotice
              save={design.save}
              away={ownAway}
              notice={notice}
              onResolve={design.resolve}
              onReload={design.reload}
              onDismiss={() => setNotice(undefined)}
            />
          </div>
        </FullStage>
      </SidebarLayout>
    </div>
  );
}

const EMPTY_FILES: readonly FileSummary[] = [];

/** Below this window width the end panel is a sheet over the board (the kit's SidebarLayout:
 * a main area of 360 beside a panel of 320). */
const SHEET_BELOW = 680;
/** Why the file's acts wait while a saved Version is on the board. */
const BACK_FIRST = "Go back to now first";
/** Why the sidebar's writes wait while this computer isn't reached. */
const AWAY_LOCKED = "Can't reach this computer now";
/** The sidebar's writes while a past Version is on the board: refused, saying why. */
const refuseOnVersion = (): string => BACK_FIRST;
const refuseWhenAway = (): string => AWAY_LOCKED;
const NO_LAYERS: ReadonlySet<string> = new Set();
const NO_STATES: Readonly<Record<string, string>> = {};
/** A still board's acts: it offers none. */
const nothing = () => undefined;

function toggle(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
