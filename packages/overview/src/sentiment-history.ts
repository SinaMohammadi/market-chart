import { createPriceFormatter, safeText } from '@market-chart/core';
import type { PriceFormat } from '@market-chart/core';
import { valueOf } from './correlation.js';
import type { PriceSeries } from './correlation.js';
import { cleanSentiment } from './sentiment.js';
import type { SentimentPoint, SentimentRange } from './sentiment.js';
import {
  bandIndex,
  bandLabel,
  checkSentimentStyle,
  edgeText,
  roundSentiment,
  sentimentColors,
  sentimentScale,
  sentimentText,
  sentimentTone,
} from './sentiment-style.js';
import type { ResolvedScale, SentimentStyle } from './sentiment-style.js';
import { DAY_MS, medianStep, valueTicks } from './ticks.js';
import { TimePlotView } from './time-plot.js';
import type { PlotLegendItem, TimePlotEvents, TimePlotOptions } from './time-plot.js';
import { withAlpha } from './view.js';
import type { ViewCard, ViewTable } from './view.js';

export interface SentimentHistoryData {
  /** Values from 0 to 100 (or inside `range`) in any order, e.g. the result of `sentimentIndex`. The newest 20,000 are shown. */
  readonly points: readonly SentimentPoint[];
  /** A price drawn on a second scale: points or bars (by their close). */
  readonly price?: PriceSeries;
}

/** A value of the history as hovered, focused or selected. */
export interface SentimentHistoryItem {
  /** UTC time in milliseconds. */
  readonly time: number;
  readonly value: number;
  /** Key of the band of the value as shown (rounded to `decimals`). */
  readonly band: string;
  /** Price at that time, or null. */
  readonly price: number | null;
}

export interface SentimentHistoryOptions extends TimePlotOptions, SentimentStyle {
  /** Name of the price in the legend and the card (default "Price"). */
  readonly priceLabel?: string;
  /** Price labels (default: 2 decimals). */
  readonly priceFormat?: PriceFormat;
  /** Colour of the sentiment line (default: the theme's text colour). */
  readonly lineColor?: string;
  /** Colour of the price line (default: the theme's line colour). */
  readonly priceColor?: string;
}

export type SentimentHistoryEvents = TimePlotEvents<SentimentHistoryItem>;

const MAX_POINTS = 20_000;
/** A value without a price of its own takes one up to this many days older (a weekend or a holiday). */
const MAX_GAP_DAYS = 4;

/** Newest valid points, ascending, one per time. */
function cleanPoints(points: readonly SentimentPoint[], range: SentimentRange): SentimentPoint[] {
  const byTime = new Map<number, number>();
  for (const { time, value } of points) {
    const clean = cleanSentiment(value, range);
    if (clean !== null && Math.abs(time) <= 8.64e15) byTime.set(time, clean);
  }
  return [...byTime]
    .map(([time, value]) => ({ time, value }))
    .sort((a, b) => a.time - b.time)
    .slice(-MAX_POINTS);
}

/**
 * Price for each point: for daily values the last one of the same UTC day (a bar may be stamped later that
 * day), for closer values the last one up to that time.
 */
function pricesAt(points: readonly SentimentPoint[], price: PriceSeries): (number | null)[] {
  const known = price
    .map((p) => ({ time: p.time, value: valueOf(p) }))
    .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
    .sort((a, b) => a.time - b.time);
  const daily = medianStep(points.map((p) => p.time)) >= DAY_MS;
  let next = 0;
  return points.map(({ time }) => {
    const until = daily ? (Math.floor(time / DAY_MS) + 1) * DAY_MS - 1 : time;
    while (next < known.length && known[next]!.time <= until) next++;
    const last = known[next - 1];
    return last && last.time > until - (MAX_GAP_DAYS + 1) * DAY_MS ? last.value : null;
  });
}

/**
 * A 0 to 100 sentiment value over time with its five bands shaded behind it and, if wanted, a price on a second
 * scale. Use `createSentimentHistory`.
 */
export class SentimentHistory extends TimePlotView<SentimentHistoryItem, SentimentHistoryEvents> {
  private historyOptions: SentimentHistoryOptions;
  private scale: ResolvedScale;
  private data: SentimentHistoryData = { points: [] };
  private priced = false;

  constructor(container: HTMLElement, options: SentimentHistoryOptions = {}) {
    super(container, checkSentimentStyle(options));
    this.historyOptions = options;
    this.scale = sentimentScale(options);
    this.ready();
  }

  override applyOptions(patch: Partial<SentimentHistoryOptions>): void {
    const options = { ...this.historyOptions, ...patch };
    const scale = sentimentScale(options);
    super.applyOptions(patch);
    this.historyOptions = options;
    this.scale = scale;
    if (['range', 'bands', 'bounds', 'decimals'].some((key) => key in patch)) this.build();
  }

