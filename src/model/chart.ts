// Deterministic pure-SVG chart geometry builder shared by live Art, `look`, stills,
// and exported React packets. Uses monotone cubic Hermite splines (no overshoot) and
// scoped gradient IDs so multiple charts never collide.
import type { Resolver } from "./tokens.js";
import type { ChartSeries, Node } from "./types.js";

export type ChartKind = "line" | "area" | "bar" | "donut" | "sparkline";
export type ChartCurve = "smooth" | "linear" | "step";

export type ResolvedSeries = {
  readonly name?: string;
  readonly values: readonly number[];
  readonly color: string;
  readonly explicitColor?: boolean;
};

export type BuiltChart = {
  readonly kind: ChartKind;
  readonly slots: number;
  readonly viewBox: string;
  readonly preserveAspectRatio: string;
  readonly markup: string;
  readonly labels: readonly string[];
  readonly labelColor: string;
};

const fallbackPalette = ["#2f5bea", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#0284c7"] as const;

const defaultValues = [24, 38, 31, 48, 42, 64] as const;

function resolveColor(resolve: Resolver, value: unknown, fallback: string): string {
  const resolved = resolve.value(value);
  return typeof resolved === "string" && resolved && !resolved.startsWith("{")
    ? resolved
    : fallback;
}

function seriesPalette(node: Node, resolve: Resolver): string[] {
  const primary = resolveColor(resolve, node.color ?? "{color.accent}", fallbackPalette[0]);
  return [
    primary,
    resolveColor(resolve, "{color.ok}", fallbackPalette[1]),
    resolveColor(resolve, "{color.warn}", fallbackPalette[2]),
    resolveColor(resolve, "{color.danger}", fallbackPalette[3]),
    fallbackPalette[4],
    fallbackPalette[5],
  ];
}

export function normalizeSeries(node: Node, resolve: Resolver): ResolvedSeries[] {
  const palette = seriesPalette(node, resolve);
  const raw = node.series;
  if (Array.isArray(raw) && raw.length > 0) {
    if (typeof raw[0] === "number") {
      const nums = raw.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
      if (nums.length) return [{ values: nums, color: palette[0] ?? fallbackPalette[0] }];
    } else {
      const out: ResolvedSeries[] = [];
      for (const [index, entry] of (raw as readonly ChartSeries[]).entries()) {
        if (!entry || typeof entry !== "object" || !Array.isArray(entry.values)) continue;
        const nums = entry.values.filter(
          (n): n is number => typeof n === "number" && Number.isFinite(n),
        );
        if (!nums.length) continue;
        const fallback = palette[index % palette.length] ?? fallbackPalette[0];
        out.push({
          ...(typeof entry.name === "string" && { name: entry.name }),
          values: nums,
          color: entry.color ? resolveColor(resolve, entry.color, fallback) : fallback,
          explicitColor: Boolean(entry.color),
        });
      }
      if (out.length) return out;
    }
  }
  return [{ values: defaultValues, color: palette[0] ?? fallbackPalette[0] }];
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

type Pt = { readonly x: number; readonly y: number };

/** Fritsch-Carlson monotone cubic Hermite spline — smooth without overshooting extrema. */
function monotonePath(pts: readonly Pt[]): string {
  if (!pts.length) return "";
  const first = pts[0] as Pt;
  if (pts.length === 1) return `M${fmt(first.x)} ${fmt(first.y)}`;
  if (pts.length === 2) {
    const second = pts[1] as Pt;
    return `M${fmt(first.x)} ${fmt(first.y)} L${fmt(second.x)} ${fmt(second.y)}`;
  }
  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    const h = b.x - a.x;
    const d = b.y - a.y;
    dx.push(h);
    dy.push(d);
    m.push(h === 0 ? 0 : d / h);
  }
  const t: number[] = [m[0] ?? 0];
  for (let i = 1; i < n - 1; i++) {
    const prev = m[i - 1] ?? 0;
    const next = m[i] ?? 0;
    if (prev * next <= 0) t.push(0);
    else {
      const hPrev = dx[i - 1] ?? 1;
      const hNext = dx[i] ?? 1;
      const w1 = 2 * hNext + hPrev;
      const w2 = hNext + 2 * hPrev;
      t.push((w1 + w2) / (w1 / prev + w2 / next));
    }
  }
  t.push(m[n - 2] ?? 0);

  let d = `M${fmt(first.x)} ${fmt(first.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i] as Pt;
    const b = pts[i + 1] as Pt;
    const h = (dx[i] ?? 0) / 3;
    const cp1x = a.x + h;
    const cp1y = a.y + (t[i] ?? 0) * h;
    const cp2x = b.x - h;
    const cp2y = b.y - (t[i + 1] ?? 0) * h;
    d += ` C${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(b.x)} ${fmt(b.y)}`;
  }
  return d;
}

function linearPath(pts: readonly Pt[]): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${fmt(p.x)} ${fmt(p.y)}`).join(" ");
}

