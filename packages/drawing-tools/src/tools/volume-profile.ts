import type { Box } from '../geometry.js';
import { distanceToBox, distanceToSegment } from '../geometry.js';
import { label, line, stroke, withAlpha } from '../render.js';
import { drawnText } from '../texts.js';
import type {
  Anchor,
  DrawState,
  Drawing,
  DrawingDataAccess,
  DrawingToolDefinition,
  DrawingView,
  Point,
} from '../types.js';
import { project } from './common.js';

/** Rows of the profile and the share of volume in the value area. */
const ROWS = 24;
const VALUE_AREA = 0.7;
/** The longest row as a fraction of the range's width. */
const WIDTH = 0.5;

/** A volume profile of the bars between the drawing's two anchors. */
export interface RangeVolumeProfile {
  readonly low: number;
  readonly high: number;
  readonly rowSize: number;
  /** Volume of up bars (close ≥ open) and down bars per row, from the bottom. */
  readonly up: readonly number[];
  readonly down: readonly number[];
  /** Point of control: the row with the most volume. */
  readonly poc: number;
  /** Rows of the value area (inclusive). */
  readonly valueAreaLow: number;
  readonly valueAreaHigh: number;
  readonly total: number;
  /** True when the series has no volume: rows then count bars (time at price). */
  readonly counted: boolean;
}

/**
 * Volume profile of OHLCV bars: each bar's volume is spread evenly over the rows its range covers, split by
 * the bar's direction. The value area grows from the point of control towards the larger neighbouring row
 * until it holds 70 % of the volume.
 */
