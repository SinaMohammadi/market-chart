import { distance, distanceToPolyline, distanceToBox } from '../geometry.js';
import { label, labelGoesRight, polyline, stroke, textWidth, withAlpha } from '../render.js';
import { drawnText } from '../texts.js';
import type { Drawing, DrawingToolDefinition, DrawingView, Point } from '../types.js';
import { project, visibleLevels } from './common.js';
import type { RangeVolumeProfile } from './volume-profile.js';
import { drawVolumeProfile, profileBox, rangeVolumeProfile } from './volume-profile.js';

const LABEL_GAP = 6;

// ─────────────────────────────── anchored VWAP ───────────────────────────────

/** Volume-weighted average price from the anchor bar to each later bar. */
export interface AnchoredVwap {
  /** Bar index of each value. */
  readonly logical: readonly number[];
  readonly vwap: readonly number[];
  /** Volume-weighted standard deviation of the typical price around the VWAP (for the bands). */
  readonly deviation: readonly number[];
}

/**
 * VWAP of the typical price ((high + low + close) / 3) from the first bar at or after `from`. Bars are
 * weighted by their volume; when the series has no volume at all, every bar weighs the same.
 */
function anchoredVwapOf(
  bars: readonly { logical: number; high: number; low: number; close: number; volume: number }[],
): AnchoredVwap {
  const withVolume = bars.some((b) => Number.isFinite(b.volume) && b.volume > 0);
  const logical: number[] = [];
  const vwap: number[] = [];
  const deviation: number[] = [];
  let pv = 0;
  let pv2 = 0;
  let v = 0;
  for (const b of bars) {
    const weight = withVolume ? (Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0) : 1;
    const typical = (b.high + b.low + b.close) / 3;
    pv += typical * weight;
    pv2 += typical * typical * weight;
    v += weight;
    if (v <= 0) continue;
    const mean = pv / v;
    logical.push(b.logical);
    vwap.push(mean);
    deviation.push(Math.sqrt(Math.max(0, pv2 / v - mean * mean)));
  }
  return { logical, vwap, deviation };
}

/** The VWAP line, or a band `multiple` deviations away, in pixels. */
function vwapLine(view: DrawingView, r: AnchoredVwap, multiple = 0): Point[] {
  return r.logical.map((l, i) => ({
    x: view.logicalToX(l),
    y: view.priceToY(r.vwap[i]! + multiple * r.deviation[i]!),
  }));
}

function bandMultiples(d: Drawing): number[] {
  return visibleLevels(d.style.levels)
    .map((l) => l.value)
    .filter((v) => Number.isFinite(v) && v > 0);
}

/**
 * Anchored VWAP: the volume-weighted average price from the bar of its point to the last bar, following new
 * bars. Optional bands at multiples of the standard deviation (the `levels`, hidden by default).
 */
