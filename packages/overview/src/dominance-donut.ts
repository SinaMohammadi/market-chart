import { safeText } from '@market-chart/core';
import { MAX_NAMED } from './dominance.js';
import {
  checkDominanceStyle,
  dominanceColors,
  marketCapText,
  shareDecimals,
  shareText,
} from './dominance-style.js';
import type { DominanceStyle } from './dominance-style.js';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { MINUS, formatDate } from './locale.js';
import type { DateOptions } from './locale.js';
import { CanvasView, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewTable,
  ViewTarget,
} from './view.js';

/** The market on one day, e.g. the result of `dominanceSnapshot`. Shares come from the market caps. */
export interface DominanceDonutData {
  /** Drawn clockwise in this order, at most 20. */
  readonly assets: readonly {
    readonly symbol: string;
    readonly name?: string;
    readonly color?: string;
    readonly marketCap: number;
    /** Change of the share over `changeDays`, in percentage points. */
    readonly change?: number | null;
  }[];
  /** Everything else, drawn last. */
  readonly others?: { readonly marketCap: number; readonly change?: number | null };
  /** UTC time in milliseconds, shown in the cards. */
  readonly time?: number;
  /** Days over which the shares changed (default 30). */
  readonly changeDays?: number;
}

/** A slice as hovered, focused or selected. */
export interface DominanceDonutSlice {
  /** Empty for the others. */
  readonly symbol: string;
  readonly name: string;
  readonly others: boolean;
  readonly marketCap: number;
  /** Percent of the total. */
  readonly share: number;
  /** Percentage points, or null. */
  readonly change: number | null;
}

export interface DominanceDonutOptions extends OverviewViewOptions, DateOptions, DominanceStyle {
  /** Size of the hole as a share of the radius, 0 (a pie) to 0.9 (default 0.62). */
  readonly hole?: number;
  /** Space between the slices in CSS px, 0 to 20 (default 2). */
  readonly gap?: number;
  /** Where the first slice starts, in degrees clockwise from the top (default 0). */
  readonly startAngle?: number;
  /** Text in the hole (default: the share of the first asset). An empty text leaves it out. */
  readonly centerText?: string;
  /** Smaller text under it (default: the symbol of the first asset). */
  readonly centerCaption?: string;
}

export type DominanceDonutEvents = OverviewEvents<DominanceDonutSlice>;

const PAD = 12;
const TAU = Math.PI * 2;

function checkDonut(options: DominanceDonutOptions): DominanceDonutOptions {
  const { hole, gap, startAngle } = options;
  if (hole !== undefined && !(hole >= 0 && hole <= 0.9))
    throw new OverviewError('hole must be a number from 0 to 0.9');
  if (gap !== undefined && !(gap >= 0 && gap <= 20))
    throw new OverviewError('gap must be a number from 0 to 20');
  if (startAngle !== undefined && !Number.isFinite(startAngle))
    throw new OverviewError('startAngle must be a finite number');
  return checkDominanceStyle(options);
}

/**
 * Shares of the largest assets and of everything else as a donut with a list next to it (under it in narrow
 * views). Use `createDominanceDonut`.
 */
export class DominanceDonut extends CanvasView<DominanceDonutSlice, DominanceDonutEvents> {
  private donutOptions: DominanceDonutOptions;
  private data: DominanceDonutData = { assets: [] };
  private slices: readonly DominanceDonutSlice[] = [];
  /** Own colours of the assets drawn, in their order. */
  private ownColors: readonly { readonly color: string | undefined }[] = [];
  private ring = { x: 0, y: 0, outer: 0, inner: 0 };
  /** Rows of the list, for the first slices. */
  private rows: readonly LayoutRect[] = [];

  constructor(container: HTMLElement, options: DominanceDonutOptions = {}) {
    super(container, checkDonut(options));
    this.donutOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<DominanceDonutOptions>): void {
    const options = checkDonut({ ...this.donutOptions, ...patch });
    super.applyOptions(patch);
    this.donutOptions = options;
  }

