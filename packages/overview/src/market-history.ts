import { createPriceFormatter, parseColor, safeText } from '@market-chart/core';
import { OverviewError } from './errors.js';
import { DAY_MS, valueTicks } from './ticks.js';
import { TimePlotView } from './time-plot.js';
import type { PlotLegendItem, TimePlotEvents, TimePlotOptions } from './time-plot.js';
import { withAlpha } from './view.js';
import type { ViewCard, ViewTable } from './view.js';

export interface MarketHistoryPoint {
  /** UTC time in milliseconds. */
  readonly time: number;
  readonly value: number;
  /** Drawn as a bar under the line. */
  readonly volume?: number | null;
}

/** What changed on a rebalancing day. */
export interface MarketRebalance {
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface MarketHistoryData {
  /** In any order, e.g. the result of `totalMarket` or the points of `indexOf`. The newest 20,000 are shown. */
  readonly points: readonly MarketHistoryPoint[];
  /** Days to mark, e.g. the rebalancing days of `indexOf`. */
  readonly rebalances?: readonly (MarketRebalance & { readonly time: number })[];
}

/** A point as hovered, focused or selected. */
export interface MarketHistoryItem {
  readonly time: number;
  readonly value: number;
  /** Change since the point before, in percent, or null. */
  readonly change: number | null;
  readonly volume: number | null;
  readonly rebalance: MarketRebalance | null;
}

export interface MarketHistoryOptions extends TimePlotOptions {
  /** A line with a light area under it (default), or only the line. */
  readonly type?: 'area' | 'line';
  /** `log` gives equal percentage changes equal heights; it leaves out values that are not positive. */
  readonly scale?: 'linear' | 'log';
  /** Colour of the line: `#rgb`, `#rrggbb` or `rgb()` (default: the theme's line colour). */
  readonly color?: string;
  /** Colour of the volume bars (default: grey). */
  readonly volumeColor?: string;
  /** Height of the volume bars as a share of the plot, 0 (none) to 0.6 (default 0.22). */
  readonly volumeHeight?: number;
  /** Name of the line (default "Total market cap" or "Market index"). */
  readonly valueLabel?: string;
  /** Name of the bars (default "Volume"). */
  readonly volumeLabel?: string;
  /** Writes a value (default: short, such as 2.31T, for totals and two decimals for an index). */
  readonly valueFormat?: (value: number) => string;
  /** Writes a volume (default: short, such as 98.5B). */
  readonly volumeFormat?: (volume: number) => string;
  /** Mark the rebalancing days (default true). */
  readonly markers?: boolean;
}

export type MarketHistoryEvents = TimePlotEvents<MarketHistoryItem>;

const MAX_POINTS = 20_000;
/** Space between the line and the bars. */
const PANE_GAP = 8;
/** Symbols of a rebalancing named in the card; the announcement and the table have up to 20. */
const CARD_SYMBOLS = 3;
const MAX_SYMBOLS = 20;

function checkHistory(options: MarketHistoryOptions): MarketHistoryOptions {
  const { volumeHeight } = options;
  if (volumeHeight !== undefined && !(volumeHeight >= 0 && volumeHeight <= 0.6))
    throw new OverviewError('volumeHeight must be a number from 0 to 0.6');
  for (const key of ['color', 'volumeColor'] as const) {
    const color = options[key];
    if (color !== undefined && !parseColor(color))
      throw new OverviewError(`${key} must be a #rgb, #rrggbb or rgb() colour`);
  }
  return options;
}

/** A value over time with volume bars under it and marked days. Subclasses give it a name and a number format. */
abstract class MarketHistory extends TimePlotView<MarketHistoryItem, MarketHistoryEvents> {
  private marketOptions: MarketHistoryOptions;
  private data: MarketHistoryData = { points: [] };
  private traded = false;

  constructor(container: HTMLElement, options: MarketHistoryOptions = {}) {
    super(container, checkHistory(options));
    this.marketOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<MarketHistoryOptions>): void {
    const options = checkHistory({ ...this.marketOptions, ...patch });
    super.applyOptions(patch);
    this.marketOptions = options;
    if ('scale' in patch) this.build();
  }

  setData(data: MarketHistoryData): void {
    this.assertAlive();
    this.data = data;
    this.build();
  }

  /** y of a value in CSS px, after layout. */
  valueToY(value: number): number {
    this.render();
    return this.y(value, this.domain());
  }

  /** A value in Latin digits with up to `precision` decimals. */
  protected abstract format(value: number, precision: number): string;

