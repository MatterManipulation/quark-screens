// Where each control leads: curves from the pressed layer (or the screen, for
// timers and events) to its destination on the same page.
import { useEffect, useMemo, useState } from "react";
import { screenById } from "../../src/model/edit.js";
import { linksAt } from "../../src/model/routes.js";
import type { DesignFile, Link, Page } from "../../src/model/types.js";

export type ArrowPath = {
  key: string;
  d: string;
  label: string;
  lx: number;
  ly: number;
  align: "start" | "end";
  kind: "press" | "auto" | "failure";
  away?: string;
};

function labelOf(doc: DesignFile, link: Link): string {
  if (link.label) return link.label;
  if (link.on === "after") return `After ${Math.round((link.after ?? 0) / 100) / 10} s`;
  if (link.on === "event") return link.event ?? "Event";
  if (link.to === null) return "Finish";
  if (link.to === "back") return "Back";
  const to = link.to;
  const target = screenById(doc, to.screen);
  const state = to.state ? target?.states?.find((item) => item.id === to.state)?.name : undefined;
  return state ?? target?.name ?? "";
}

/** Stagger labels on the same edge so two pills never pile on top of each other. */
export function spreadLabels(items: ArrowPath[], minGap: number): ArrowPath[] {
  const buckets = new Map<string, ArrowPath[]>();
  for (const item of items) {
    if (!item.label) continue;
    const key = `${item.align}:${Math.round(item.lx / 40)}`;
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  const adjusted = new Map<ArrowPath, number>();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.ly - b.ly);
    let last = -Infinity;
    for (const item of list) {
      const y = Math.max(item.ly, last + minGap);
      adjusted.set(item, y);
      last = y;
    }
  }
  return items.map((item) => {
    const y = adjusted.get(item);
    return y === undefined ? item : { ...item, ly: y };
  });
}

type LayerAnchor = {
  readonly left: number;
  readonly right: number;
  readonly cy: number;
};

const anchorKey = (screen: string, layer: string) => `${screen}\0${layer}`;

function sameAnchors(
  a: ReadonlyMap<string, LayerAnchor>,
  b: ReadonlyMap<string, LayerAnchor>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    const other = b.get(key);
    if (!other || other.left !== value.left || other.right !== value.right || other.cy !== value.cy)
      return false;
  }
  return true;
}

/** Measures each link's source layer once in design pixels relative to its frame, then derives
 * curves, loop arcs, zoom-scaled gutters and staggered labels without touching the DOM. */
