// Where each control leads: curves from the pressed layer (or the screen, for
// timers and events) to its destination on the same page.
import { useEffect, useState } from "react";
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

export function Arrows({
  doc,
  page,
  frames,
  zoom,
  states,
  moved,
  active,
  part,
}: {
  doc: DesignFile;
  page: Page;
  frames: ReadonlyMap<string, HTMLDivElement>;
  zoom: number;
  states: Readonly<Record<string, string>>;
  moved?: { id: string; x: number; y: number };
  /** Only the chosen screen's outgoing links carry words, outside its frame, never overlapping. */
  active?: string;
  /** Lines go under the frames, labels over them: the board draws this twice. */
  part: "lines" | "labels";
}) {
  const [paths, setPaths] = useState<ArrowPath[]>([]);
  // Measured after the commit: the board's frames re-register their elements in its layout
  // phase, after this component's layout effects would run.
  useEffect(() => {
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
    // The links that apply to the state each screen shows: a state's own link replaces Default's.
    const shownLinks = [...onPage.values()].flatMap((screen) =>
      linksAt(doc, { screen: screen.id, state: states[screen.id] }),
    );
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
        const frame = frames.get(from.id);
        const art = frame?.querySelector<HTMLElement>(".screens-art");
        const el = frame?.querySelector(`[data-layer="${CSS.escape(link.from.layer)}"]`);
        if (!art || !el) continue;
        const a = art.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const scale = a.width / art.offsetWidth || 1;
        sx = from.x + ((forward ? r.right : r.left) - a.x) / scale;
        sy = from.y + (r.top + r.height / 2 - a.y) / scale;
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
    setPaths(spreadLabels(next, 26 / zoom));
  }, [doc, page, frames, states, moved, active, zoom]);
  if (!paths.length) return null;
  const stroke = Math.max(1, 1.5 / zoom);
  return (
    <svg
      className="screens-arrows"
      data-part={part}
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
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
