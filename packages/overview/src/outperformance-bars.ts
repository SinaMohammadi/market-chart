import { parseColor, safeText } from '@market-chart/core';
import { DEFAULT_OUTPERFORMANCE_COLORS } from './outperformance-views.js';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { MINUS } from './locale.js';
import { valueTicks } from './ticks.js';
import { CanvasView, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewTable,
  ViewTarget,
} from './view.js';

export interface OutperformanceBarsData {
  /** Changes in percent, e.g. from `outperformanceReturns`. At most 1,000 are drawn. */
  readonly assets: readonly {
    readonly symbol: string;
    /** Shown in the card. */
    readonly name?: string;
    readonly change: number;
    /** Default: whether `change` is above `benchmarkChange`. */
    readonly beats?: boolean;
  }[];
  /** Change of the benchmark over the same time, in percent. */
  readonly benchmarkChange: number;
}

/** A bar as hovered, focused or selected. */
export interface OutperformanceBar {
  readonly symbol: string;
  readonly name: string;
  /** Percent. */
  readonly change: number;
  readonly beats: boolean;
  /** Place among the assets shown, best first, from 1. */
  readonly rank: number;
}

export interface OutperformanceBarsOptions extends OverviewViewOptions {
  /** Best first (default), worst first, or in the order given. */
  readonly order?: 'best' | 'worst' | 'given';
  /** Draw the bars from zero (default) or from the benchmark line, so they show the difference. */
  readonly baseline?: 'zero' | 'benchmark';
  /** Percent at which longer bars are cut (marked with a gap), so one extreme change does not flatten the rest. */
  readonly maxChange?: number;
  /** Colour of the assets that beat the benchmark: `#rgb`, `#rrggbb` or `rgb()`. */
  readonly beatColor?: string;
  /** Colour of the other assets, written the same way. */
  readonly lagColor?: string;
  /** Colour of the benchmark line (default: the theme's text colour). */
  readonly benchmarkColor?: string;
  /** Name of the benchmark (default "Benchmark"). */
  readonly benchmarkLabel?: string;
  /** Decimals of the changes, 0 to 8 (default 2). */
  readonly decimals?: number;
  /** Write the symbols under the bars when there is room (default true). */
  readonly labels?: boolean;
  /** Space between bars as a share of their distance, 0 to 0.9 (default 0.25). */
  readonly gap?: number;
}

export type OutperformanceBarsEvents = OverviewEvents<OutperformanceBar>;

const MAX_BARS = 1000;
const PAD = 8;

function checkBars(options: OutperformanceBarsOptions): OutperformanceBarsOptions {
  const { maxChange, gap } = options;
  if (maxChange !== undefined && !(maxChange > 0))
    throw new OverviewError('maxChange must be a positive number');
  if (gap !== undefined && !(gap >= 0 && gap <= 0.9))
    throw new OverviewError('gap must be a number from 0 to 0.9');
  // They also colour the card, where CSS would load a `url()`.
  for (const key of ['beatColor', 'lagColor'] as const) {
    const color = options[key];
    if (color !== undefined && !parseColor(color))
      throw new OverviewError(`${key} must be a #rgb, #rrggbb or rgb() colour`);
  }
  return options;
}

/**
 * Sorted bars of each asset's change with the benchmark's change as a line across them. Use
 * `createOutperformanceBars`.
 */
export class OutperformanceBars extends CanvasView<OutperformanceBar, OutperformanceBarsEvents> {
  private barOptions: OutperformanceBarsOptions;
  private data: OutperformanceBarsData = { assets: [], benchmarkChange: NaN };
  private bars: readonly OutperformanceBar[] = [];
  private plot: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  /** Lowest and highest change on the scale. */
  private domain: readonly [number, number] = [0, 1];
  private labelled = false;

  constructor(container: HTMLElement, options: OutperformanceBarsOptions = {}) {
    super(container, checkBars(options));
    this.barOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<OutperformanceBarsOptions>): void {
    const options = checkBars({ ...this.barOptions, ...patch });
    super.applyOptions(patch);
    this.barOptions = options;
    if ('order' in patch) this.build();
  }

  setData(data: OutperformanceBarsData): void {
    this.assertAlive();
    this.data = data;
    this.build();
  }

