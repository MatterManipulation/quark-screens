import { type MadeIds, withIds } from "./auto-ids.js";
import { copiedLinks } from "./copy-links.js";
import { fail, pageOf, replaceScreen, screenById } from "./edit.js";
import { blankRoot, mergeRefs, nextPosition, notesAfterPins, rootWithId } from "./edit-parts.js";
import { keepUnseen, unfold } from "./folded.js";
import type { Op } from "./op-types.js";
import { pruneDelta } from "./states.js";
import type { DesignFile, Destination, Node, Screen } from "./types.js";
import { dropUnder } from "./under.js";
import { idPattern } from "./validate.js";

type ScreenOp = Extract<Op, { readonly op: "screen" }>;
type RemoveScreenOp = Extract<Op, { readonly op: "remove_screen" }>;

export interface ScreenOpEnv {
  readonly needScreen: (id: string) => Screen;
  readonly touch: (screen: string, state?: string) => void;
  readonly notes: string[];
  readonly made: MadeIds;
  readonly stateOnlyIds: (screen: Screen) => Set<string>;
  /** Who sends the batch: an agent's root may not drop what it was shown folded. */
  readonly by?: "person" | "agent";
}

export function applyScreenOp(file: DesignFile, op: ScreenOp, env: ScreenOpEnv): DesignFile {
  if (!idPattern.test(op.id)) fail("screen", "id: use letters, digits, - or _.");
  const existing = screenById(file, op.id);
  if (!existing) {
    const pageId = op.page ?? file.pages[0]?.id;
    const page =
      file.pages.find((item) => item.id === pageId) ??
      fail("screen", `page: ${String(op.page)} isn't in the file.`);
    const source = op.from === undefined ? undefined : env.needScreen(op.from);
    const root =
      op.root !== undefined
        ? (withIds(unfold(rootWithId(op.root), blankRoot(), `screens/${op.id}`), new Set(), {
            ids: env.made,
            screen: op.id,
          }) as Node)
        : (source?.root ?? blankRoot());
    const spot = nextPosition(page);
    const screen: Screen = {
      id: op.id,
      name: op.name ?? source?.name ?? op.id,
      w: op.w ?? source?.w ?? 390,
      h: op.h ?? source?.h ?? 844,
      x: op.x ?? spot.x,
      y: op.y ?? spot.y,
      root,
      ...(source?.states && op.root === undefined && { states: source.states }),
      ...(typeof op.mode === "string" && { mode: op.mode }),
      ...(op.ends === true && { ends: true as const }),
      ...(typeof op.ref === "string" && { ref: op.ref }),
      ...(op.refs && { refs: mergeRefs(undefined, op.refs) }),
      ...(op.refNotes && { refNotes: mergeRefs(undefined, op.refNotes) }),
      ...((op.under === undefined ? source?.under : op.under) && {
        under: (op.under ?? source?.under) as Destination,
      }),
      ...(op.widths && { widths: op.widths }),
      ...(op.insets && { insets: op.insets }),
    };
    env.touch(op.id);
    const copied = source
      ? copiedLinks(file, source, screen, (layer) => env.made.has(`${op.id}/${layer}`))
      : [];
    if (copied.length)
      env.notes.push(
        `Copied ${copied.length === 1 ? "1 link" : `${copied.length} links`} from ${source?.name}.`,
      );
    return {
      ...file,
      pages: file.pages.map((item) =>
        item.id === page.id ? { ...item, screens: [...item.screens, screen] } : item,
      ),
      ...(copied.length && { links: [...(file.links ?? []), ...copied] }),
    };
  }
  let next = file;
  const from = pageOf(file, op.id);
  if (op.page !== undefined && from && op.page !== from.id) {
    const target =
      file.pages.find((item) => item.id === op.page) ??
      fail("screen", `page: ${op.page} isn't in the file.`);
    const moved = existing;
    next = {
      ...file,
      pages: file.pages.map((item) =>
        item.id === from.id
          ? { ...item, screens: item.screens.filter((screen) => screen.id !== op.id) }
          : item.id === target.id
            ? { ...item, screens: [...item.screens, moved] }
            : item,
      ),
    };
    env.notes.push(`Moved ${existing.name} to ${target.name}.`);
  }
  env.touch(op.id);
  return replaceScreen(next, op.id, (screen) => {
    let root = screen.root;
    let states = screen.states;
    if (op.root !== undefined) {
      // Clear of layers only a state added, which keep their place in that state.
      const where = `screens/${op.id}`;
      // A folded layer sent back is put back as stored before IDs are made for the rest.
      root = withIds(unfold(rootWithId(op.root), screen.root, where), env.stateOnlyIds(screen), {
        ids: env.made,
        screen: op.id,
      }) as Node;
      if (env.by === "agent") keepUnseen(screen.root, root, where);
      // Untouched layers keep their IDs; state changes for removed layers are dropped.
      states = screen.states?.map((state) => ({
        ...state,
        delta: pruneDelta(root, state.delta),
      }));
      for (const state of screen.states ?? []) env.touch(op.id, state.id);
    }
    const {
      mode: _m,
      ref: _r,
      refs: _rs,
      refNotes: _rn,
      ends: _e,
      ready: _ready,
      widths: _w,
      insets: _i,
      under: _u,
      ...rest
    } = screen;
    const widths = op.widths === undefined ? screen.widths : (op.widths ?? undefined);
    const insets = op.insets === undefined ? screen.insets : (op.insets ?? undefined);
    const under = op.under === undefined ? screen.under : (op.under ?? undefined);
    const refs = op.refs ? mergeRefs(screen.refs, op.refs) : screen.refs;
    const declared = notesAfterPins(screen, screen.refNotes, op);
    const refNotes = declared.notes;
    if (declared.dropped.length)
      env.notes.push(
        `Cleared what was declared about the replaced ${declared.dropped.join(", ")}.`,
      );
    return {
      ...rest,
      root,
      ...(states && { states }),
      ...(op.name !== undefined && { name: op.name }),
      ...(op.w !== undefined && { w: op.w }),
      ...(op.h !== undefined && { h: op.h }),
      ...(op.x !== undefined && { x: op.x }),
      ...(op.y !== undefined && { y: op.y }),
      ...((op.mode === undefined ? screen.mode : (op.mode ?? undefined)) !== undefined && {
        mode: (op.mode === undefined ? screen.mode : op.mode) as string,
      }),
      ...((op.ref === undefined ? screen.ref : (op.ref ?? undefined)) !== undefined && {
        ref: (op.ref === undefined ? screen.ref : op.ref) as string,
      }),
      ...(refs && Object.keys(refs).length > 0 && { refs }),
      ...(refNotes && Object.keys(refNotes).length > 0 && { refNotes }),
      ...(under && { under }),
      ...((op.ends === undefined ? screen.ends : op.ends || undefined) && {
        ends: true as const,
      }),
      ...((op.ready === undefined ? screen.ready : op.ready || undefined) && {
        ready: true as const,
      }),
      ...(widths && widths.length > 0 && { widths }),
      ...(insets && { insets }),
    };
  });
}

export function applyRemoveScreenOp(
  file: DesignFile,
  op: RemoveScreenOp,
  env: Pick<ScreenOpEnv, "needScreen" | "notes">,
): DesignFile {
  const screen = env.needScreen(op.id);
  const links = file.links?.filter(
    (link) =>
      link.from.screen !== op.id && !(typeof link.to === "object" && link.to?.screen === op.id),
  );
  const dropped = (file.links?.length ?? 0) - (links?.length ?? 0);
  if (dropped)
    env.notes.push(`Removed ${dropped} link${dropped === 1 ? "" : "s"} to or from ${screen.name}.`);
  if (file.start?.screen === op.id)
    env.notes.push(`Cleared start: it was ${screen.name}. Set a new one with op "start".`);
  const { start: _s, ...rest } = file;
  const kept = dropUnder(file, (under) => under.screen === op.id);
  if (kept.cleared.length)
    env.notes.push(`${kept.cleared.join(", ")} no longer drawn over ${screen.name}.`);
  return {
    ...(file.start?.screen === op.id ? rest : file),
    ...(links && { links }),
    pages: kept.file.pages.map((page) => ({
      ...page,
      screens: page.screens.filter((item) => item.id !== op.id),
    })),
  };
}
