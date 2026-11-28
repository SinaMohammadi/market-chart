import { createPriceFormatter } from '@market-chart/core';
import type { PriceFormat } from '@market-chart/core';
import { depthLevels } from './depth.js';
import type { DepthBook, DepthData, DepthLevel, DepthOptions } from './depth.js';
import type { LayoutRect } from './layout.js';
import { CanvasView } from './view.js';
import type { OverviewEvents, OverviewViewOptions, ViewTable } from './view.js';

/** One price level of the depth chart, as hovered, focused or selected. */
export interface DepthTarget {
  readonly side: 'bid' | 'ask';
  readonly level: DepthLevel;
  /** The step under the curve for this level, in CSS px. */
  readonly rect: LayoutRect;
}

export interface DepthChartOptions extends OverviewViewOptions, DepthOptions {
  /** Colour of the bid side (default: theme up colour). */
  readonly bidColor?: string;
  /** Colour of the ask side (default: theme down colour). */
  readonly askColor?: string;
  /** Price labels (default: 2 decimals). */
  readonly priceFormat?: PriceFormat;
  /** Size labels (default: compact volume, 1.2K). */
  readonly sizeFormat?: PriceFormat;
}

export type DepthChartEvents = OverviewEvents<DepthTarget>;

/** Step of about `count` nicely rounded ticks over `span` (1, 2 or 5 × 10ⁿ). */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const n = raw / magnitude;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * magnitude;
}

/** Alpha version of a `#rrggbb` / `rgb()` colour for the filled areas. */
function translucent(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const v = parseInt(hex[1]!, 16);
    return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
  return rgb ? `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})` : color;
}

/**
 * Order-book depth chart: cumulative bid and ask sizes as stepped areas on both sides of the mid price, with a
 * price axis, a size axis and per-level tooltips. The plot is not mirrored in right-to-left layouts (prices
 * rise to the right, like the charts); its texts follow the language.
 */
export class DepthChart extends CanvasView<DepthTarget, DepthChartEvents> {
  private data: DepthData = depthLevels({ bids: [], asks: [] });
  private book: DepthBook = { bids: [], asks: [] };
  private plot: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  private domain = { min: 0, max: 1, total: 1 };
  private levelTargets: DepthTarget[] = [];
  private depthOptions: DepthChartOptions;

  constructor(container: HTMLElement, options: DepthChartOptions = {}) {
    super(container, options);
    this.depthOptions = options;
    this.ready();
  }

  override applyOptions(patch: Partial<DepthChartOptions>): void {
    this.depthOptions = { ...this.depthOptions, ...patch };
    if ('range' in patch || 'maxLevels' in patch)
      this.data = depthLevels(this.book, this.depthOptions);
    super.applyOptions(patch);
  }

  /** Shows an order book (e.g. each update of a feed). */
  setBook(book: DepthBook): void {
    this.assertAlive();
    this.book = book;
    this.data = depthLevels(book, this.depthOptions);
    this.invalidate(true);
  }

  depth(): DepthData {
    return this.data;
  }

  /** Current levels with their rectangles (after layout). */
  levels(): readonly DepthTarget[] {
    this.render();
    return this.levelTargets.slice();
  }

  /** x of a price in CSS px (after layout). */
  priceToX(price: number): number {
    this.render();
    const { min, max } = this.domain;
    return this.plot.x + ((price - min) / (max - min || 1)) * this.plot.width;
  }

  private sizeToY(total: number): number {
    return this.plot.y + this.plot.height - (total / (this.domain.total || 1)) * this.plot.height;
  }

  private price(value: number): string {
    return this.digits(
      createPriceFormatter(this.depthOptions.priceFormat ?? { type: 'price', precision: 2 })(value),
    );
  }

  private amount(value: number): string {
    return this.digits(
      createPriceFormatter(this.depthOptions.sizeFormat ?? { type: 'volume', precision: 1 })(value),
    );
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.depth');
  }

  protected override summary(): string {
    const { mid, spread } = this.data;
    return this.list([
      mid === null ? '' : `${this.t('overview.mid')} ${this.price(mid)}`,
      spread === null ? '' : `${this.t('overview.spread')} ${this.price(spread)}`,
    ]);
  }

