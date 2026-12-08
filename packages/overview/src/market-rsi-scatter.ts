import { createPriceFormatter, safeText } from '@market-chart/core';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { MINUS } from './locale.js';
import { rsiBandsOf } from './market-rsi-gauge.js';
import type { MarketRsiStyle } from './market-rsi-gauge.js';
import { cleanSentiment } from './sentiment.js';
import {
  bandIndex,
  bandLabel,
  edgeText,
  roundSentiment,
  sentimentColors,
  sentimentDecimals,
  sentimentScale,
  sentimentText,
} from './sentiment-style.js';
import type { ResolvedScale, SentimentStyle } from './sentiment-style.js';
import { valueTicks } from './ticks.js';
import { CanvasView, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewTable,
  ViewTarget,
} from './view.js';

/** An asset of the scatter, e.g. from `marketRsi`. */
export interface MarketRsiScatterAsset {
  readonly symbol: string;
  /** Shown in the card. */
  readonly name?: string;
  /** 0 to 100, or inside `range`; other values are left out. */
  readonly rsi: number;
  /** An earlier value: the card shows the change since then. */
  readonly previous?: number | null;
  readonly marketCap?: number | null;
  /** Colour of the dot (default: that of its zone). */
  readonly color?: string;
}

export interface MarketRsiScatterData {
  /** At most 1,000 are drawn. */
  readonly assets: readonly MarketRsiScatterAsset[];
  /** Drawn as a line across the plot. */
  readonly average?: number | null;
}

/** A dot as hovered, focused or selected. */
export interface MarketRsiDot {
  readonly symbol: string;
  readonly name: string;
  readonly rsi: number;
  readonly previous: number | null;
  readonly marketCap: number | null;
  /** Key of the band of the value as shown (rounded to `decimals`): `oversold`, `neutral`, `overbought` or your own. */
  readonly band: string;
}

export interface MarketRsiScatterOptions extends OverviewViewOptions, MarketRsiStyle {
  /**
   * What places the dots from left to right: the market cap (default when every asset has one), the order given,
   * or a function. Assets without a value are left out.
   */
  readonly x?: 'marketCap' | 'order' | ((asset: MarketRsiScatterAsset) => number | null);
  /** Default `log` for market caps and `linear` for a function. `log` leaves out values that are not positive. */
  readonly xScale?: 'linear' | 'log';
  /** Name under the plot and in the card (default "Market cap", none for a function). */
  readonly xLabel?: string;
  /** Writes the numbers of that scale (default: short, such as 2.3B). */
  readonly xFormat?: (value: number) => string;
  /** Show only the part of the scale with zones' bounds and dots (default true), or all of it. */
  readonly fit?: boolean;
  /** Diameter of the dots in CSS px, 2 to 40 (default 9). */
  readonly dotSize?: number;
  /** Write symbols next to dots where there is room, the most extreme values first (default true). */
  readonly labels?: boolean;
  /** Name of the average (default "Average"). */
  readonly averageLabel?: string;
  /** Colour of the average's line (default: the theme's text colour). */
  readonly averageColor?: string;
}

export type MarketRsiScatterEvents = OverviewEvents<MarketRsiDot>;

const MAX_DOTS = 1000;
const PAD = 8;
/** Distance from a dot that still hits it. */
const REACH = 6;

interface Placed {
  readonly dot: MarketRsiDot;
  readonly color: string | undefined;
  /** Value on the horizontal scale. */
  readonly x: number;
}

interface LegendEntry {
  readonly band: number;
  readonly name: string;
  readonly count: string;
  readonly nameWidth: number;
  readonly width: number;
}

const compact = createPriceFormatter({ type: 'volume', precision: 2 });

const scaleOf = (options: MarketRsiScatterOptions) =>
  sentimentScale({ ...options, bands: rsiBandsOf(options) });

function checkScatter(options: MarketRsiScatterOptions): MarketRsiScatterOptions {
  scaleOf(options);
  const { dotSize } = options;
  if (dotSize !== undefined && !(dotSize >= 2 && dotSize <= 40))
    throw new OverviewError('dotSize must be a number from 2 to 40');
  return options;
}