  /** Bars with their strips of the plot in CSS px (after layout), in the order drawn. */
  items(): readonly ViewTarget<OutperformanceBar>[] {
    this.render();
    return this.targets.slice();
  }

  /** y of a change (percent) in CSS px, after layout. */
  valueToY(change: number): number {
    this.render();
    return this.y(change);
  }

  private build(): void {
    const benchmark = this.data.benchmarkChange;
    const given = Number.isFinite(benchmark)
      ? this.data.assets.filter((a) => Number.isFinite(a.change)).slice(0, MAX_BARS)
      : [];
    const best = [...given].sort((a, b) => b.change - a.change);
    const ranks = new Map(best.map((a, i) => [a, i + 1]));
    const { order } = this.barOptions;
    const ordered = order === 'given' ? given : order === 'worst' ? best.reverse() : best;
    this.bars = ordered.map((a) => ({
      symbol: safeText(a.symbol, 40),
      name: safeText(a.name, 60),
      change: a.change,
      beats: a.beats ?? a.change > benchmark,
      rank: ranks.get(a)!,
    }));
    this.invalidate(true);
  }

  // ───────────────────────────── values and texts ─────────────────────────────

  private cut(change: number): number {
    const { maxChange = Infinity } = this.barOptions;
    return Math.max(-maxChange, Math.min(maxChange, change));
  }

  private y(change: number): number {
    const [min, max] = this.domain;
    return this.plot.y + ((max - change) / (max - min)) * this.plot.height;
  }

  private get decimals(): number {
    const n = Math.floor(this.barOptions.decimals ?? 2);
    return n >= 0 ? Math.min(8, n) : 2;
  }

  private changeText(change: number): string {
    return this.percent(change, this.decimals);
  }

  /** Difference to the benchmark in percentage points, with its sign. */
  private differenceText(bar: OutperformanceBar): string {
    const difference = bar.change - this.data.benchmarkChange;
    const text = Math.abs(difference).toFixed(this.decimals);
    const sign = Number(text) === 0 ? '' : difference > 0 ? '+' : MINUS;
    return this.digits(`${sign}${text}`);
  }

  private benchmarkName(): string {
    return (
      safeText(this.barOptions.benchmarkLabel, 40) || this.t('overview.outperformance.benchmark')
    );
  }

  private statusText(beats: boolean): string {
    return this.t(beats ? 'overview.outperformance.beats' : 'overview.outperformance.lags');
  }

  private color(beats: boolean): string {
    return beats
      ? (this.barOptions.beatColor ?? DEFAULT_OUTPERFORMANCE_COLORS[2])
      : (this.barOptions.lagColor ?? DEFAULT_OUTPERFORMANCE_COLORS[0]);
  }

  private beating(): number {
    return this.bars.filter((b) => b.beats).length;
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.outperformance.bars');
  }

  protected override summary(): string {
    return this.bars.length
      ? this.list([
          `${this.benchmarkName()} ${this.changeText(this.data.benchmarkChange)}`,
          `${this.statusText(true)} ${this.digits(`${this.beating()} / ${this.bars.length}`)}`,
        ])
      : this.t('overview.noData');
  }

  protected override sameItem(a: OutperformanceBar, b: OutperformanceBar): boolean {
    return a.symbol === b.symbol;
  }

  /** The strip behind the bar marks it instead. */
  protected override outlineColor(): string | null {
    return null;
  }

  /** One bar at a time, however narrow they are. */
  protected override neighbour(from: number, key: string): number {
    const right = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    const move = this.rtl ? -right : right;
    return Math.max(0, Math.min(this.targets.length - 1, from + move));
  }

