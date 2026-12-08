import { safeText } from '@market-chart/core';
import { MAX_NAMED } from './dominance.js';
import {
  checkDominanceStyle,
  dominanceColors,
  marketCapText,
  shareText,
} from './dominance-style.js';
import type { DominanceStyle } from './dominance-style.js';
import { valueTicks } from './ticks.js';
import { TimePlotView } from './time-plot.js';
import type { PlotLegendItem, TimePlotEvents, TimePlotOptions } from './time-plot.js';
import { withAlpha } from './view.js';
import type { ViewCard, ViewTable } from './view.js';

/** Shares over time, e.g. the result of `marketDominance`. */
export interface DominanceHistoryData {
  /** At most 20. */
  readonly assets: readonly {
    readonly symbol: string;
    readonly name?: string;
    readonly color?: string;
  }[];
  /** In any order. The newest 20,000 are shown. */
  readonly points: readonly {
    /** UTC time in milliseconds. */
    readonly time: number;
    /** Percent of the total, one for each of `assets`. */
    readonly shares: readonly number[];
    /** Percent that belongs to everything else (default: what is left of 100). */
    readonly others?: number;
    /** Market cap of the whole market, shown in the card. */
    readonly total?: number;
  }[];
}

/** A day as hovered, focused or selected. The shares and the others add up to 100. */
export interface DominanceHistoryItem {
  readonly time: number;
  readonly shares: readonly number[];
  readonly others: number;
  readonly total: number | null;
}

export interface DominanceHistoryOptions extends TimePlotOptions, DominanceStyle {
  /** Shares stacked up to 100 (default), or a line for each on a scale that fits them. */
  readonly type?: 'area' | 'lines';
  /** Write the symbols on the areas when there is room (default true). */
  readonly labels?: boolean;
}

export type DominanceHistoryEvents = TimePlotEvents<DominanceHistoryItem>;

const MAX_POINTS = 20_000;

const positive = (value: number | undefined) =>
  value !== undefined && value > 0 && Number.isFinite(value) ? value : 0;

/** Newest valid points, ascending, one per time, each adding up to 100. */
function cleanPoints({ assets, points }: DominanceHistoryData): DominanceHistoryItem[] {
  const byTime = new Map<number, DominanceHistoryItem>();
  for (const point of points) {
    const { time, total } = point;
    const raw = assets.map((_, i) => positive(point.shares[i]));
    const sum = raw.reduce((a, b) => a + b, 0);
    const others = point.others === undefined ? Math.max(0, 100 - sum) : positive(point.others);
    const all = sum + others;
    if (!(Math.abs(time) <= 8.64e15 && all > 0 && Number.isFinite(all))) continue;
    const scaled = (share: number) => (Math.abs(all - 100) < 1e-9 ? share : (100 * share) / all);
    byTime.set(time, {
      time,
      shares: raw.map(scaled),
      others: scaled(others),
      total: positive(total) || null,
    });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time).slice(-MAX_POINTS);
}

/**
 * Shares of the largest assets and of everything else over time, as stacked areas or lines. Use
 * `createDominanceHistory`.
 */
export class DominanceHistory extends TimePlotView<DominanceHistoryItem, DominanceHistoryEvents> {
  private dominanceOptions: DominanceHistoryOptions;
  private assets: readonly { symbol: string; name: string; color: string | undefined }[] = [];
  /** Whether anything belongs to the others. */
  private rest = false;

  constructor(container: HTMLElement, options: DominanceHistoryOptions = {}) {
    super(container, checkDominanceStyle(options));
    this.dominanceOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<DominanceHistoryOptions>): void {
    const options = checkDominanceStyle({ ...this.dominanceOptions, ...patch });
    super.applyOptions(patch);
    this.dominanceOptions = options;
  }

  setData(data: DominanceHistoryData): void {
    this.assertAlive();
    const assets = data.assets.slice(0, MAX_NAMED);
    const points = cleanPoints({ assets, points: data.points });
    this.assets = assets.map((a) => ({
      symbol: safeText(a.symbol, 40),
      name: safeText(a.name, 60),
      color: a.color,
    }));
    this.rest = points.some((p) => p.others > 1e-9);
    this.setSeries(points);
  }

  /** y of a share (0 to 100) in CSS px, after layout. */
  valueToY(share: number): number {
    this.render();
    return this.y(share, this.domain());
  }

  private get lines(): boolean {
    return this.dominanceOptions.type === 'lines';
  }