  protected layout(width: number, height: number): void {
    const axisHeight = this.fontSize + 10;
    const axisWidth = Math.max(40, this.fontSize * 4.2);
    this.plot = {
      x: 0,
      y: this.fontSize + 12,
      width: Math.max(0, width - axisWidth),
      height: Math.max(0, height - axisHeight - this.fontSize - 12),
    };
    const { bids, asks, mid, maxTotal } = this.data;
    this.levelTargets = [];
    if (mid === null || !maxTotal) {
      this.targets = [];
      return;
    }
    const lowest = bids.at(-1)?.price ?? mid;
    const highest = asks.at(-1)?.price ?? mid;
    const half = Math.max(mid - lowest, highest - mid) * 1.04 || mid * 0.01 || 1;
    this.domain = { min: mid - half, max: mid + half, total: maxTotal * 1.08 };
    const x = (p: number) => this.plot.x + ((p - this.domain.min) / (2 * half)) * this.plot.width;
    const bottom = this.plot.y + this.plot.height;
    // Each level's step runs from its price to the next level away from the mid price (or the edge).
    bids.forEach((level, i) => {
      const left = x(bids[i + 1]?.price ?? this.domain.min);
      const right = x(level.price);
      const top = this.sizeToY(level.total);
      this.levelTargets.push({
        side: 'bid',
        level,
        rect: { x: left, y: top, width: right - left, height: bottom - top },
      });
    });
    asks.forEach((level, i) => {
      const left = x(level.price);
      const right = x(asks[i + 1]?.price ?? this.domain.max);
      const top = this.sizeToY(level.total);
      this.levelTargets.push({
        side: 'ask',
        level,
        rect: { x: left, y: top, width: right - left, height: bottom - top },
      });
    });
    // Reading order: from the lowest bid up to the highest ask.
    const ordered = [
      ...this.levelTargets.filter((t) => t.side === 'bid').reverse(),
      ...this.levelTargets.filter((t) => t.side === 'ask'),
    ];
    this.targets = ordered.map((t) => ({ item: t, rect: t.rect }));
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const theme = this.theme;
    const { bids, asks, mid } = this.data;
    ctx.textBaseline = 'middle';
    if (!this.levelTargets.length || mid === null) {
      ctx.fillStyle = theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      ctx.fillText(this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    const plot = this.plot;
    const bottom = plot.y + plot.height;
    const x = (p: number) => this.priceToXUnchecked(p);

    // Grid and size axis.
    ctx.font = this.font(0.92);
    ctx.fillStyle = theme.textColor;
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = 1;
    const sizeStep = niceStep(
      this.domain.total,
      Math.max(2, Math.floor(plot.height / (this.fontSize * 3))),
    );
    ctx.textAlign = 'start';
    for (let v = sizeStep; v < this.domain.total; v += sizeStep) {
      const y = Math.round(this.sizeToY(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plot.x, y);
      ctx.lineTo(plot.x + plot.width, y);
      ctx.stroke();
      ctx.fillText(this.amount(v), plot.x + plot.width + 6, y);
    }
    // Price axis.
    const priceStep = niceStep(
      this.domain.max - this.domain.min,
      Math.max(2, Math.floor(plot.width / (this.fontSize * 7))),
    );
    ctx.textAlign = 'center';
    for (
      let p = Math.ceil(this.domain.min / priceStep) * priceStep;
      p <= this.domain.max;
      p += priceStep
    ) {
      const px = x(p);
      if (px < plot.x + 10 || px > plot.x + plot.width - 10) continue;
      ctx.fillText(this.price(p), px, bottom + (this.fontSize + 10) / 2);
    }
    ctx.strokeStyle = theme.borderColor;
    ctx.beginPath();
    ctx.moveTo(plot.x, bottom + 0.5);
    ctx.lineTo(plot.x + plot.width, bottom + 0.5);
    ctx.stroke();

    const side = (levels: readonly DepthLevel[], color: string, edge: number) => {
      if (!levels.length) return;
      ctx.beginPath();
      ctx.moveTo(x(levels[0]!.price), bottom);
      let previous = 0;
      for (const level of levels) {
        ctx.lineTo(x(level.price), this.sizeToY(previous));
        ctx.lineTo(x(level.price), this.sizeToY(level.total));
        previous = level.total;
      }
      ctx.lineTo(x(edge), this.sizeToY(previous));
      ctx.lineTo(x(edge), bottom);
      ctx.closePath();
      ctx.fillStyle = translucent(color, 0.22);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };
    side(bids, this.depthOptions.bidColor ?? theme.upColor, this.domain.min);
    side(asks, this.depthOptions.askColor ?? theme.downColor, this.domain.max);

    // Mid price line and label.
    const mx = Math.round(x(mid)) + 0.5;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = theme.crosshairColor;
    ctx.beginPath();
    ctx.moveTo(mx, plot.y);
    ctx.lineTo(mx, bottom);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = theme.textColor;
    ctx.font = this.font(1, '600');
    ctx.textAlign = 'center';
    ctx.fillText(
      this.list([
        `${this.t('overview.mid')} ${this.price(mid)}`,
        this.data.spread === null
          ? ''
          : `${this.t('overview.spread')} ${this.price(this.data.spread)}`,
      ]),
      mx,
      plot.y / 2,
    );
  }

  private priceToXUnchecked(price: number): number {
    const { min, max } = this.domain;
    return this.plot.x + ((price - min) / (max - min || 1)) * this.plot.width;
  }

  private sideName(side: 'bid' | 'ask'): string {
    return this.t(side === 'bid' ? 'overview.bids' : 'overview.asks');
  }

  protected describe(target: DepthTarget): string {
    return this.list([
      this.sideName(target.side),
      `${this.t('overview.price')} ${this.price(target.level.price)}`,
      `${this.t('overview.size')} ${this.amount(target.level.size)}`,
      `${this.t('overview.total')} ${this.amount(target.level.total)}`,
    ]);
  }

  protected tooltipLines(target: DepthTarget): readonly string[] {
    return [
      this.sideName(target.side),
      `${this.t('overview.price')}: ${this.price(target.level.price)}`,
      `${this.t('overview.size')}: ${this.amount(target.level.size)}`,
      `${this.t('overview.total')}: ${this.amount(target.level.total)}`,
    ];
  }

  protected table(): ViewTable {
    const row = (side: 'bid' | 'ask', l: DepthLevel) => [
      this.sideName(side),
      this.price(l.price),
      this.amount(l.size),
      this.amount(l.total),
    ];
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.side'),
        this.t('overview.price'),
        this.t('overview.size'),
        this.t('overview.total'),
      ],
      rows: [
        ...this.data.bids.map((l) => row('bid', l)),
        ...this.data.asks.map((l) => row('ask', l)),
      ],
    };
  }
}

/** Creates an order-book depth chart in `container`. */
export function createDepthChart(
  container: HTMLElement,
  options: DepthChartOptions = {},
): DepthChart {
  return new DepthChart(container, options);
}
