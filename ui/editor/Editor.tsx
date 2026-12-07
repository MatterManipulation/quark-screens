import {
  type PlaceProps,
  useCommand,
  useComputer,
  useEverywhere,
  useNavigate,
  useWindowName,
} from "@matter/sdk/window";
import { ListState, SidebarLayout, useCompact, useFinger, useWindowKeys } from "@matter/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { screenById } from "../../src/model/edit.js";
import { assetUrlIn } from "../../src/model/files.js";
import { starterPaint } from "../../src/model/paint.js";
import type { Step } from "../../src/model/routes.js";
import { stateTree } from "../../src/model/states.js";
import { makeResolver } from "../../src/model/tokens.js";
import type { DesignFile, Node, Screen } from "../../src/model/types.js";
import type { Use } from "../../src/model/uses.js";
import { atWidth, editingAt, opsAt, widthLabel } from "../../src/model/widths.js";
import { commands, type FileSummary, Library } from "../../src/service.js";
import { pickedOption } from "../held/choices.js";
import { Player } from "../play/Player.js";
import type { views } from "../views.js";
import { actWords, lowerFirst, useActNote } from "./ActNote.js";
import { Board, type BoardHandle } from "./Board.js";
import { showsCompare } from "./board-mode.js";
import { LayerActsContext, useLayerActs } from "./clipboard/useLayerActs.js";
import { useBoardComments } from "./comments/useBoardComments.js";
import { EditorDocks, EditorLead, EditorNotice } from "./EditorDialogs.js";
import { FindBar } from "./FindBar.js";
import { keyNudge } from "./hand.js";
import { Inspector } from "./Inspector.js";
import { Library as LibraryList } from "./Library.js";
import { keyIsTheTarget, layerStep } from "./layer-steps.js";
import { endPanelWidth, NARROW_STAGE, sidebarWidthFor, stepScreen, useWidth } from "./narrow.js";
import { EndPanelShown, PanelCue } from "./PanelCue.js";
import { ProposalBar } from "./Proposal.js";
import { useDesign } from "./useDesign.js";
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
  const doc = design.doc;
  // A phone (or any compact page): one screen at a time, Matter's dock, panels as sheets.
  const compact = useCompact();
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
  useWindowName(summary?.title);

  const [screenId, setScreenId] = useState<string | undefined>(target.screen);
  // Opened again at a screen (a gluon, a note): the open window goes to it. On opening, the
  // first screen state above has it, and the board fits the page.
  const openedAt = useRef(target.screen);
  useEffect(() => {
    if (!target.screen || openedAt.current === target.screen) return;
    openedAt.current = target.screen;
    setScreenId(target.screen);
    setLayers(new Set());
    const id = target.screen;
    requestAnimationFrame(() => board.current?.goTo(id));
  }, [target.screen]);
  const [layers, setLayers] = useState<ReadonlySet<string>>(new Set());
  const [states, setStates] = useState<Record<string, string>>(
    target.screen && target.state ? { [target.screen]: target.state } : {},
  );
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

  const assetUrl = useCallback(
    (id: string) => (doc ? assetUrlIn(doc, assets, (path) => client.fileUrl(path))(id) : undefined),
    [doc, assets, client],
  );
  /** Pictures of another document (a proposal's side in Compare), from that document. */
  const assetUrlOf = useCallback(
    (other: DesignFile) => assetUrlIn(other, assets, (path) => client.fileUrl(path)),
    [assets, client],
  );

  const pickScreen = useCallback((item: Screen) => {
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
  /** Edits from the inspector and keys: at the breakpoint being edited, if any. */
  const applyHere = useCallback(
    (ops: Parameters<typeof design.apply>[0], label: string, join?: string) =>
      apply(at ? opsAt(ops, at) : ops, label, join),
    [apply, at],
  );

  const goToUse = (use: Use) => {
    if (!use.screen) return;
    const id = use.screen;
    setEditing(undefined);
    setScreenId(id);
    setStates((current) => {
      const { [id]: _old, ...rest } = current;
      return use.state ? { ...rest, [id]: use.state } : rest;
    });
    setLayers(new Set([use.layer]));
    requestAnimationFrame(() => board.current?.goTo(id));
  };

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
      navigate("main", { at: screen ? `${id}/${screen}` : id });
    },
    [computerOn, navigate],
  );
  // Versions beside the work: a saved Version picked there shows on the board, read only.
  const versions = useVersionView(fileId, doc ? { rev: design.rev, doc } : undefined);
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
    setComparing(false);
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
    const ground = doc.tokens.set["color.ground"]
      ? "{color.ground}"
      : doc.tokens.set["color.window"]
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
              pad: doc.tokens.set["space.6"] ? "{space.6}" : 24,
              gap: doc.tokens.set["space.4"] ? "{space.4}" : 16,
              fill: ground,
              children: [],
            },
          },
        ],
        "Add screen",
      )
    ) {
      setScreenId(id);
      setLayers(new Set());
      requestAnimationFrame(() => board.current?.goTo(id));
    }
  };

  // Find and replace is a window command, so Matter's Shortcuts bind its keys.
  useCommand(commands.find, () => {
    if (!doc || playing || onVersion) return;
    if (finding) document.querySelector<HTMLInputElement>(".screens-find input")?.focus();
    else setFinding(true);
  });

  useWindowKeys((event) => {
    if (playing) return;
    const mod = event.metaKey || event.ctrlKey;
    // Keys and chords typed in a field are the text's, never the layers'.
    if (keyIsTheTarget(event.target, event.key)) return;
    // Escape closes Versions; while a Version is on the board, no key reaches the file.
    if (versions.onKey(event)) return;
    if (doc && !comments.on && !mod && !event.altKey && event.key.toLowerCase() === "c")
      setInspecting(false);
    if (doc && comments.onKey(event)) return;
    // Inspect only reads: the hand's copy, paste and wrap wait for it to end.
    if (!inspecting && hand.onKey(event)) return;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
    } else if ((event.key === "Delete" || event.key === "Backspace") && screen && layers.size) {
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
            makeResolver(doc.tokens, screen.mode ?? mode).value,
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
      else if (layers.size) setLayers(new Set());
      else setScreenId(undefined);
    }
  });

  const proposal = design.open?.proposals[0];
  const [comparingNow, setComparing] = useState(false);
  const comparing = showsCompare(comparingNow, proposal !== undefined, onVersion);
  // The agent's options: the one the person picked.
  const [picked, setPicked] = useState<string | undefined>();
  const option = pickedOption(proposal, picked);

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
    setComparing(false);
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
        setEditing(undefined);
        setScreenId(id);
        setLayers(new Set());
        requestAnimationFrame(() => board.current?.goTo(id));
      }}
      client={client}
    />
  );

  const designPanel = doc ? (
    // The layer menu's hand acts; Inspect only reads, so it offers none.
    <LayerActsContext.Provider value={inspecting ? undefined : hand}>
      <Inspector
        key={computerOn ?? "here"}
        doc={doc}
        screen={screen}
        state={screen ? states[screen.id] : undefined}
        tree={shownTree}
        layers={layers}
        mode={mode}
        pictures={{ client, dir: assets }}
        onApply={applyHere}
        width={
          screen && editingWidth && doc
            ? {
                label: widthLabel(doc, editingWidth),
                ...(at && { at }),
                onBase: () => setEditing(undefined),
              }
            : undefined
        }
        {...(inspecting && { inspect: { width: editingWidth } })}
        onState={(state) =>
          screen &&
          setStates((current) => {
            const { [screen.id]: _old, ...rest } = current;
            return state ? { ...rest, [screen.id]: state } : rest;
          })
        }
      />
    </LayerActsContext.Provider>
  ) : (
    <ListState>Open a file to see its design.</ListState>
  );
  // Playing is for using the design, so the stage takes the room the panel had. On a phone
  // the panel is a sheet that comes only when asked for: notes while commenting, else the
  // design panel from the title's sheet; the board keeps the window meanwhile.
  // The panel is a sheet over the board below the kit's 680 px (SidebarLayout).
  const sheet = compact && roomWidth < SHEET_BELOW;
  const endPanel = playing ? undefined : doc && versions.open ? (
    <VersionsPanel view={versions} sheet={sheet} />
  ) : doc && comments.on ? (
    comments.panel
  ) : !compact || designAsk !== undefined ? (
    designPanel
  ) : undefined;
  const panelAsk = versions.open
    ? `versions-${versionsAsk}`
    : !compact
      ? undefined
      : comments.on
        ? comments.asked > 0
          ? `notes-${comments.asked}`
          : undefined
        : designAsk !== undefined
          ? `design-${designAsk}`
          : undefined;
  // A saved Version on the board in the file's place, at the page the file shows.
  const versionDoc = onVersion && versions.doc.kind === "ready" ? versions.doc.doc : undefined;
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
    onSelect: () =>
      setPlaying({
        at: screen ? { screen: screen.id, state: states[screen.id] } : undefined,
      }),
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

  return (
    <div ref={room} className="screens-editor">
      <SidebarLayout
        sidebar={sidebar}
        width={sidebarWidthFor(roomWidth, Boolean(endPanel) && endShown)}
        endPanelWidth={endPanelWidth}
        endPanel={endPanel}
        endPanelLabel={versions.open ? "Versions" : comments.on ? "Comments" : "Design"}
      >
        <div ref={stageRoom} className="screens-stage" data-compact={compact || undefined}>
          <EndPanelShown onChange={setEndShown} />
          {(compact || versions.open) && (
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
              {...(sheet && { onList: () => setVersionsAsk((n) => n + 1) })}
              onRestored={(rev) => acts.say(`Restored Version ${rev}`)}
            />
          )}
          {proposal && design.open && doc && !onVersion && (
            <ProposalBar
              open={design.open}
              current={doc}
              mode={mode}
              saved={design.save.kind === "saved"}
              assetUrlOf={assetUrlOf}
              comparing={comparing}
              onCompare={setComparing}
              picked={option?.name}
              onPick={setPicked}
              onGoTo={(id) => {
                setScreenId(id);
                setLayers(new Set());
                requestAnimationFrame(() => board.current?.goTo(id));
              }}
            />
          )}
          {comparing ? null : onVersion ? (
            versionDoc && versionPage ? (
              <Board
                key={computerOn ? `${computerOn}:version` : "version"}
                ref={board}
                still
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
          ) : (
            <Board
              key={computerOn ? `${computerOn}:now` : "now"}
              ref={board}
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
          <EditorDocks
            compact={compact}
            finger={finger}
            sheet={sheet}
            hasDoc={Boolean(doc)}
            comparing={comparing}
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
            onShowDesign={() => {
              if (comments.on) comments.toggle();
              closeVersions();
              askDesign();
            }}
            inspecting={inspecting}
            onToggleInspect={toggleInspect}
            onFind={() => setFinding(true)}
            modes={modes}
            mode={mode}
            onMode={setMode}
          />
          {finding && doc && !playing && !onVersion && (
            <FindBar doc={doc} onGo={goToUse} onApply={apply} onClose={() => setFinding(false)} />
          )}
          <EditorNotice
            save={design.save}
            notice={notice}
            onResolve={design.resolve}
            onReload={design.reload}
            onDismiss={() => setNotice(undefined)}
          />
        </div>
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