  /** Lowest and highest share on the scale. */
  private domain(): readonly [number, number] {
    if (!this.lines) return [0, 100];
    let min = 100;
    let max = 0;
    for (const item of this.visible)
      for (const share of this.sharesOf(item)) {
        if (share < min) min = share;
        if (share > max) max = share;
      }
    if (min > max) return [0, 100];
    const room = (max - min) * 0.06 || 1;
    return [Math.max(0, min - room), Math.min(100, max + room)];
  }

  private y(share: number, [min, max]: readonly [number, number]): number {
    return this.plot.y + ((max - share) / (max - min)) * this.plot.height;
  }

  /** Shares of the parts drawn, the others last. */
  private sharesOf(item: DominanceHistoryItem): readonly number[] {
    return this.rest ? [...item.shares, item.others] : item.shares;
  }

  private othersName(): string {
    return safeText(this.dominanceOptions.othersLabel, 40) || this.t('overview.dominance.others');
  }

  /** Names of the parts drawn, the others last. */
  private names(): string[] {
    return [...this.assets.map((a) => a.symbol), ...(this.rest ? [this.othersName()] : [])];
  }

  private colors(): string[] {
    return dominanceColors(this.theme, this.assets, this.dominanceOptions);
  }

  private text(share: number): string {
    return this.digits(shareText(share, this.dominanceOptions));
  }

  private totalText(total: number | null): string {
    return total === null ? '' : this.digits(marketCapText(total, this.dominanceOptions));
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.dominance.history');
  }

  protected override summary(): string {
    const last = this.newest();
    return last
      ? this.list(
          this.assets.slice(0, 3).map((a, i) => `${a.symbol} ${this.text(last.shares[i]!)}`),
        )
      : this.t('overview.noData');
  }

  protected override legendItems(): readonly PlotLegendItem[] {
    const last = this.newest();
    if (!last || this.options.legend === false) return [];
    const colors = this.colors();
    const shares = this.sharesOf(last);
    return this.names().map((name, i) => ({
      label: `${name}  ${this.text(shares[i]!)}`,
      color: colors[i]!,
    }));
  }

  protected axisWidths(): { left: number; right: number } {
    const widest = Math.max(...this.domain().map((v) => this.axisText(Math.round(v)).length));
    return { left: Math.round(widest * this.fontSize * 0.58 + 12), right: 10 };
  }

  /** A number of the scale, with as few decimals as it needs. */
  private axisText(share: number): string {
    return this.dominanceOptions.valueFormat
      ? this.text(share)
      : this.digits(`${Number(share.toFixed(4))}%`);
  }

  protected paintPlot(ctx: CanvasRenderingContext2D): void {
    const domain = this.domain();
    const colors = this.colors();
    if (this.lines) {
      this.paintScale(ctx, domain);
      const width = this.visible.length > this.plot.width ? 1.25 : 2;
      for (let i = this.names().length - 1; i >= 0; i--)
        this.paintLine(
          ctx,
          (p) => p.shares[i] ?? p.others,
          (share) => this.y(share, domain),
          colors[i]!,
          width,
        );
      return;
    }
    const xs = this.visible.map((p) => this.timeToX(p.time));
    const edges = this.stack(domain);
    for (const [from, to] of this.runs())
      for (let i = 1; i < edges.length; i++)
        this.paintLayer(ctx, xs, edges[i - 1]!, edges[i]!, from, to, colors[i - 1]!);
    // The grid lies on the areas, which cover the whole plot.
    this.paintScale(ctx, domain);
    if (this.dominanceOptions.labels !== false) this.paintLabels(ctx, xs, edges);
  }