  protected layout(width: number, height: number): void {
    const font = this.fontSize;
    const changes = [0, this.data.benchmarkChange, ...this.bars.map((b) => b.change)].map((c) =>
      this.cut(c),
    );
    const low = this.bars.length ? Math.min(...changes) : 0;
    const high = this.bars.length ? Math.max(...changes) : 1;
    const room = (high - low) * 0.05 || 1;
    this.domain = [low < 0 ? low - room : low, high > 0 ? high + room : high];
    const widest = Math.max(...this.domain.map((v) => this.tickText(Math.round(v), '%').length));
    const axis = Math.round(widest * font * 0.6 + 12);
    const top = PAD + (this.options.legend === false ? 0 : font + PAD);
    const plotWidth = Math.max(0, width - axis - PAD);
    const step = this.bars.length ? plotWidth / this.bars.length : 0;
    const longest = Math.max(0, ...this.bars.map((b) => b.symbol.length));
    this.labelled = this.barOptions.labels !== false && longest * font * 0.6 + 4 <= step;
    this.plot = {
      x: this.rtl ? PAD : axis,
      y: top,
      width: plotWidth,
      height: Math.max(0, height - top - (this.labelled ? font + PAD * 1.5 : PAD)),
    };
    const { x, y, width: w, height: h } = this.plot;
    this.targets =
      w > 0 && h > 0
        ? this.bars.map((item, i) => ({
            item,
            rect: {
              x: this.rtl ? x + w - (i + 1) * step : x + i * step,
              y,
              width: step,
              height: h,
            },
          }))
        : [];
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.textBaseline = 'middle';
    if (!this.bars.length) {
      ctx.fillStyle = this.theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (!this.targets.length) return;
    this.paintScale(ctx);
    for (const target of this.targets) this.paintBar(ctx, target);
    this.paintBenchmark(ctx);
    if (this.options.legend !== false) this.paintNames(ctx, width);
  }

  private paintScale(ctx: CanvasRenderingContext2D): void {
    const { x, width, height } = this.plot;
    ctx.font = this.font(0.92);
    ctx.textAlign = this.rtl ? 'left' : 'right';
    const ticks = valueTicks(...this.domain, Math.floor(height / (this.fontSize * 3)));
    for (const tick of ticks) {
      const y = Math.round(this.y(tick));
      ctx.fillStyle = withAlpha(this.theme.textColor, Math.abs(tick) < 1e-9 ? 0.45 : 0.1);
      ctx.fillRect(x, y, width, 1);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, this.tickText(tick, '%'), this.rtl ? x + width + 6 : x - 6, y);
    }
  }

  /** Where the bars start. */
  private baseY(): number {
    return this.y(
      this.barOptions.baseline === 'benchmark' ? this.cut(this.data.benchmarkChange) : 0,
    );
  }

  private paintBar(
    ctx: CanvasRenderingContext2D,
    { item, rect }: ViewTarget<OutperformanceBar>,
  ): void {
    const { gap = 0.25 } = this.barOptions;
    const from = this.baseY();
    const change = this.cut(item.change);
    const to = this.y(change);
    // Very narrow bars keep their full width.
    const width = rect.width > 3 ? rect.width * (1 - gap) : rect.width;
    const x = rect.x + (rect.width - width) / 2;
    ctx.fillStyle = this.color(item.beats);
    ctx.fillRect(x, Math.min(from, to), width, Math.max(1, Math.abs(to - from)));
    if (change !== item.change && Math.abs(to - from) > 14) {
      // A gap near its end: the bar is longer than drawn.
      ctx.fillStyle = this.theme.background;
      ctx.fillRect(x, to < from ? to + 6 : to - 8, width, 2);
    }
    if (!this.labelled) return;
    ctx.font = this.font(0.92);
    ctx.textAlign = 'center';
    ctx.fillStyle = this.theme.textColor;
    const { y, height } = this.plot;
    this.drawText(ctx, item.symbol, rect.x + rect.width / 2, y + height + this.fontSize * 0.5 + 6);
  }

  private paintBenchmark(ctx: CanvasRenderingContext2D): void {
    const { x, y: top, width, height } = this.plot;
    const font = this.fontSize;
    const y = this.y(this.cut(this.data.benchmarkChange));
    const color = this.barOptions.benchmarkColor ?? this.theme.textColor;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.stroke();
    ctx.restore();
    ctx.font = this.font(0.95, '600');
    const text = this.fitText(
      ctx,
      `${this.benchmarkName()}  ${this.changeText(this.data.benchmarkChange)}`,
      width - 12,
    );
    if (!text) return;
    const plate = ctx.measureText(text).width + 12;
    const tall = font * 1.7;
    // Above or below the line, at the end where the label covers the least of the bars.
    const ends = this.rtl ? [x, x + width - plate] : [x + width - plate, x];
    const rows = [y - tall - 3, y + 3].filter((r) => r >= top && r + tall <= top + height);
    const spots = (rows.length ? rows : [top]).flatMap((row) =>
      ends.map((end) => ({ end, row, covers: this.covered(end, row, plate, tall) })),
    );
    const { end: left, row: plateY } = spots.reduce((a, b) => (b.covers < a.covers ? b : a));
    ctx.fillStyle = withAlpha(this.theme.background, 0.88);
    ctx.fillRect(left, plateY, plate, tall);
    ctx.fillStyle = this.theme.textColor;
    ctx.textAlign = 'center';
    this.drawText(ctx, text, left + plate / 2, plateY + font * 0.85);
  }