  setData(data: DominanceDonutData): void {
    this.assertAlive();
    this.data = data;
    const valid = (value: number) => value > 0 && Number.isFinite(value);
    const assets = data.assets.slice(0, MAX_NAMED).filter((a) => valid(a.marketCap));
    const others = data.others && valid(data.others.marketCap) ? data.others : null;
    const total = assets.reduce((sum, a) => sum + a.marketCap, others?.marketCap ?? 0);
    const numbers = (part: { readonly marketCap: number; readonly change?: number | null }) => ({
      marketCap: part.marketCap,
      share: (100 * part.marketCap) / total,
      change: Number.isFinite(part.change) ? part.change! : null,
    });
    this.ownColors = assets.map(({ color }) => ({ color }));
    this.slices = Number.isFinite(total)
      ? [
          ...assets.map((a) => ({
            symbol: safeText(a.symbol, 40),
            name: safeText(a.name, 60),
            others: false,
            ...numbers(a),
          })),
          ...(others ? [{ symbol: '', name: '', others: true, ...numbers(others) }] : []),
        ]
      : [];
    this.invalidate(true);
  }

  /** Slices with their row in the list (or a box on the slice) in CSS px, after layout. */
  items(): readonly ViewTarget<DominanceDonutSlice>[] {
    this.render();
    return this.targets.slice();
  }

  // ───────────────────────────── values and texts ─────────────────────────────

  private nameOf(slice: DominanceDonutSlice): string {
    return slice.others
      ? safeText(this.donutOptions.othersLabel, 40) || this.t('overview.dominance.others')
      : slice.symbol;
  }

  /** Colour of each slice: the others, if any, are the last of both lists. */
  private colors(): string[] {
    return dominanceColors(this.theme, this.ownColors, this.donutOptions);
  }

  private text(share: number): string {
    return this.digits(shareText(share, this.donutOptions));
  }

  private capText(slice: DominanceDonutSlice): string {
    return this.digits(marketCapText(slice.marketCap, this.donutOptions));
  }

  private changeLabel(): string {
    const count = this.digits(String(this.data.changeDays ?? 30));
    return this.t('overview.dominance.change', { count });
  }

  private changeText({ change }: DominanceDonutSlice): string {
    if (change === null) return '';
    const text = Math.abs(change).toFixed(shareDecimals(this.donutOptions));
    const sign = Number(text) === 0 ? '' : change > 0 ? '+' : MINUS;
    return this.digits(`${sign}${text}`);
  }

  /** First and last angle of each slice, clockwise from the top. */
  private angles(): (readonly [number, number])[] {
    let at = ((this.donutOptions.startAngle ?? 0) * Math.PI) / 180;
    return this.slices.map(({ share }) => {
      const from = at;
      at += (share / 100) * TAU;
      return [from, at] as const;
    });
  }

  /** Index of the slice at a point, or -1. */
  private sliceAt(x: number, y: number): number {
    const dx = x - this.ring.x;
    const dy = y - this.ring.y;
    const distance = Math.hypot(dx, dy);
    if (distance < this.ring.inner || distance > this.ring.outer) return -1;
    const angles = this.angles();
    const start = angles[0]?.[0] ?? 0;
    const turn = (((Math.atan2(dx, -dy) - start) % TAU) + TAU) % TAU;
    const found = angles.findIndex(([, to]) => turn < to - start);
    return found < 0 ? angles.length - 1 : found;
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.dominance');
  }

  protected override summary(): string {
    const named = this.slices.filter((s) => !s.others).slice(0, 3);
    return this.slices.length
      ? this.list(named.map((s) => `${s.symbol} ${this.text(s.share)}`))
      : this.t('overview.noData');
  }

  protected override sameItem(a: DominanceDonutSlice, b: DominanceDonutSlice): boolean {
    return a.symbol === b.symbol && a.others === b.others;
  }

  /** The slice itself is marked instead. */
  protected override outlineColor(): string | null {
    return null;
  }

  /** Clockwise to the right and down, round and round. */
  protected override neighbour(from: number, key: string): number {
    const count = this.targets.length;
    return (from + (key === 'ArrowUp' || key === 'ArrowLeft' ? count - 1 : 1)) % count;
  }

  protected override hits(target: ViewTarget<DominanceDonutSlice>, x: number, y: number): boolean {
    const index = this.slices.indexOf(target.item);
    const onRow = index < this.rows.length && super.hits(target, x, y);
    return onRow || this.sliceAt(x, y) === index;
  }