const overlaps = (a: LayoutRect, b: LayoutRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Powers of ten between two positive numbers, with 2 and 5 times them on short scales. */
function logTicks(min: number, max: number, count: number): number[] {
  const decades = Math.log10(max / min);
  if (decades < 1) return valueTicks(min, max, count).filter((t) => t > 0);
  const every = Math.max(1, Math.ceil(decades / Math.max(1, count)));
  const parts = decades * 3 <= count ? [1, 2, 5] : [1];
  const ticks: number[] = [];
  for (let p = Math.floor(Math.log10(min)); p <= Math.log10(max) && ticks.length < 60; p++)
    if (p % every === 0)
      ticks.push(...parts.map((n) => n * 10 ** p).filter((t) => t >= min && t <= max));
  return ticks;
}

/**
 * The RSI of many assets as dots over shaded zones, placed by market cap, with their average as a line. Use
 * `createMarketRsiScatter`.
 */
export class MarketRsiScatter extends CanvasView<MarketRsiDot, MarketRsiScatterEvents> {
  private scatterOptions: MarketRsiScatterOptions;
  private scale: ResolvedScale;
  private data: MarketRsiScatterData = { assets: [] };
  private placed: readonly Placed[] = [];
  private byItem: ReadonlyMap<MarketRsiDot, Placed> = new Map();
  private average: number | null = null;
  private axis: 'marketCap' | 'order' | 'own' = 'order';
  private plot: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  private xDomain: readonly [number, number] = [0, 1];
  private yDomain: readonly [number, number] = [0, 100];
  private legend: readonly (readonly LegendEntry[])[] = [];
  private averagePlate: (LayoutRect & { readonly text: string }) | null = null;
  private names: readonly { readonly text: string; readonly rect: LayoutRect }[] = [];
  /** The dot nearest to the last point asked for. */
  private near: { x: number; y: number; target: ViewTarget<MarketRsiDot> | null } | null = null;

  constructor(container: HTMLElement, options: MarketRsiScatterOptions = {}) {
    super(container, checkScatter(options));
    this.scatterOptions = options;
    this.scale = scaleOf(options);
    this.ready();
  }

  override applyOptions(patch: Partial<MarketRsiScatterOptions>): void {
    const options = checkScatter({ ...this.scatterOptions, ...patch });
    super.applyOptions(patch);
    this.scatterOptions = options;
    this.scale = scaleOf(options);
    this.build();
  }

  setData(data: MarketRsiScatterData): void {
    this.assertAlive();
    this.data = data;
    this.build();
  }

  /** Dots with their boxes in CSS px (after layout), from left to right. */
  items(): readonly ViewTarget<MarketRsiDot>[] {
    this.render();
    return this.targets.slice();
  }

  private build(): void {
    const range = [this.scale.min, this.scale.max] as const;
    const known = this.data.assets.filter((a) => cleanSentiment(a.rsi, range) !== null);
    const hasCap = (a: MarketRsiScatterAsset) => (a.marketCap ?? 0) > 0;
    const { x = known.every(hasCap) ? 'marketCap' : 'order' } = this.scatterOptions;
    this.axis = typeof x === 'function' ? 'own' : x;
    const xOf = (asset: MarketRsiScatterAsset, i: number) =>
      typeof x === 'function' ? x(asset) : x === 'order' ? i : (asset.marketCap ?? NaN);
    this.placed = known
      .map((asset, i): Placed => {
        const rsi = cleanSentiment(asset.rsi, range)!;
        return {
          x: xOf(asset, i) ?? NaN,
          color: asset.color,
          dot: {
            symbol: safeText(asset.symbol, 40),
            name: safeText(asset.name, 60),
            rsi,
            previous: cleanSentiment(asset.previous, range),
            marketCap: hasCap(asset) ? asset.marketCap! : null,
            band: this.scale.bands[this.bandOf(rsi)]!.key,
          },
        };
      })
      .filter((p) => Number.isFinite(p.x) && (p.x > 0 || !this.log))
      .slice(0, MAX_DOTS)
      .sort((a, b) => a.x - b.x);
    this.byItem = new Map(this.placed.map((p) => [p.dot, p]));
    this.average = cleanSentiment(this.data.average, range);
    this.invalidate(true);
  }

  // ───────────────────────────── values and texts ─────────────────────────────

  private get log(): boolean {
    if (this.axis === 'order') return false;
    return (this.scatterOptions.xScale ?? (this.axis === 'own' ? 'linear' : 'log')) === 'log';
  }

  /** One decimal unless asked otherwise: a market's values lie close together. */
  private get numbers(): SentimentStyle {
    const { decimals = 1, valueFormat } = this.scatterOptions;
    return { decimals, ...(valueFormat ? { valueFormat } : {}) };
  }

  private bandOf(value: number): number {
    return bandIndex(this.scale, roundSentiment(value, this.numbers));
  }

  private valueText(value: number): string {
    return this.digits(sentimentText(value, this.numbers));
  }

  private bandName(key: string): string {
    const band = this.scale.bands.find((b) => b.key === key);
    return band ? bandLabel(band, (k) => this.t(k)) : '';
  }

  private changeText({ rsi, previous }: MarketRsiDot): string {
    if (previous === null) return '';
    const text = Math.abs(rsi - previous).toFixed(sentimentDecimals(this.numbers));
    const sign = Number(text) === 0 ? '' : rsi > previous ? '+' : MINUS;
    return this.digits(`${sign}${text}`);
  }

  private xText(value: number): string {
    const { xFormat } = this.scatterOptions;
    return this.digits(xFormat ? safeText(xFormat(value), 40) : compact(value));
  }

  private xName(): string {
    const own = safeText(this.scatterOptions.xLabel, 40);
    return own || (this.axis === 'marketCap' ? this.t('overview.marketCap') : '');
  }

  private averageName(): string {
    return safeText(this.scatterOptions.averageLabel, 40) || this.t('overview.rsi.mean');
  }

  private counts(): number[] {
    return this.scale.bands.map((b) => this.placed.filter((p) => p.dot.band === b.key).length);
  }

  private x(value: number): number {
    const [min, max] = this.xDomain;
    const t = this.log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
    return this.plot.x + t * this.plot.width;
  }

  private y(value: number): number {
    const [min, max] = this.yDomain;
    return this.plot.y + ((max - value) / (max - min)) * this.plot.height;
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.rsi');
  }

  protected override summary(): string {
    if (!this.placed.length) return this.t('overview.noData');
    const counts = this.counts();
    return this.list([
      this.t('overview.items', { count: this.digits(String(this.placed.length)) }),
      this.average === null ? '' : `${this.averageName()} ${this.valueText(this.average)}`,
      ...this.scale.bands.map(
        (b, i) => `${this.bandName(b.key)} ${this.digits(String(counts[i]))}`,
      ),
    ]);
  }

  protected override sameItem(a: MarketRsiDot, b: MarketRsiDot): boolean {
    return a.symbol === b.symbol;
  }

  /** A ring marks the dot instead. */
  protected override outlineColor(): string | null {
    return null;
  }

  protected override hits(target: ViewTarget<MarketRsiDot>, x: number, y: number): boolean {
    if (this.near?.x !== x || this.near.y !== y) {
      const distance = ({ rect }: ViewTarget<MarketRsiDot>) =>
        Math.hypot(x - rect.x - rect.width / 2, y - rect.y - rect.height / 2);
      let best: ViewTarget<MarketRsiDot> | null = null;
      let least = this.radius + REACH;
      for (const t of this.targets) {
        const d = distance(t);
        if (d <= least) {
          least = d;
          best = t;
        }
      }
      this.near = { x, y, target: best };
    }
    return this.near.target === target;
  }

  /** Left and right follow the horizontal scale, up and down the values. */
  protected override neighbour(from: number, key: string): number {
    const move = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1;
    const limit = (i: number) => Math.max(0, Math.min(this.targets.length - 1, i));
    if (key === 'ArrowLeft' || key === 'ArrowRight') return limit(from + move);
    const order = this.targets
      .map((t, i) => ({ value: t.item.rsi, i }))
      .sort((a, b) => a.value - b.value || a.i - b.i);
    return order[limit(order.findIndex((o) => o.i === from) + move)]!.i;
  }

  // ───────────────────────────── layout ─────────────────────────────

  private get radius(): number {
    return (this.scatterOptions.dotSize ?? 9) / 2;
  }

  protected layout(width: number, height: number): void {
    this.near = null;
    this.targets = [];
    this.names = [];
    this.averagePlate = null;
    const font = this.fontSize;
    this.legend = this.placed.length ? this.layoutLegend(width, height) : [];
    if (!this.placed.length) return;
    this.yDomain = this.valueDomain();
    const axis =
      Math.max(
        ...[...this.valueTicks(height), ...this.scale.bands.map((b) => b.from), this.scale.max].map(
          (v) => this.textWidth(this.digits(edgeText(v, this.numbers)), this.font(0.92)),
        ),
      ) + 12;
    const top = PAD + this.legend.length * (font + PAD);
    const below = this.axis === 'order' ? 0 : font + PAD;
    const name = this.xName() ? font + 4 : 0;
    this.plot = {
      x: axis,
      y: top,
      width: Math.max(0, width - axis - PAD),
      height: Math.max(0, height - top - below - name - PAD),
    };
    const { width: w, height: h } = this.plot;
    if (w < this.radius * 2 || h < this.radius * 2) return;
    this.xDomain = this.placeDomain(w);
    const r = this.radius;
    this.targets = this.placed.map(({ dot, x }) => ({
      item: dot,
      rect: { x: this.x(x) - r, y: this.y(dot.rsi) - r, width: r * 2, height: r * 2 },
    }));
    this.layoutAverage();
    if (this.scatterOptions.labels !== false) this.layoutNames();
  }

  /** Values shown: all dots, the average and the inner bounds with some room, inside the range. */
  private valueDomain(): readonly [number, number] {
    const { min, max, bands } = this.scale;
    if (this.scatterOptions.fit === false) return [min, max];
    const values = [
      ...this.placed.map((p) => p.dot.rsi),
      ...bands.slice(1).map((b) => b.from),
      ...(this.average === null ? [] : [this.average]),
    ];
    const room = (max - min) * 0.06;
    return [Math.max(min, Math.min(...values) - room), Math.min(max, Math.max(...values) + room)];
  }

  /** Values from left to right, with room for half a dot and a little more at both ends. */
  private placeDomain(width: number): readonly [number, number] {
    const low = this.placed[0]!.x;
    const high = this.placed.at(-1)!.x;
    const share = Math.min(0.3, (this.radius + PAD) / width);
    const spread = share / (1 - 2 * share);
    if (this.log) {
      const factor = high > low ? (high / low) ** spread : 2;
      return [low / factor, high * factor];
    }
    const room = high > low ? (high - low) * spread : Math.abs(low) * 0.5 || 1;
    return [low - room, high + room];
  }

  /** Numbers of the vertical scale that keep clear of the zones' bounds. */
  private valueTicks(height: number): number[] {
    const [min, max] = this.yDomain;
    const apart = ((max - min) / Math.max(1, height)) * this.fontSize * 1.6;
    return valueTicks(min, max, Math.floor(height / (this.fontSize * 3.5))).filter((t) =>
      this.scale.bands.slice(1).every((b) => Math.abs(b.from - t) >= apart),
    );
  }

  private layoutLegend(width: number, height: number): LegendEntry[][] {
    if (this.options.legend === false) return [];
    const counts = this.counts();
    const font = this.font(0.95);
    const rows: LegendEntry[][] = [];
    let left = 0;
    this.scale.bands.forEach((b, i) => {
      const name = this.bandName(b.key);
      const count = this.digits(String(counts[i]));
      const nameWidth = this.textWidth(name, font);
      const entry = {
        band: i,
        name,
        count,
        nameWidth,
        width: this.fontSize * 0.8 + 12 + nameWidth + this.textWidth(count, font) + PAD * 2,
      };
      if (!rows.length || entry.width - PAD * 2 > left) {
        rows.push([]);
        left = width - PAD * 2;
      }
      rows.at(-1)!.push(entry);
      left -= entry.width;
    });
    // All names or none: a part of the counts would mislead.
    const fits = rows.flat().every((e) => e.width <= width);
    return fits && rows.length * (this.fontSize + PAD) <= height * 0.35 ? rows : [];
  }

  /** The average's label: above or below the line, left or right, where it covers the fewest dots. */
  private layoutAverage(): void {
    if (this.average === null) return;
    const text = `${this.averageName()}  ${this.valueText(this.average)}`;
    const { x, y: top, width, height } = this.plot;
    const w = this.textWidth(text, this.font(0.95, '600')) + 12;
    const h = this.fontSize * 1.7;
    if (w > width || h > height) return;
    const y = this.y(this.average);
    const rows = [y - h - 3, y + 3].filter((r) => r >= top && r + h <= top + height);
    const spots = (rows.length ? rows : [top]).flatMap((row) =>
      [x + width - w, x].map((left) => {
        const rect = { x: left, y: row, width: w, height: h };
        return { rect, covers: this.targets.filter((t) => overlaps(t.rect, rect)).length };
      }),
    );
    const { rect } = spots.reduce((a, b) => (b.covers < a.covers ? b : a));
    this.averagePlate = { ...rect, text };
  }

  /** Symbols beside their dots where they touch nothing else, the most extreme values first. */
  private layoutNames(): void {
    const { x, y, width, height } = this.plot;
    const middle = (this.scale.min + this.scale.max) / 2;
    const taken: LayoutRect[] = this.targets.map((t) => t.rect);
    if (this.average !== null) taken.push({ x, y: this.y(this.average) - 1, width, height: 2 });
    if (this.averagePlate) taken.push(this.averagePlate);
    const names: { text: string; rect: LayoutRect }[] = [];
    const h = this.fontSize * 1.15;
    const font = this.font(0.88);
    const order = [...this.targets].sort(
      (a, b) => Math.abs(b.item.rsi - middle) - Math.abs(a.item.rsi - middle),
    );
    for (const { item, rect } of order) {
      const w = this.textWidth(item.symbol, font) + 2;
      const cx = rect.x + rect.width / 2 - w / 2;
      const cy = rect.y + rect.height / 2 - h / 2;
      const spot = [
        { x: rect.x + rect.width + 2, y: cy },
        { x: rect.x - w - 2, y: cy },
        { x: cx, y: rect.y - h - 1 },
        { x: cx, y: rect.y + rect.height + 1 },
      ]
        .map((at) => ({ ...at, width: w, height: h }))
        .find(
          (r) =>
            r.x >= x &&
            r.y >= y &&
            r.x + w <= x + width &&
            r.y + h <= y + height &&
            !taken.some((t) => overlaps(t, r)),
        );
      if (!spot || !item.symbol) continue;
      taken.push(spot);
      names.push({ text: item.symbol, rect: spot });
    }
    this.names = names;
  }

  // ───────────────────────────── painting ─────────────────────────────

  private dotColor(item: MarketRsiDot): string {
    return this.byItem.get(item)?.color ?? this.bandColor(item.band);
  }

  private bandColor(key: string): string {
    const index = this.scale.bands.findIndex((b) => b.key === key);
    return sentimentColors(this.theme, this.scale)[index] ?? this.theme.textColor;
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.textBaseline = 'middle';
    if (!this.placed.length) {
      ctx.fillStyle = this.theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (!this.targets.length) return;
    this.paintZones(ctx);
    this.paintPlaces(ctx);
    this.paintAverage(ctx);
    for (const { item } of this.targets) this.paintDot(ctx, item);
    this.paintPlate(ctx);
    ctx.font = this.font(0.88);
    ctx.textAlign = 'center';
    ctx.fillStyle = this.theme.textColor;
    for (const { text, rect } of this.names)
      this.drawText(ctx, text, rect.x + rect.width / 2, rect.y + rect.height / 2);
    this.paintNames(ctx, width);
  }

  private paintZones(ctx: CanvasRenderingContext2D): void {
    const { x, y: top, width, height } = this.plot;
    const colors = sentimentColors(this.theme, this.scale);
    const inside = (y: number) => Math.max(top, Math.min(top + height, y));
    this.scale.bands.forEach((band, i) => {
      const from = inside(this.y(band.to));
      ctx.fillStyle = withAlpha(colors[i]!, 0.1);
      ctx.fillRect(x, from, width, inside(this.y(band.from)) - from);
    });
    ctx.font = this.font(0.92);
    ctx.textAlign = 'right';
    const line = (value: number, alpha: number) => {
      const y = this.y(value);
      ctx.fillStyle = withAlpha(this.theme.textColor, alpha);
      ctx.fillRect(x, Math.round(y), width, 1);
      ctx.fillStyle = this.theme.textColor;
      this.drawText(ctx, this.digits(edgeText(value, this.numbers)), x - 6, y);
    };
    for (const tick of this.valueTicks(height)) line(tick, 0.08);
    for (const band of this.scale.bands.slice(1)) line(band.from, 0.35);
  }

  /** The horizontal scale: numbers where there is room, and its name. */
  private paintPlaces(ctx: CanvasRenderingContext2D): void {
    const { x, y, width, height } = this.plot;
    const font = this.fontSize;
    ctx.font = this.font(0.92);
    ctx.textAlign = 'center';
    let bottom = y + height;
    if (this.axis !== 'order') {
      const count = Math.floor(width / (font * 5));
      const ticks = this.log
        ? logTicks(...this.xDomain, count)
        : valueTicks(...this.xDomain, count);
      let free = x;
      for (const tick of ticks) {
        const text = this.xText(tick);
        const half = ctx.measureText(text).width / 2;
        const at = this.x(tick);
        ctx.fillStyle = withAlpha(this.theme.textColor, 0.08);
        ctx.fillRect(Math.round(at), y, 1, height);
        if (at - half < free || at + half > x + width + PAD) continue;
        free = at + half + PAD;
        ctx.fillStyle = this.theme.textColor;
        this.drawText(ctx, text, at, bottom + PAD / 2 + font / 2);
      }
      bottom += font + PAD;
    }
    const name = this.fitText(ctx, this.xName(), width);
    if (!name) return;
    ctx.fillStyle = withAlpha(this.theme.textColor, 0.75);
    this.drawText(ctx, name, x + width / 2, bottom + font / 2);
  }

  private paintAverage(ctx: CanvasRenderingContext2D): void {
    if (this.average === null) return;
    const { x, width } = this.plot;
    const y = this.y(this.average);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = this.scatterOptions.averageColor ?? this.theme.textColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.stroke();
    ctx.restore();
  }

  private paintPlate(ctx: CanvasRenderingContext2D): void {
    const plate = this.averagePlate;
    if (!plate) return;
    ctx.fillStyle = withAlpha(this.theme.background, 0.88);
    ctx.fillRect(plate.x, plate.y, plate.width, plate.height);
    ctx.font = this.font(0.95, '600');
    ctx.textAlign = 'center';
    ctx.fillStyle = this.theme.textColor;
    this.drawText(ctx, plate.text, plate.x + plate.width / 2, plate.y + plate.height / 2);
  }

  private paintDot(ctx: CanvasRenderingContext2D, item: MarketRsiDot): void {
    const x = this.x(this.byItem.get(item)!.x);
    const y = this.y(item.rsi);
    ctx.beginPath();
    ctx.arc(x, y, this.radius, 0, Math.PI * 2);
    ctx.fillStyle = this.dotColor(item);
    ctx.fill();
    // A thin edge keeps overlapping dots apart.
    ctx.strokeStyle = this.theme.background;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private paintNames(ctx: CanvasRenderingContext2D, width: number): void {
    const font = this.fontSize;
    const sign = this.rtl ? -1 : 1;
    const size = font * 0.8;
    const colors = sentimentColors(this.theme, this.scale);
    ctx.font = this.font(0.95);
    ctx.textAlign = 'start';
    this.legend.forEach((row, i) => {
      const y = PAD + font / 2 + i * (font + PAD);
      let x = this.rtl ? width - PAD : PAD;
      for (const entry of row) {
        ctx.fillStyle = colors[entry.band]!;
        ctx.beginPath();
        ctx.arc(x + (sign * size) / 2, y, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.theme.textColor;
        // Apart, so the count follows the name in both directions.
        this.drawText(ctx, entry.name, x + sign * (size + 6), y);
        this.drawText(ctx, entry.count, x + sign * (size + 12 + entry.nameWidth), y);
        x += sign * entry.width;
      }
    });
  }

  protected override paintHighlight(ctx: CanvasRenderingContext2D, item: MarketRsiDot): void {
    const placed = this.byItem.get(item);
    if (!placed) return;
    const { x: left, y: top, height } = this.plot;
    const x = this.x(placed.x);
    const y = this.y(item.rsi);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = withAlpha(this.theme.textColor, 0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, top + height);
    ctx.stroke();
    ctx.restore();
    this.paintDot(ctx, item);
    ctx.beginPath();
    ctx.arc(x, y, this.radius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = this.theme.textColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // ───────────────────────────── cards and table ─────────────────────────────

  protected override card(item: MarketRsiDot): ViewCard {
    const change = this.changeText(item);
    const own = this.axis === 'own' ? this.byItem.get(item) : undefined;
    return {
      title: item.symbol,
      ...(item.name ? { subtitle: item.name } : {}),
      headline: this.valueText(item.rsi),
      badge: { text: this.bandName(item.band), tone: 'flat', color: this.bandColor(item.band) },
      rows: [
        ...(change ? [{ label: this.t('overview.change'), value: change }] : []),
        ...(own
          ? [{ label: this.xName() || this.t('overview.value'), value: this.xText(own.x) }]
          : []),
        ...(item.marketCap === null
          ? []
          : [{ label: this.t('overview.marketCap'), value: this.capText(item.marketCap) }]),
      ],
    };
  }

  /** `xFormat` writes market caps only when they are the horizontal scale. */
  private capText(cap: number): string {
    return this.axis === 'marketCap' ? this.xText(cap) : this.digits(compact(cap));
  }

  protected describe(item: MarketRsiDot): string {
    return this.list([item.symbol, item.name, this.valueText(item.rsi), this.bandName(item.band)]);
  }

  protected tooltipLines(item: MarketRsiDot): readonly string[] {
    return [item.symbol, this.valueText(item.rsi), this.bandName(item.band)];
  }

  protected table(): ViewTable {
    const own = this.axis === 'own';
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.symbol'),
        this.t('overview.rsi.name'),
        this.t('overview.sentiment.level'),
        this.t('overview.change'),
        ...(own ? [this.xName() || this.t('overview.value')] : []),
        this.t('overview.marketCap'),
      ],
      rows: [...this.placed]
        .sort((a, b) => b.dot.rsi - a.dot.rsi)
        .map(({ dot, x }) => [
          dot.symbol,
          this.valueText(dot.rsi),
          this.bandName(dot.band),
          this.changeText(dot),
          ...(own ? [this.xText(x)] : []),
          dot.marketCap === null ? '' : this.capText(dot.marketCap),
        ]),
    };
  }
}

/** Creates a scatter of the RSI of many assets in `container`. */
export function createMarketRsiScatter(
  container: HTMLElement,
  options: MarketRsiScatterOptions = {},
): MarketRsiScatter {
  return new MarketRsiScatter(container, options);
}