function stepPath(pts: readonly Pt[]): string {
  if (!pts.length) return "";
  const first = pts[0] as Pt;
  let d = `M${fmt(first.x)} ${fmt(first.y)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1] as Pt;
    const curr = pts[i] as Pt;
    const midX = (prev.x + curr.x) / 2;
    d += ` H${fmt(midX)} V${fmt(curr.y)} H${fmt(curr.x)}`;
  }
  return d;
}

function curvePath(pts: readonly Pt[], curve: ChartCurve): string {
  if (curve === "linear") return linearPath(pts);
  if (curve === "step") return stepPath(pts);
  return monotonePath(pts);
}

const escAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Build deterministic SVG inner markup + axis labels for any `chart` layer. */
export function buildChart(node: Node, resolve: Resolver, scope: string): BuiltChart {
  const kind: ChartKind =
    node.chart === "area" ||
    node.chart === "bar" ||
    node.chart === "donut" ||
    node.chart === "sparkline"
      ? node.chart
      : "line";
  const curve: ChartCurve =
    node.curve === "linear" || node.curve === "step" ? node.curve : "smooth";
  const strokeRaw = resolve.value(node.strokeW);
  const strokeW =
    typeof strokeRaw === "number" && Number.isFinite(strokeRaw) && strokeRaw > 0
      ? Math.min(24, strokeRaw)
      : kind === "donut"
        ? 14
        : 2;
  const series = normalizeSeries(node, resolve);
  const gridColor = resolveColor(
    resolve,
    "{color.line}",
    resolveColor(resolve, "{color.border-subtle}", "rgba(127,127,127,0.22)"),
  );
  const labelColor = resolveColor(
    resolve,
    "{color.text-muted}",
    resolveColor(resolve, "{color.text-secondary}", "#6b7280"),
  );
  const labels =
    kind === "sparkline" || kind === "donut" || !Array.isArray(node.labels)
      ? []
      : node.labels.filter((l): l is string => typeof l === "string");

  if (kind === "donut") {
    const palette = seriesPalette(node, resolve);
    // Support either single-series slice values `[45, 30, 25]` or multi-series named slices.
    const slices: readonly { val: number; color: string }[] =
      series.length > 1
        ? series.map((s, i) => ({
            val: Math.max(
              0,
              s.values.reduce((sum, v) => sum + Math.max(0, v), 0),
            ),
            color: s.color || (palette[i % palette.length] ?? fallbackPalette[0]),
          }))
        : (series[0]?.values ?? defaultValues).map((v, i) => ({
            val: Math.max(0, v),
            color:
              i === 0 && series[0]?.explicitColor
                ? series[0].color
                : (palette[i % palette.length] ?? fallbackPalette[0]),
          }));
    const total = slices.reduce((sum, s) => sum + s.val, 0);
    const r = 46;
    const circ = 2 * Math.PI * r;
    const width = Math.min(24, Math.max(4, strokeW));
    const parts: string[] = [
      `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${escAttr(gridColor)}" stroke-width="${fmt(width)}" opacity="0.45" />`,
    ];
    if (total > 0) {
      const gap = slices.filter((s) => s.val > 0).length > 1 ? 3 : 0;
      let offset = 0;
      for (const slice of slices) {
        if (slice.val <= 0) continue;
        const seg = (slice.val / total) * circ;
        const shown = Math.max(0.5, seg - gap);
        parts.push(
          `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${escAttr(slice.color)}" stroke-width="${fmt(width)}" stroke-linecap="butt" stroke-dasharray="${fmt(shown)} ${fmt(circ)}" stroke-dashoffset="${fmt(-offset)}" transform="rotate(-90 60 60)" />`,
        );
        offset += seg;
      }
    }
    return {
      kind,
      slots: slices.length,
      viewBox: "0 0 120 120",
      preserveAspectRatio: "xMidYMid meet",
      markup: parts.join(""),
      labels: [],
      labelColor,
    };
  }

  const W = 240;
  const H = 120;
  const padT = kind === "sparkline" ? 4 : 8;
  const padB = kind === "sparkline" ? 4 : 6;
  const padX = kind === "sparkline" ? 2 : 4;
  const plotW = W - padX * 2;
  const plotH = H - padT - padB;
  const allVals = series.flatMap((s) => s.values);
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  // Bars and areas always include zero so signed and negative-only series anchor cleanly.
  const minVal = kind === "bar" || kind === "area" ? Math.min(0, rawMin) : rawMin;
  const maxVal =
    kind === "bar" || kind === "area"
      ? Math.max(0, rawMax) === minVal
        ? minVal + 1
        : Math.max(0, rawMax)
      : rawMax === minVal
        ? minVal + 1
        : rawMax;
  const span = maxVal - minVal;
  const yOf = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

  const showGrid = node.grid !== undefined ? node.grid === true : kind !== "sparkline";
  const parts: string[] = [];
  const defs: string[] = [];

  if (showGrid) {
    for (const frac of [0, 0.5, 1]) {
      const y = padT + plotH * frac;
      parts.push(
        `<line x1="${padX}" y1="${fmt(y)}" x2="${W - padX}" y2="${fmt(y)}" stroke="${escAttr(gridColor)}" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" opacity="0.65" />`,
      );
    }
  }

  const maxCount = Math.max(...series.map((s) => s.values.length), 1);

  if (kind === "bar") {
    const groupW = plotW / maxCount;
    const innerPad = Math.min(6, groupW * 0.14);
    const availW = Math.max(1, groupW - innerPad * 2);
    const barGap = series.length > 1 && availW > series.length * 3 ? 1.5 : 0;
    const barW = Math.max(0.5, (availW - barGap * (series.length - 1)) / series.length);
    const baseY = yOf(0);
    const rx = Math.min(2.5, barW / 2);
    for (let i = 0; i < maxCount; i++) {
      const gx = padX + i * groupW + innerPad;
      for (const [sIdx, s] of series.entries()) {
        const val = s.values[i];
        if (val === undefined || val === 0) continue;
        const y = yOf(val);
        const top = Math.min(y, baseY);
        const height = Math.abs(baseY - y);
        if (height < 0.25) continue;
        const x = gx + sIdx * (barW + barGap);
        parts.push(
          `<rect x="${fmt(x)}" y="${fmt(top)}" width="${fmt(barW)}" height="${fmt(height)}" rx="${fmt(rx)}" fill="${escAttr(s.color)}" />`,
        );
      }
    }
  } else {
    const safeScope = scope.replace(/[^A-Za-z0-9_-]/g, "_");
    const zeroY = Math.max(padT, Math.min(padT + plotH, yOf(0)));
    for (const [sIdx, s] of series.entries()) {
      const pts: Pt[] = s.values.map((val, i) => ({
        x: maxCount <= 1 ? padX + plotW / 2 : padX + (i / (maxCount - 1)) * plotW,
        y: yOf(val),
      }));
      if (pts.length === 1) {
        const only = pts[0] as Pt;
        parts.push(
          `<circle cx="${fmt(only.x)}" cy="${fmt(only.y)}" r="${fmt(Math.max(2.5, strokeW))}" fill="${escAttr(s.color)}" />`,
        );
        continue;
      }
      const path = curvePath(pts, curve);
      if (kind === "area" && pts.length >= 2) {
        const gid = `ch-${safeScope}-${sIdx}`;
        defs.push(
          `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${escAttr(s.color)}" stop-opacity="0.28" /><stop offset="100%" stop-color="${escAttr(s.color)}" stop-opacity="0.02" /></linearGradient>`,
        );
        const first = pts[0] as Pt;
        const last = pts[pts.length - 1] as Pt;
        const areaD = `${path} L${fmt(last.x)} ${fmt(zeroY)} L${fmt(first.x)} ${fmt(zeroY)} Z`;
        parts.push(`<path d="${areaD}" fill="url(#${gid})" />`);
      }
      parts.push(
        `<path d="${path}" fill="none" stroke="${escAttr(s.color)}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />`,
      );
    }
  }

  const markup = defs.length ? `<defs>${defs.join("")}</defs>${parts.join("")}` : parts.join("");
  return {
    kind,
    slots: maxCount,
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    markup,
    labels,
    labelColor,
  };
}