  protected layout(width: number, height: number): void {
    const font = this.fontSize;
    const count = this.slices.length;
    const listed = this.options.legend !== false && count > 0;
    const rowHeight = font * 1.9;
    let box: LayoutRect = { x: 0, y: 0, width, height };
    let list: LayoutRect | null = null;
    if (listed && width >= height + font * 10) {
      const listWidth = Math.min(width - height, font * 22);
      // The donut and its list stay together in the middle of a wide view.
      const left = (width - height - listWidth) / 2;
      box = { x: this.rtl ? left + listWidth : left, y: 0, width: height, height };
      list = {
        x: (this.rtl ? left : left + height) + PAD,
        y: PAD,
        width: listWidth - PAD * 2,
        height: height - PAD * 2,
      };
    } else if (listed) {
      // The donut keeps at least half the height; rows that do not fit are only in the table.
      const listHeight = Math.min(height / 2, count * rowHeight + PAD);
      box = { x: 0, y: 0, width, height: height - listHeight };
      const listWidth = Math.min(width - PAD * 2, font * 26);
      list = {
        x: (width - listWidth) / 2,
        y: height - listHeight,
        width: listWidth,
        height: listHeight - PAD,
      };
    }
    const outer = Math.max(0, Math.min(box.width, box.height) / 2 - PAD);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    this.ring = { x, y, outer, inner: outer * (this.donutOptions.hole ?? 0.62) };
    this.rows = [];
    if (list && list.width > font * 5) {
      const { x: left, y: top, width: wide, height: tall } = list;
      const shown = Math.min(count, Math.max(0, Math.floor((tall + 0.5) / rowHeight)));
      const first = top + (tall - shown * rowHeight) / 2;
      this.rows = this.slices
        .slice(0, shown)
        .map((_, i) => ({ x: left, y: first + i * rowHeight, width: wide, height: rowHeight }));
    }
    const angles = this.angles();
    const middle = (outer + this.ring.inner) / 2;
    this.targets = this.slices.map((item, i) => {
      const angle = (angles[i]![0] + angles[i]![1]) / 2;
      const cx = x + Math.sin(angle) * middle;
      const cy = y - Math.cos(angle) * middle;
      return { item, rect: this.rows[i] ?? { x: cx - 8, y: cy - 8, width: 16, height: 16 } };
    });
  }