  /** Area of the bars inside a box. */
  private covered(x: number, y: number, width: number, height: number): number {
    const from = this.baseY();
    const shared = (a: number, b: number, c: number, d: number) =>
      Math.max(0, Math.min(b, d) - Math.max(a, c));
    return this.targets.reduce((sum, { item, rect }) => {
      const to = this.y(this.cut(item.change));
      return (
        sum +
        shared(x, x + width, rect.x, rect.x + rect.width) *
          shared(y, y + height, Math.min(from, to), Math.max(from, to))
      );
    }, 0);
  }

  private paintNames(ctx: CanvasRenderingContext2D, width: number): void {
    const font = this.fontSize;
    const beating = this.beating();
    const sign = this.rtl ? -1 : 1;
    let x = this.rtl ? width - PAD : PAD;
    const y = PAD + font / 2;
    ctx.font = this.font(0.95);
    ctx.textAlign = 'start';
    for (const [beats, count] of [
      [true, beating],
      [false, this.bars.length - beating],
    ] as const) {
      const size = font * 0.8;
      ctx.fillStyle = this.color(beats);
      ctx.fillRect(this.rtl ? x - size : x, y - size / 2, size, size);
      ctx.fillStyle = this.theme.textColor;
      const text = this.fitText(
        ctx,
        `${this.statusText(beats)}  ${this.digits(String(count))}`,
        width / 2 - size - PAD * 2,
      );
      this.drawText(ctx, text, x + sign * (size + 6), y);
      x += sign * (size + 6 + ctx.measureText(text).width + PAD * 2);
    }
  }

  protected override paintHighlight(ctx: CanvasRenderingContext2D, item: OutperformanceBar): void {
    const target = this.targets.find((t) => t.item === item);
    if (!target) return;
    const { x, y, width, height } = target.rect;
    // At least 3 px wide, so it is visible behind very narrow bars.
    const w = Math.max(3, width);
    const left = x + (width - w) / 2;
    ctx.fillStyle = withAlpha(this.theme.textColor, 0.14);
    ctx.fillRect(left, y, w, height);
    ctx.strokeStyle = withAlpha(this.theme.textColor, 0.6);
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, height - 1));
  }

  protected override card(item: OutperformanceBar): ViewCard {
    return {
      title: item.symbol,
      ...(item.name ? { subtitle: item.name } : {}),
      headline: this.changeText(item.change),
      badge: {
        text: this.statusText(item.beats),
        tone: item.beats ? 'up' : 'down',
        color: this.color(item.beats),
      },
      rows: [
        { label: this.benchmarkName(), value: this.changeText(this.data.benchmarkChange) },
        { label: this.t('overview.outperformance.difference'), value: this.differenceText(item) },
        {
          label: this.t('overview.outperformance.rank'),
          value: this.digits(`${item.rank} / ${this.bars.length}`),
        },
      ],
    };
  }

  protected describe(item: OutperformanceBar): string {
    return this.list([
      item.symbol,
      item.name,
      this.changeText(item.change),
      this.statusText(item.beats),
    ]);
  }

  protected tooltipLines(item: OutperformanceBar): readonly string[] {
    return [item.symbol, this.changeText(item.change), this.statusText(item.beats)];
  }

  protected table(): ViewTable {
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.change'),
        this.t('overview.outperformance.difference'),
        this.benchmarkName(),
      ],
      rows: this.bars.map((b) => [
        b.symbol,
        this.changeText(b.change),
        this.differenceText(b),
        this.statusText(b.beats),
      ]),
    };
  }
}

/** Creates an outperformance bar chart in `container`. */
export function createOutperformanceBars(
  container: HTMLElement,
  options: OutperformanceBarsOptions = {},
): OutperformanceBars {
  return new OutperformanceBars(container, options);
}