  setData(data: SentimentHistoryData): void {
    this.assertAlive();
    this.data = data;
    this.build();
  }

  /** y of a value of the scale in CSS px (after layout). */
  valueToY(value: number): number {
    this.render();
    return this.y(value);
  }

  private build(): void {
    const { min, max, bands } = this.scale;
    const points = cleanPoints(this.data.points, [min, max]);
    const prices = pricesAt(points, this.data.price ?? []);
    this.priced = prices.some((p) => p !== null);
    this.setSeries(
      points.map(({ time, value }, i) => ({
        time,
        value,
        band: bands[bandIndex(this.scale, roundSentiment(value, this.historyOptions))]!.key,
        price: prices[i] ?? null,
      })),
    );
  }

  private y(value: number): number {
    const { min, max } = this.scale;
    return this.plot.y + ((max - value) / (max - min)) * this.plot.height;
  }

  private hasPrice(): boolean {
    return this.priced;
  }

  /** Lowest and highest price shown, with a little room around them; null without prices. */
  private priceRange(): { min: number; max: number } | null {
    let min = Infinity;
    let max = -Infinity;
    for (const { price } of this.visible) {
      if (price === null) continue;
      if (price < min) min = price;
      if (price > max) max = price;
    }
    if (min > max) return null;
    const room = (max - min) * 0.06 || Math.abs(max) * 0.01 || 1;
    return { min: min - room, max: max + room };
  }

  private priceToY(price: number, range: { min: number; max: number }): number {
    const t = (price - range.min) / (range.max - range.min);
    return this.plot.y + (1 - t) * this.plot.height;
  }

  private valueText(value: number): string {
    return this.digits(sentimentText(value, this.historyOptions));
  }

  private priceText(price: number | null): string {
    if (price === null) return '';
    const format = this.historyOptions.priceFormat ?? { type: 'price', precision: 2 };
    return this.digits(createPriceFormatter(format)(price));
  }

  private priceName(): string {
    return safeText(this.historyOptions.priceLabel, 40) || this.t('overview.price');
  }

  private bandOf(key: string): number {
    return this.scale.bands.findIndex((b) => b.key === key);
  }

  private bandName(key: string): string {
    const band = this.scale.bands[this.bandOf(key)];
    return band ? bandLabel(band, (k) => this.t(k)) : '';
  }

  /** Ends of the bands, lowest first. */
  private edges(): number[] {
    return [...this.scale.bands.map((b) => b.from), this.scale.max];
  }

  private get lineColor(): string {
    return this.historyOptions.lineColor ?? this.theme.textColor;
  }

  private get priceColor(): string {
    return this.historyOptions.priceColor ?? this.theme.lineColor;
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.sentiment.history');
  }

  /** Name of the value in the legend. */
  protected seriesName(): string {
    return this.t('overview.sentiment.name');
  }

  protected override summary(): string {
    const last = this.newest();
    return last
      ? this.list([this.valueText(last.value), this.bandName(last.band)])
      : this.t('overview.noData');
  }

  protected override legendItems(): readonly PlotLegendItem[] {
    return this.hasPrice()
      ? [
          { label: this.seriesName(), color: this.lineColor },
          { label: this.priceName(), color: this.priceColor },
        ]
      : [];
  }

  protected axisWidths(): { left: number; right: number } {
    const range = this.priceRange();
    const longest = range
      ? Math.max(this.priceText(range.min).length, this.priceText(range.max).length)
      : 0;
    const widest = Math.max(
      ...this.edges().map((e) => edgeText(e, this.historyOptions).length),
      ...[this.scale.min, this.scale.max].map((v) => this.valueText(v).length),
    );
    return {
      left: Math.round(this.fontSize * (2.6 + Math.max(0, widest - 3) * 0.58)),
      right: range ? Math.round(longest * this.fontSize * 0.58 + 14) : 10,
    };
  }