export function rangeVolumeProfile(
  bars: readonly { open: number; high: number; low: number; close: number; volume: number }[],
  rows = ROWS,
): RangeVolumeProfile | null {
  if (!bars.length) return null;
  let low = Infinity;
  let high = -Infinity;
  let withVolume = 0;
  for (const b of bars) {
    low = Math.min(low, b.low);
    high = Math.max(high, b.high);
    if (Number.isFinite(b.volume) && b.volume > 0) withVolume++;
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  const counted = withVolume === 0;
  const count = high > low ? rows : 1;
  const rowSize = high > low ? (high - low) / count : Math.max(Math.abs(high) * 1e-6, 1e-9);
  const up = new Array<number>(count).fill(0);
  const down = new Array<number>(count).fill(0);
  const rowOf = (price: number) =>
    Math.min(count - 1, Math.max(0, Math.floor((price - low) / rowSize + 1e-9)));
  for (const b of bars) {
    const volume = counted ? 1 : Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    if (volume === 0) continue;
    const r0 = rowOf(Math.min(b.low, b.high));
    const r1 = rowOf(Math.max(b.low, b.high));
    const share = volume / (r1 - r0 + 1);
    const side = b.close >= b.open ? up : down;
    for (let r = r0; r <= r1; r++) side[r]! += share;
  }
  const totals = up.map((u, i) => u + down[i]!);
  const total = totals.reduce((a, v) => a + v, 0);
  let poc = 0;
  for (let i = 1; i < count; i++) if (totals[i]! > totals[poc]!) poc = i;
  let lo = poc;
  let hi = poc;
  let inArea = totals[poc]!;
  while (inArea < total * VALUE_AREA && (lo > 0 || hi < count - 1)) {
    const below = lo > 0 ? totals[lo - 1]! : -1;
    const above = hi < count - 1 ? totals[hi + 1]! : -1;
    if (above >= below) inArea += totals[++hi]!;
    else inArea += totals[--lo]!;
  }
  return { low, high, rowSize, up, down, poc, valueAreaLow: lo, valueAreaHigh: hi, total, counted };
}

function range(points: readonly Point[]): { x0: number; x1: number } {
  return { x0: Math.min(points[0]!.x, points[1]!.x), x1: Math.max(points[0]!.x, points[1]!.x) };
}

/** The box a profile fills between `x0` and `x1`, from its lowest to its highest price. */
export function profileBox(
  view: DrawingView,
  profile: RangeVolumeProfile,
  x0: number,
  x1: number,
): Box {
  const yTop = view.priceToY(profile.high);
  const yBottom = view.priceToY(profile.low);
  return { left: x0, right: x1, top: Math.min(yTop, yBottom), bottom: Math.max(yTop, yBottom) };
}

/**
 * Draws a profile in the box from `x0` to `x1`: up and down volume rows from the left edge (the value area
 * stronger), the point of control across the box with its price, and a dashed outline when selected or hovered.
 */
export function drawVolumeProfile(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  view: DrawingView,
  state: DrawState,
  profile: RangeVolumeProfile,
  x0: number,
  x1: number,
): void {
  const box = profileBox(view, profile, x0, x1);
  if (d.style.fillColor !== 'transparent') {
    ctx.fillStyle = d.style.fillColor;
    ctx.fillRect(x0, box.top, x1 - x0, box.bottom - box.top);
  }
  const rows = profile.up.length;
  let max = 0;
  for (let i = 0; i < rows; i++) max = Math.max(max, profile.up[i]! + profile.down[i]!);
  const width = (x1 - x0) * WIDTH;
  for (let i = 0; i < rows; i++) {
    const total = profile.up[i]! + profile.down[i]!;
    if (total <= 0 || max <= 0) continue;
    const top = view.priceToY(profile.low + (i + 1) * profile.rowSize);
    const bottom = view.priceToY(profile.low + i * profile.rowSize);
    const h = Math.max(1, Math.abs(bottom - top) - 1);
    const y = Math.min(top, bottom);
    const inArea = i >= profile.valueAreaLow && i <= profile.valueAreaHigh;
    const alpha = inArea ? 0.6 : 0.28;
    const upW = (profile.up[i]! / max) * width;
    const downW = (profile.down[i]! / max) * width;
    ctx.fillStyle = `rgba(38, 166, 154, ${alpha})`;
    ctx.fillRect(x0, y, upW, h);
    ctx.fillStyle = `rgba(239, 83, 80, ${alpha})`;
    ctx.fillRect(x0 + upW, y, downW, h);
  }
  // Point of control across the whole range.
  const pocPrice = profile.low + (profile.poc + 0.5) * profile.rowSize;
  const yPoc = view.priceToY(pocPrice);
  stroke(ctx, { ...d.style, lineStyle: 'solid' }, state);
  line(ctx, { x: x0, y: yPoc }, { x: x1, y: yPoc });
  if (d.style.showLabels)
    label(ctx, drawnText(view, view.formatPrice(pocPrice)), x1 + 4, yPoc, {
      color: d.style.lineColor,
      fontSize: d.style.fontSize,
      align: 'left',
      baseline: 'middle',
    });
  if (state.selected || state.hovered) {
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = withAlpha(d.style.lineColor, 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, box.top, x1 - x0, box.bottom - box.top);
    ctx.setLineDash([]);
  }
}

/**
 * Fixed range volume profile: the volume at each price between two times, drawn from the left anchor. Drag
 * the anchors to change the range; the profile follows new and corrected bars.
 */
export const fixedRangeVolumeProfile: DrawingToolDefinition<RangeVolumeProfile | null> = {
  type: 'fixed-range-volume-profile',
  name: 'Fixed Range Volume Profile',
  category: 'measure',
  points: 2,
  defaultStyle: { lineColor: '#fbc02d', fillColor: 'rgba(41, 98, 255, 0.05)' },
  compute(d, data: DrawingDataAccess) {
    const [a, b] = d.points as [Anchor, Anchor];
    return rangeVolumeProfile(data.bars(Math.min(a.time, b.time), Math.max(a.time, b.time)));
  },
  draw(ctx, d, view, state, profile) {
    const pts = project(d, view);
    if (!profile) {
      stroke(ctx, { ...d.style, lineStyle: 'dashed' }, state);
      line(ctx, pts[0]!, pts[1]!);
      return;
    }
    const { x0, x1 } = range(pts);
    drawVolumeProfile(ctx, d, view, state, profile, x0, x1);
  },
  distance(d, view, x, y, profile) {
    const pts = project(d, view);
    if (!profile) return distanceToSegment({ x, y }, pts[0]!, pts[1]!);
    const { x0, x1 } = range(pts);
    return distanceToBox({ x, y }, profileBox(view, profile, x0, x1), true);
  },
};