export const anchoredVwap: DrawingToolDefinition<AnchoredVwap> = {
  type: 'anchored-vwap',
  name: 'Anchored VWAP',
  category: 'measure',
  points: 1,
  defaultStyle: {
    lineColor: '#ff9800',
    lineWidth: 2,
    levels: [
      { value: 1, visible: false },
      { value: 2, visible: false },
    ],
  },
  styleFields: ['line', 'labels', 'levels'],
  compute(d, data) {
    return anchoredVwapOf(data.bars(d.points[0]!.time, Infinity));
  },
  handles(d, view, r) {
    if (!r?.vwap.length) return project(d, view);
    return [{ x: view.logicalToX(r.logical[0]!), y: view.priceToY(r.vwap[0]!) }];
  },
  draw(ctx, d, view, state, r) {
    if (!r?.vwap.length) return;
    const main = vwapLine(view, r);
    stroke(
      ctx,
      { ...d.style, lineWidth: Math.max(1, d.style.lineWidth - 1), lineStyle: 'dashed' },
      state,
    );
    ctx.strokeStyle = withAlpha(d.style.lineColor, 0.6);
    for (const m of bandMultiples(d)) {
      polyline(ctx, vwapLine(view, r, m));
      ctx.stroke();
      polyline(ctx, vwapLine(view, r, -m));
      ctx.stroke();
    }
    stroke(ctx, d.style, state);
    polyline(ctx, main);
    ctx.stroke();
    if (!d.style.showLabels) return;
    const last = main[main.length - 1]!;
    const text = drawnText(view, view.formatPrice(r.vwap[r.vwap.length - 1]!));
    // Right of the last value, or above it and to the left when the pane ends there.
    const right = labelGoesRight(
      last.x,
      LABEL_GAP + textWidth(ctx, text, d.style.fontSize),
      view.width,
      true,
    );
    label(
      ctx,
      text,
      right ? last.x + LABEL_GAP : last.x - LABEL_GAP,
      right ? last.y : last.y - LABEL_GAP,
      {
        color: d.style.lineColor,
        fontSize: d.style.fontSize,
        align: right ? 'left' : 'right',
        baseline: right ? 'middle' : 'bottom',
      },
    );
  },
  distance(d, view, x, y, r) {
    const p = { x, y };
    if (!r?.vwap.length) return distance(p, project(d, view)[0]!);
    const lines = [vwapLine(view, r)];
    for (const m of bandMultiples(d)) lines.push(vwapLine(view, r, m), vwapLine(view, r, -m));
    return Math.min(
      ...lines.map((l) => (l.length > 1 ? distanceToPolyline(p, l) : distance(p, l[0]!))),
    );
  },
};

// ─────────────────────────────── anchored volume profile ───────────────────────────────

/** Profile of the bars from the anchor on, and the time of the last of them. */
export interface AnchoredProfile {
  readonly profile: RangeVolumeProfile | null;
  readonly end: number;
}

function profileEdges(
  d: Drawing,
  view: DrawingView,
  r: AnchoredProfile,
): { x0: number; x1: number } {
  const x0 = view.timeToX(d.points[0]!.time);
  return { x0, x1: Math.max(view.timeToX(r.end), x0 + view.barSpacing) };
}

/**
 * Anchored volume profile: the volume at each price from the bar of its point to the last bar; it grows as
 * bars arrive.
 */
export const anchoredVolumeProfile: DrawingToolDefinition<AnchoredProfile> = {
  type: 'anchored-volume-profile',
  name: 'Anchored Volume Profile',
  category: 'measure',
  points: 1,
  defaultStyle: { lineColor: '#fbc02d', fillColor: 'rgba(41, 98, 255, 0.05)' },
  compute(d, data) {
    const from = d.points[0]!.time;
    const bars = data.bars(from, Infinity);
    return {
      profile: rangeVolumeProfile(bars),
      end: bars.length ? bars[bars.length - 1]!.time : from,
    };
  },
  handles(d, view, r) {
    if (!r?.profile) return project(d, view);
    return [
      {
        x: view.timeToX(d.points[0]!.time),
        y: view.priceToY((r.profile.low + r.profile.high) / 2),
      },
    ];
  },
  draw(ctx, d, view, state, r) {
    if (!r?.profile) {
      const [a] = project(d, view);
      stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state);
      ctx.beginPath();
      ctx.moveTo(a!.x, 0);
      ctx.lineTo(a!.x, view.height);
      ctx.stroke();
      return;
    }
    const { x0, x1 } = profileEdges(d, view, r);
    drawVolumeProfile(ctx, d, view, state, r.profile, x0, x1);
  },
  distance(d, view, x, y, r) {
    if (!r?.profile) return Math.abs(x - project(d, view)[0]!.x);
    const { x0, x1 } = profileEdges(d, view, r);
    return distanceToBox({ x, y }, profileBox(view, r.profile, x0, x1), true);
  },
};

export const anchoredTools = [anchoredVwap, anchoredVolumeProfile];