  private build(): void {
    const byTime = new Map<number, MarketHistoryPoint>();
    for (const point of this.data.points)
      if (
        Math.abs(point.time) <= 8.64e15 &&
        Number.isFinite(point.value) &&
        (point.value > 0 || !this.log)
      )
        byTime.set(point.time, point);
    const points = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-MAX_POINTS);
    const marked = new Map(
      this.data.rebalances?.map((r) => [
        Math.floor(r.time / DAY_MS),
        {
          added: r.added.map((s) => safeText(s, 40)),
          removed: r.removed.map((s) => safeText(s, 40)),
        },
      ]),
    );
    const items = points.map(({ time, value, volume }, i): MarketHistoryItem => {
      const before = points[i - 1]?.value ?? 0;
      return {
        time,
        value,
        change: before > 0 ? (value / before - 1) * 100 : null,
        volume: volume && volume > 0 && Number.isFinite(volume) ? volume : null,
        rebalance: marked.get(Math.floor(time / DAY_MS)) ?? null,
      };
    });
    this.traded = items.some((i) => i.volume !== null);
    this.setSeries(items);
  }

  // ───────────────────────────── values and texts ─────────────────────────────

  private get log(): boolean {
    return this.marketOptions.scale === 'log';
  }

  /** Share of the plot taken by the bars. */
  private get bars(): number {
    return this.traded ? (this.marketOptions.volumeHeight ?? 0.22) : 0;
  }

  /** Height of the plot above the bars. */
  private lineHeight(): number {
    const { height } = this.plot;
    return this.bars ? Math.max(0, height * (1 - this.bars) - PANE_GAP) : height;
  }

  /** Lowest and highest value on the scale. */
  private domain(): readonly [number, number] {
    let min = Infinity;
    let max = -Infinity;
    for (const { value } of this.visible) {
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (min > max) return [1, 2];
    if (this.log) {
      const room = (max / min) ** 0.08 > 1.001 ? (max / min) ** 0.08 : 1.01;
      return [min / room, max * room];
    }
    const room = (max - min) * 0.08 || Math.abs(max) * 0.01 || 1;
    // Room below never takes a positive value below zero.
    return [min >= 0 ? Math.max(0, min - room) : min - room, max + room];
  }

  private y(value: number, [min, max]: readonly [number, number]): number {
    const t = this.log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
    return this.plot.y + (1 - t) * this.lineHeight();
  }

  /** Round numbers on the scale with their texts, all different. */
  private ticks(domain: readonly [number, number]): { value: number; text: string }[] {
    const [min, max] = domain;
    const count = Math.max(2, Math.min(7, Math.floor(this.lineHeight() / (this.fontSize * 3))));
    let values = valueTicks(min, max, count);
    if (this.log && max / min > 5) {
      const powers: number[] = [];
      for (let p = Math.floor(Math.log10(min)); p <= Math.log10(max) && powers.length < 60; p++)
        for (const n of [1, 2, 5]) {
          const value = n * 10 ** p;
          if (value >= min && value <= max) powers.push(value);
        }
      const every = Math.ceil(powers.length / count / 3) * 3;
      values = powers.length <= count ? powers : powers.filter((_, i) => i % every === 0);
    }
    const own = this.marketOptions.valueFormat;
    for (let precision = 2; ; precision++) {
      const texts = values.map((v) =>
        own ? this.valueText(v) : this.digits(this.format(v, precision)),
      );
      const distinct = new Set(texts).size === texts.length;
      if (distinct || own || precision >= 8)
        return values
          .map((value, i) => ({ value, text: texts[i]! }))
          .filter(({ text }, i) => texts.indexOf(text) === i);
    }
  }

  private valueText(value: number): string {
    const own = this.marketOptions.valueFormat;
    return this.digits(own ? safeText(own(value), 40) : this.format(value, 2));
  }

  private volumeText(volume: number | null): string {
    if (volume === null) return '';
    const own = this.marketOptions.volumeFormat;
    return this.digits(own ? safeText(own(volume), 40) : compact(volume, 2));
  }

  private valueName(): string {
    return safeText(this.marketOptions.valueLabel, 60) || this.kind();
  }

  private volumeName(): string {
    return safeText(this.marketOptions.volumeLabel, 60) || this.t('overview.volume');
  }

  private get lineColor(): string {
    return this.marketOptions.color ?? this.theme.lineColor;
  }

  private get volumeColor(): string {
    return this.marketOptions.volumeColor ?? withAlpha(this.theme.textColor, 0.38);
  }

  private changeText(change: number | null): string {
    return change === null ? '' : this.percent(change);
  }

  /** What changed on a rebalancing day, as labels and lists of symbols. */
  private rebalanceRows({ added, removed }: MarketRebalance, limit: number) {
    return (
      [
        ['overview.market.added', added],
        ['overview.market.removed', removed],
      ] as const
    )
      .filter(([, symbols]) => symbols.length)
      .map(([key, symbols]) => {
        const more = symbols.length - limit;
        const text = this.list(symbols.slice(0, limit));
        return {
          label: this.t(key),
          value: more > 0 ? `${text} ${this.digits(`+${more}`)}` : text,
        };
      });
  }

  private rebalanceText(item: MarketHistoryItem): string {
    return item.rebalance
      ? this.list([
          this.t('overview.market.rebalanced'),
          ...this.rebalanceRows(item.rebalance, MAX_SYMBOLS).map((r) => `${r.label} ${r.value}`),
        ])
      : '';
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected override summary(): string {
    const last = this.newest();
    return last
      ? this.list([this.valueText(last.value), this.changeText(last.change)])
      : this.t('overview.noData');
  }

  protected override legendItems(): readonly PlotLegendItem[] {
    const last = this.newest();
    if (!last || this.options.legend === false) return [];
    return [
      { label: `${this.valueName()}  ${this.valueText(last.value)}`, color: this.lineColor },
      ...(this.bars && last.volume !== null
        ? [
            {
              label: `${this.volumeName()}  ${this.volumeText(last.volume)}`,
              color: this.volumeColor,
            },
          ]
        : []),
    ];
  }

  protected axisWidths(): { left: number; right: number } {
    const font = this.font(0.92);
    const texts = [
      ...this.domain().map((v) => this.valueText(v)),
      ...this.ticks(this.domain()).map((t) => t.text),
      this.volumeText(this.highestVolume()),
    ];
    return {
      left: Math.round(Math.max(...texts.map((t) => this.textWidth(t, font))) + 14),
      right: 10,
    };
  }

  private highestVolume(): number | null {
    let max = 0;
    if (this.bars) for (const { volume } of this.visible) if (volume && volume > max) max = volume;
    return max || null;
  }

  protected paintPlot(ctx: CanvasRenderingContext2D): void {
    const { x, width } = this.plot;
    const domain = this.domain();
    ctx.font = this.font(0.92);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const { value, text } of this.ticks(domain)) {
      const y = Math.round(this.y(value, domain));
      ctx.fillStyle = withAlpha(this.theme.textColor, 0.1);
      ctx.fillRect(x, y, width, 1);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, text, x - 6, y);
    }
    if (this.marketOptions.type !== 'line') this.paintArea(ctx, domain);
    const thin = this.visible.length > width;
    this.paintLine(
      ctx,
      (p) => p.value,
      (v) => this.y(v, domain),
      this.lineColor,
      thin ? 1.25 : 2,
    );
    if (this.marketOptions.markers !== false) this.paintRebalances(ctx);
    this.paintVolumes(ctx);
  }