  private paintScale(ctx: CanvasRenderingContext2D, domain: readonly [number, number]): void {
    const { x, width, height } = this.plot;
    const count = Math.max(1, Math.min(6, Math.floor(height / (this.fontSize * 3))));
    ctx.font = this.font(0.92);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tick of valueTicks(...domain, count)) {
      const y = Math.round(this.y(tick, domain));
      ctx.fillStyle = withAlpha(this.theme.textColor, 0.14);
      ctx.fillRect(x, y, width, 1);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, this.axisText(tick), x - 6, y);
    }
  }

  /** y of the edges between the parts for each visible day: the bottom first, then the top of every part. */
  private stack(domain: readonly [number, number]): number[][] {
    const edges: number[][] = [
      this.visible.map(() => this.y(0, domain)),
      ...this.names().map(() => []),
    ];
    for (const item of this.visible) {
      let sum = 0;
      this.sharesOf(item).forEach((share, i) => {
        sum += share;
        edges[i + 1]!.push(this.y(Math.min(100, sum), domain));
      });
    }
    return edges;
  }

  private paintLayer(
    ctx: CanvasRenderingContext2D,
    xs: readonly number[],
    bottom: readonly number[],
    top: readonly number[],
    from: number,
    to: number,
    color: string,
  ): void {
    // A lone day is a narrow strip.
    const lone = from === to ? 1.5 : 0;
    ctx.beginPath();
    ctx.moveTo(xs[from]! - lone, top[from]!);
    for (let i = from + 1; i <= to; i++) ctx.lineTo(xs[i]!, top[i]!);
    ctx.lineTo(xs[to]! + lone, top[to]!);
    ctx.lineTo(xs[to]! + lone, bottom[to]!);
    for (let i = to - 1; i >= from; i--) ctx.lineTo(xs[i]!, bottom[i]!);
    ctx.lineTo(xs[from]! - lone, bottom[from]!);
    ctx.closePath();
    ctx.fillStyle = withAlpha(color, 0.85);
    ctx.fill();
    // A thin line in the background colour keeps neighbours apart.
    ctx.strokeStyle = this.theme.background;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(xs[from]! - lone, bottom[from]!);
    for (let i = from; i <= to; i++) ctx.lineTo(xs[i]!, bottom[i]!);
    ctx.stroke();
  }

  /** Symbols on plates near the newest day, where their area is high enough for them. */
  private paintLabels(
    ctx: CanvasRenderingContext2D,
    xs: readonly number[],
    edges: readonly (readonly number[])[],
  ): void {
    const { x, width } = this.plot;
    const height = this.fontSize * 1.5;
    ctx.font = this.font(0.92);
    ctx.textAlign = 'center';
    this.names().forEach((name, i) => {
      const text = this.fitText(ctx, name, width / 4);
      if (!text) return;
      const wide = ctx.measureText(text).width + 8;
      const right = x + width - 12;
      let top = -Infinity;
      let bottom = Infinity;
      for (let day = xs.length - 1; day >= 0; day--) {
        top = Math.max(top, edges[i + 1]![day]!);
        bottom = Math.min(bottom, edges[i]![day]!);
        if (xs[day]! <= right - wide) break;
      }
      if (bottom - top < height + 4) return;
      const middle = (top + bottom) / 2;
      ctx.fillStyle = withAlpha(this.theme.background, 0.88);
      ctx.fillRect(right - wide, middle - height / 2, wide, height);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, text, right - wide / 2, middle);
    });
  }

  protected paintMarkers(
    ctx: CanvasRenderingContext2D,
    item: DominanceHistoryItem,
    x: number,
  ): void {
    const domain = this.domain();
    const colors = this.colors();
    let sum = 0;
    this.sharesOf(item).forEach((share, i) => {
      sum += share;
      // The top of the stack is always 100.
      if (share <= 0 || (!this.lines && sum > 100 - 1e-6)) return;
      const y = this.y(this.lines ? share : sum, domain);
      this.paintDot(ctx, x, y, this.theme.background, 5);
      this.paintDot(ctx, x, y, colors[i]!, 3.5);
    });
  }

  protected override card(item: DominanceHistoryItem): ViewCard {
    const colors = this.colors();
    const names = [
      ...this.assets.map(({ symbol, name }) => (name ? `${symbol} · ${name}` : symbol)),
      this.othersName(),
    ];
    return {
      title: this.dateText(item.time),
      rows: [
        ...this.sharesOf(item).map((share, i) => ({
          label: names[i]!,
          value: this.text(share),
          color: colors[i]!,
        })),
        ...(item.total === null
          ? []
          : [{ label: this.t('overview.dominance.total'), value: this.totalText(item.total) }]),
      ],
    };
  }

  protected describe(item: DominanceHistoryItem): string {
    const names = this.names();
    return this.list([
      this.dateText(item.time),
      ...this.sharesOf(item).map((share, i) => `${names[i]} ${this.text(share)}`),
    ]);
  }

  protected tooltipLines(item: DominanceHistoryItem): readonly string[] {
    return [this.dateText(item.time)];
  }

  protected table(): ViewTable {
    const limit = Math.max(0, Math.floor(this.options.tableLimit ?? 500));
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.sentiment.date'),
        ...this.names(),
        this.t('overview.dominance.total'),
      ],
      // Newest first: the limit leaves out the oldest days.
      rows: (limit ? this.visible.slice(-limit) : [])
        .map((item) => [
          this.dateText(item.time),
          ...this.sharesOf(item).map((share) => this.text(share)),
          this.totalText(item.total),
        ])
        .reverse(),
    };
  }
}

/** Creates a dominance history chart in `container`. */
export function createDominanceHistory(
  container: HTMLElement,
  options: DominanceHistoryOptions = {},
): DominanceHistory {
  return new DominanceHistory(container, options);
}