  private paintSlice(ctx: CanvasRenderingContext2D, index: number, grow = 0): void {
    const { x, y, outer, inner } = this.ring;
    const [from, to] = this.angles()[index]!;
    const gap = this.slices.length > 1 ? (this.donutOptions.gap ?? 2) / 2 : 0;
    const radius = outer + grow;
    // The same space at both edges; very narrow slices keep half of their width.
    const edge = (r: number) => Math.min(gap / r, (to - from) / 4);
    const top = Math.PI / 2;
    ctx.beginPath();
    ctx.arc(x, y, radius, from + edge(radius) - top, to - edge(radius) - top);
    if (inner > 0) ctx.arc(x, y, inner, to - edge(inner) - top, from + edge(inner) - top, true);
    else ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = this.colors()[index]!;
    ctx.fill();
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.textBaseline = 'middle';
    if (!this.slices.length) {
      ctx.fillStyle = this.theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (this.ring.outer > 0) {
      this.slices.forEach((_, i) => this.paintSlice(ctx, i));
      this.paintCenter(ctx);
    }
    this.paintList(ctx);
  }

  private paintCenter(ctx: CanvasRenderingContext2D): void {
    const { x, y, inner } = this.ring;
    const font = this.fontSize;
    if (inner < font * 1.6) return;
    const first = this.slices[0]!;
    const { centerText, centerCaption } = this.donutOptions;
    const text = centerText === undefined ? this.text(first.share) : safeText(centerText, 40);
    const caption = centerCaption === undefined ? this.nameOf(first) : safeText(centerCaption, 60);
    const room = inner * 1.6;
    const both = text && caption && inner >= font * 2.6;
    ctx.textAlign = 'center';
    ctx.fillStyle = this.theme.textColor;
    if (text) {
      // As large as fits, up to about two and a half times the base size.
      ctx.font = this.font(1, '700');
      const scale = Math.min(2.4, inner / font / 2, room / ctx.measureText(text).width);
      ctx.font = this.font(Math.max(0.9, scale), '700');
      // Part of a number would mislead: it is drawn whole or not at all.
      if (ctx.measureText(text).width <= room * 1.02)
        this.drawText(ctx, text, x, both ? y - font * 0.5 : y);
    }
    if (caption && (both || !text)) {
      ctx.font = this.font(0.95);
      this.drawText(ctx, this.fitText(ctx, caption, room * 0.9), x, text ? y + font * 1.1 : y);
    }
  }

  private paintList(ctx: CanvasRenderingContext2D): void {
    const colors = this.colors();
    const size = this.fontSize * 0.8;
    const sign = this.rtl ? -1 : 1;
    this.rows.forEach((row, i) => {
      const slice = this.slices[i]!;
      const y = row.y + row.height / 2;
      const start = this.rtl ? row.x + row.width - 6 : row.x + 6;
      const end = this.rtl ? row.x + 6 : row.x + row.width - 6;
      ctx.fillStyle = colors[i]!;
      ctx.fillRect(this.rtl ? start - size : start, y - size / 2, size, size);
      ctx.fillStyle = this.theme.textColor;
      ctx.font = this.font(1, '600');
      ctx.textAlign = 'end';
      const value = this.text(slice.share);
      this.drawText(ctx, value, end, y);
      const room = row.width - ctx.measureText(value).width - size - 30;
      ctx.font = this.font();
      ctx.textAlign = 'start';
      this.drawText(ctx, this.fitText(ctx, this.nameOf(slice), room), start + sign * (size + 8), y);
    });
  }

  protected override paintHighlight(
    ctx: CanvasRenderingContext2D,
    item: DominanceDonutSlice,
  ): void {
    const index = this.slices.indexOf(item);
    if (index < 0) return;
    const row = this.rows[index];
    if (row) {
      ctx.fillStyle = withAlpha(this.theme.textColor, 0.1);
      ctx.fillRect(row.x, row.y, row.width, row.height);
    }
    if (this.ring.outer <= 0) return;
    this.paintSlice(ctx, index, 5);
    ctx.strokeStyle = this.theme.textColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private dateText(): string {
    const { time } = this.data;
    if (time === undefined || !(Math.abs(time) <= 8.64e15)) return '';
    const timeZone = this.donutOptions.timeZone ?? 'UTC';
    return formatDate(time, { ...this.donutOptions, timeZone }, false);
  }

  protected override card(item: DominanceDonutSlice): ViewCard {
    const subtitle = this.list([item.name, this.dateText()]);
    const change = this.changeText(item);
    return {
      title: this.nameOf(item),
      ...(subtitle ? { subtitle } : {}),
      headline: this.text(item.share),
      rows: [
        { label: this.t('overview.marketCap'), value: this.capText(item) },
        ...(change
          ? [{ label: this.changeLabel(), value: change, tone: this.toneOf(item.change) }]
          : []),
      ],
    };
  }

  protected describe(item: DominanceDonutSlice): string {
    return this.list([
      this.nameOf(item),
      item.name,
      this.text(item.share),
      `${this.t('overview.marketCap')} ${this.capText(item)}`,
    ]);
  }

  protected tooltipLines(item: DominanceDonutSlice): readonly string[] {
    return [this.nameOf(item), this.text(item.share)];
  }

  protected table(): ViewTable {
    const changes = this.slices.some((s) => s.change !== null);
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.dominance.share'),
        this.t('overview.marketCap'),
        ...(changes ? [this.changeLabel()] : []),
      ],
      rows: this.slices.map((s) => [
        this.nameOf(s),
        this.text(s.share),
        this.capText(s),
        ...(changes ? [this.changeText(s)] : []),
      ]),
    };
  }
}

/** Creates a dominance donut in `container`. */
export function createDominanceDonut(
  container: HTMLElement,
  options: DominanceDonutOptions = {},
): DominanceDonut {
  return new DominanceDonut(container, options);
}