  private paintArea(ctx: CanvasRenderingContext2D, domain: readonly [number, number]): void {
    const bottom = this.plot.y + this.lineHeight();
    ctx.fillStyle = withAlpha(this.lineColor, 0.14);
    for (const [from, to] of this.runs()) {
      if (from === to) continue;
      ctx.beginPath();
      ctx.moveTo(this.timeToX(this.visible[from]!.time), bottom);
      for (let i = from; i <= to; i++) {
        const { time, value } = this.visible[i]!;
        ctx.lineTo(this.timeToX(time), this.y(value, domain));
      }
      ctx.lineTo(this.timeToX(this.visible[to]!.time), bottom);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** Small triangles under the line; none when they would touch each other. */
  private paintRebalances(ctx: CanvasRenderingContext2D): void {
    const marked = this.visible.filter((p) => p.rebalance);
    if (!marked.length || this.plot.width / marked.length < 10) return;
    const bottom = this.plot.y + this.lineHeight();
    ctx.fillStyle = this.theme.textColor;
    for (const { time } of marked) {
      const x = this.timeToX(time);
      ctx.beginPath();
      ctx.moveTo(x, bottom - 6);
      ctx.lineTo(x + 4, bottom);
      ctx.lineTo(x - 4, bottom);
      ctx.closePath();
      ctx.fill();
    }
  }

  private paintVolumes(ctx: CanvasRenderingContext2D): void {
    const highest = this.highestVolume();
    if (!highest) return;
    const { x, y, width, height } = this.plot;
    const tall = height * this.bars;
    const bottom = y + height;
    const first = this.visible[0]!.time;
    const step = this.timeToX(first + this.step) - this.timeToX(first);
    const wide = Math.max(1, Math.min(24, step * 0.7));
    // With several points to a pixel, the highest of them is drawn.
    const columns = new Map<number, number>();
    for (const { time, volume } of this.visible) {
      if (volume === null) continue;
      const at = step < 1.5 ? Math.round(this.timeToX(time)) : this.timeToX(time);
      columns.set(at, Math.max(columns.get(at) ?? 0, volume));
    }
    ctx.fillStyle = this.volumeColor;
    for (const [at, volume] of columns) {
      const left = Math.max(x, at - wide / 2);
      const bar = Math.max(1, (volume / highest) * tall);
      ctx.fillRect(left, bottom - bar, Math.min(x + width, at + wide / 2) - left, bar);
    }
    if (tall < this.fontSize * 1.5) return;
    ctx.font = this.font(0.92);
    ctx.textAlign = 'right';
    ctx.fillStyle = this.theme.textColor;
    this.drawText(ctx, this.volumeText(highest), x - 6, bottom - tall + this.fontSize / 2);
  }

  protected paintMarkers(ctx: CanvasRenderingContext2D, item: MarketHistoryItem, x: number): void {
    const y = this.y(item.value, this.domain());
    this.paintDot(ctx, x, y, this.theme.background, 6);
    this.paintDot(ctx, x, y, this.lineColor, 4);
    this.paintTag(ctx, this.valueText(item.value), this.plot.x - 2, y, 'right');
  }

  protected override card(item: MarketHistoryItem): ViewCard {
    const first = this.visible[0];
    const since = first && first.value > 0 && first.time < item.time ? first : null;
    const total = since ? (item.value / since.value - 1) * 100 : null;
    const { rebalance } = item;
    return {
      title: this.dateText(item.time),
      ...(rebalance ? { subtitle: this.t('overview.market.rebalanced') } : {}),
      headline: this.valueText(item.value),
      badge:
        item.change === null
          ? null
          : { text: this.changeText(item.change), tone: this.toneOf(item.change) },
      rows: [
        ...(this.bars && item.volume !== null
          ? [{ label: this.volumeName(), value: this.volumeText(item.volume) }]
          : []),
        ...(since
          ? [
              {
                label: this.t('overview.market.since', { date: this.dateText(since.time) }),
                value: this.changeText(total),
                tone: this.toneOf(total),
              },
            ]
          : []),
        ...(rebalance ? this.rebalanceRows(rebalance, CARD_SYMBOLS) : []),
      ],
    };
  }

  protected describe(item: MarketHistoryItem): string {
    return this.list([
      this.dateText(item.time),
      this.valueText(item.value),
      this.changeText(item.change),
      this.bars && item.volume !== null
        ? `${this.volumeName()} ${this.volumeText(item.volume)}`
        : '',
      this.rebalanceText(item),
    ]);
  }

  protected tooltipLines(item: MarketHistoryItem): readonly string[] {
    return [this.dateText(item.time), this.valueText(item.value)];
  }

  protected table(): ViewTable {
    const limit = Math.max(0, Math.floor(this.options.tableLimit ?? 500));
    const volumes = this.bars > 0;
    const marked = this.visible.some((p) => p.rebalance);
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.sentiment.date'),
        this.valueName(),
        this.t('overview.change'),
        ...(volumes ? [this.volumeName()] : []),
        ...(marked ? [this.t('overview.market.rebalanced')] : []),
      ],
      // Newest first: the limit leaves out the oldest points.
      rows: (limit ? this.visible.slice(-limit) : [])
        .map((item) => [
          this.dateText(item.time),
          this.valueText(item.value),
          this.changeText(item.change),
          ...(volumes ? [this.volumeText(item.volume)] : []),
          ...(marked ? [this.rebalanceText(item)] : []),
        ])
        .reverse(),
    };
  }
}

/** A short number such as 2.31T. */
const compact = (value: number, precision: number) =>
  createPriceFormatter({ type: 'volume', precision })(value);

/** Total market cap over time with volume bars. Use `createTotalMarket`. */
export class TotalMarketChart extends MarketHistory {
  protected kind(): string {
    return this.t('overview.dominance.total');
  }

  protected format(value: number, precision: number): string {
    return compact(value, precision);
  }
}

/** A market index over time with its rebalancing days. Use `createMarketIndex`. */
export class MarketIndexChart extends MarketHistory {
  protected kind(): string {
    return this.t('overview.market.index');
  }

  protected format(value: number, precision: number): string {
    return createPriceFormatter({ type: 'price', precision })(value);
  }
}

/** Creates a chart of the total market cap in `container`. */
export function createTotalMarket(
  container: HTMLElement,
  options: MarketHistoryOptions = {},
): TotalMarketChart {
  return new TotalMarketChart(container, options);
}

/** Creates a chart of a market index in `container`. */
export function createMarketIndex(
  container: HTMLElement,
  options: MarketHistoryOptions = {},
): MarketIndexChart {
  return new MarketIndexChart(container, options);
}