  protected paintPlot(ctx: CanvasRenderingContext2D): void {
    const { x, width, height } = this.plot;
    const theme = this.theme;
    const edges = this.edges();
    const colors = sentimentColors(theme, this.scale);
    const highest = colors.length - 1;
    const font = this.fontSize;
    ctx.font = this.font(0.92);
    ctx.textBaseline = 'middle';
    colors.forEach((color, i) => {
      const top = this.y(edges[i + 1]!);
      const bottom = this.y(edges[i]!);
      ctx.fillStyle = withAlpha(color, 0.16);
      // A 1 px gap keeps neighbouring bands apart.
      ctx.fillRect(
        x,
        top + (i < highest ? 1 : 0),
        width,
        Math.max(0, bottom - top - (i < highest ? 1 : 0)),
      );
    });
    ctx.fillStyle = theme.textColor;
    ctx.textAlign = 'right';
    let last = Infinity;
    for (const edge of edges) {
      const at = this.y(edge);
      // Skips a number that would touch the one below it.
      if (last - at < font) continue;
      last = at;
      this.drawText(ctx, this.digits(edgeText(edge, this.historyOptions)), x - 6, at);
    }
    // More than one value per pixel: thinner lines keep the swings apart.
    const dense = this.visible.length > width;
    const range = this.priceRange();
    if (range) {
      ctx.textAlign = 'left';
      for (const tick of valueTicks(range.min, range.max, Math.floor(height / (font * 3))))
        this.drawText(ctx, this.priceText(tick), x + width + 8, this.priceToY(tick, range));
      this.paintLine(
        ctx,
        (p) => p.price,
        (price) => this.priceToY(price, range),
        this.priceColor,
        dense ? 1 : 1.5,
      );
    }
    this.paintLine(
      ctx,
      (p) => p.value,
      (v) => this.y(v),
      this.lineColor,
      dense ? 1.25 : 2,
    );
    this.paintBandNames(ctx, edges);
  }

  /** Names on small plates over the lines; a narrow plot has no room for them (the card names the band). */
  private paintBandNames(ctx: CanvasRenderingContext2D, edges: readonly number[]): void {
    const { x, width } = this.plot;
    const font = this.fontSize;
    if (width < font * 24) return;
    ctx.textAlign = 'left';
    this.scale.bands.forEach((band, i) => {
      const top = this.y(edges[i + 1]!);
      const bottom = this.y(edges[i]!);
      if (bottom - top < font * 1.8) return;
      const name = this.fitText(ctx, this.bandName(band.key), width / 2);
      if (!name) return;
      const middle = (top + bottom) / 2;
      ctx.fillStyle = withAlpha(this.theme.background, 0.88);
      ctx.fillRect(x + 4, middle - font * 0.75, ctx.measureText(name).width + 8, font * 1.5);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, name, x + 8, middle);
    });
  }

  protected paintMarkers(
    ctx: CanvasRenderingContext2D,
    item: SentimentHistoryItem,
    x: number,
  ): void {
    const { x: left, width } = this.plot;
    const mark = (y: number, color: string) => {
      this.paintDot(ctx, x, y, this.theme.background, 6);
      this.paintDot(ctx, x, y, color, 4);
    };
    const range = this.priceRange();
    if (range && item.price !== null) {
      const y = this.priceToY(item.price, range);
      mark(y, this.priceColor);
      this.paintTag(ctx, this.priceText(item.price), left + width + 3, y, 'left');
    }
    const y = this.y(item.value);
    mark(y, this.lineColor);
    this.paintTag(ctx, this.valueText(item.value), left - 2, y, 'right');
  }

  protected override card(item: SentimentHistoryItem): ViewCard {
    const index = this.bandOf(item.band);
    return {
      title: this.dateText(item.time),
      headline: this.valueText(item.value),
      badge: {
        text: this.bandName(item.band),
        tone: sentimentTone(this.scale, index),
        color: sentimentColors(this.theme, this.scale)[index]!,
      },
      rows:
        item.price === null ? [] : [{ label: this.priceName(), value: this.priceText(item.price) }],
    };
  }

  protected describe(item: SentimentHistoryItem): string {
    return this.list([
      this.dateText(item.time),
      this.valueText(item.value),
      this.bandName(item.band),
      item.price === null ? '' : `${this.priceName()} ${this.priceText(item.price)}`,
    ]);
  }

  protected tooltipLines(item: SentimentHistoryItem): readonly string[] {
    return [this.dateText(item.time), this.valueText(item.value), this.bandName(item.band)];
  }

  protected table(): ViewTable {
    const limit = Math.max(0, Math.floor(this.options.tableLimit ?? 500));
    const priced = this.hasPrice();
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.sentiment.date'),
        this.t('overview.value'),
        this.t('overview.sentiment.level'),
        ...(priced ? [this.priceName()] : []),
      ],
      // Newest first: the limit leaves out the oldest values.
      rows: (limit ? this.visible.slice(-limit) : [])
        .map((item) => [
          this.dateText(item.time),
          this.valueText(item.value),
          this.bandName(item.band),
          ...(priced ? [this.priceText(item.price)] : []),
        ])
        .reverse(),
    };
  }
}

/** Creates a sentiment history chart in `container`. */
export function createSentimentHistory(
  container: HTMLElement,
  options: SentimentHistoryOptions = {},
): SentimentHistory {
  return new SentimentHistory(container, options);
}