export function useArrowPaths({
  doc,
  page,
  frames,
  zoom,
  states,
  moved,
  active,
  mode,
  enabled = true,
}: {
  doc: DesignFile;
  page: Page;
  frames: ReadonlyMap<string, HTMLDivElement>;
  zoom: number;
  states: Readonly<Record<string, string>>;
  /** The mode the board draws in: a mode can size the layer an arrow starts from. */
  mode: string;
  moved?: { id: string; x: number; y: number };
  /** Only the chosen screen's outgoing links carry words, outside its frame, never overlapping. */
  active?: string;
  enabled?: boolean;
}): readonly ArrowPath[] {
  const [anchors, setAnchors] = useState<ReadonlyMap<string, LayerAnchor>>(() => new Map());

  // The links that apply to the state each screen shows: a state's own link replaces Default's.
  // Resolved once per design/state change and shared by both measuring and path derivation.
  const shownLinks = useMemo(() => {
    if (!enabled) return [];
    const all = doc.links;
    if (!all?.length) return [];
    const linked = new Set(all.map((link) => link.from.screen));
    return page.screens.flatMap((screen) =>
      linked.has(screen.id) ? linksAt(doc, { screen: screen.id, state: states[screen.id] }) : [],
    );
  }, [doc, page, states, enabled]);

  // Measured after the commit: the board's frames re-register their elements in its layout
  // phase, after this component's layout effects would run.
  useEffect(() => {
    void mode;
    if (!enabled) return;
    const next = new Map<string, LayerAnchor>();
    const arts = new Map<
      string,
      { frame: HTMLDivElement; artRect: DOMRect; scale: number } | null
    >();
    for (const link of shownLinks) {
      if (!link.from.layer || link.to === null || link.to === "back") continue;
      const screenId = link.from.screen;
      const key = anchorKey(screenId, link.from.layer);
      if (next.has(key)) continue;
      let screenArt = arts.get(screenId);
      if (screenArt === undefined) {
        const frame = frames.get(screenId);
        const art = frame?.querySelector<HTMLElement>(".screens-art");
        if (frame && art) {
          const artRect = art.getBoundingClientRect();
          screenArt = { frame, artRect, scale: artRect.width / art.offsetWidth || 1 };
        } else {
          screenArt = null;
        }
        arts.set(screenId, screenArt);
      }
      if (!screenArt) continue;
      const el = screenArt.frame.querySelector(`[data-layer="${CSS.escape(link.from.layer)}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      next.set(key, {
        left: (r.left - screenArt.artRect.x) / screenArt.scale,
        right: (r.right - screenArt.artRect.x) / screenArt.scale,
        cy: (r.top + r.height / 2 - screenArt.artRect.y) / screenArt.scale,
      });
    }
    setAnchors((prev) => (sameAnchors(prev, next) ? prev : next));
  }, [shownLinks, frames, enabled, mode]);

  return useMemo(() => {
    if (!enabled) return [];
    const onPage = new Map(
      page.screens.map((screen) => [
        screen.id,
        moved?.id === screen.id ? { ...screen, x: moved.x, y: moved.y } : screen,
      ]),
    );
    const next: ArrowPath[] = [];
    const loops = new Map<
      string,
      {
        from: { id: string; x: number; y: number; w: number };
        sx: number;
        sy: number;
        kind: ArrowPath["kind"];
        labels: string[];
        key: string;
      }
    >();
    const all = doc.links ?? [];
    const gutter = 12 / zoom;
    for (const link of shownLinks) {
      const index = all.indexOf(link);
      const from = onPage.get(link.from.screen);
      if (!from) continue;
      const to = link.to;
      if (to === null || to === "back") continue;
      const target = onPage.get(to.screen);
      const isSelf = target?.id === from.id;
      const forward = !target || isSelf ? true : target.x >= from.x;

      let sx = forward ? from.x + from.w : from.x;
      let sy = from.y + 60;
      if (link.from.layer) {
        const box = anchors.get(anchorKey(from.id, link.from.layer));
        if (!box) continue;
        sx = from.x + (forward ? box.right : box.left);
        sy = from.y + box.cy;
      }
      const kind: ArrowPath["kind"] =
        link.kind === "failure"
          ? "failure"
          : link.on === "after" || link.on === "event"
            ? "auto"
            : "press";
      const showLabel = link.from.screen === active;
      const rawLabel = showLabel ? labelOf(doc, link) : "";

      if (!target) {
        const elsewhere = doc.pages.find((p) => p.screens.some((s) => s.id === to.screen));
        const edgeX = from.x + from.w;
        next.push({
          key: `${index}`,
          d: `M${sx} ${sy} L${edgeX + 28} ${sy}`,
          label: rawLabel && `${rawLabel} → ${elsewhere?.name ?? ""}`,
          lx: edgeX + 28 + gutter,
          ly: sy,
          align: "start",
          kind,
          away: elsewhere?.name,
        });
        continue;
      }
      if (isSelf) {
        // Collapse all self-loops on a screen into one arc and one clean pill above its top-right.
        const existing = loops.get(from.id);
        if (existing) {
          if (kind === "failure") existing.kind = "failure";
          else if (kind === "press" && existing.kind === "auto") existing.kind = "press";
          if (rawLabel && !existing.labels.includes(rawLabel)) existing.labels.push(rawLabel);
        } else {
          loops.set(from.id, {
            from,
            sx: from.x + from.w,
            sy: from.y + 52,
            kind,
            labels: rawLabel ? [rawLabel] : [],
            key: `loop-${from.id}`,
          });
        }
        continue;
      }
      const ex = forward ? target.x : target.x + target.w;
      const ey = target.y + 24;
      const bend = Math.max(60, Math.abs(ex - sx) * 0.45);
      const c1 = forward ? sx + bend : sx - bend;
      const c2 = forward ? ex - bend : ex + bend;
      // Place labels strictly outside the source screen's frame so they never cover the design.
      const lx = forward ? from.x + from.w + gutter : from.x - gutter;
      next.push({
        key: `${index}`,
        d: `M${sx} ${sy} C${c1} ${sy} ${c2} ${ey} ${ex} ${ey}`,
        label: rawLabel,
        lx,
        ly: sy,
        align: forward ? "start" : "end",
        kind,
      });
    }
    for (const loop of loops.values()) {
      const x = loop.from.x + loop.from.w - 40;
      const y = loop.from.y - 8;
      const label =
        loop.labels.length === 0
          ? ""
          : loop.labels.length === 1
            ? (loop.labels[0] ?? "")
            : `${loop.labels[0]} +${loop.labels.length - 1}`;
      next.push({
        key: loop.key,
        d: `M${loop.sx} ${loop.sy} C${loop.sx + 48} ${loop.sy} ${x + 56} ${y - 48} ${x} ${y}`,
        label,
        // Right-aligned to the screen's right edge, clear above its caption, so it never
        // overlaps other loops or clips under the right panel.
        lx: loop.from.x + loop.from.w,
        ly: y - 34 / zoom,
        align: "end",
        kind: loop.kind,
      });
    }
    return spreadLabels(next, 26 / zoom);
  }, [anchors, doc, page, shownLinks, moved, active, zoom, enabled]);
}

export function Arrows({
  paths,
  zoom,
  part,
}: {
  paths: readonly ArrowPath[];
  zoom: number;
  /** Lines go under the frames, labels over them: the board draws this twice. */
  part: "lines" | "labels";
}) {
  if (!paths.length) return null;
  const stroke = Math.max(1, 1.5 / zoom);
  return (
    <svg
      className="screens-arrows"
      data-part={part}
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
      {part === "lines" && (
        <defs>
          <marker
            id="screens-arrowhead"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path
              d="M1 1 L9 5 L1 9"
              fill="none"
              stroke="context-stroke"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        </defs>
      )}
      {paths.map((path) => (
        <g key={path.key} className={`screens-arrow ${path.kind}`}>
          {part === "lines" && (
            <path
              d={path.d}
              strokeWidth={stroke}
              markerEnd={path.away ? undefined : "url(#screens-arrowhead)"}
              strokeDasharray={path.kind === "auto" ? `${4 * stroke} ${4 * stroke}` : undefined}
            />
          )}
          {part === "labels" && path.label && (
            <foreignObject
              x={path.align === "end" ? path.lx - 240 : path.lx}
              y={path.ly - 14}
              width={240}
              height={28}
              style={{ overflow: "visible" }}
            >
              <div
                className="screens-arrow-label"
                data-align={path.align}
                style={{ transform: `scale(${1 / zoom})` }}
              >
                <span>{path.label}</span>
              </div>
            </foreignObject>
          )}
        </g>
      ))}
    </svg>
  );
}
