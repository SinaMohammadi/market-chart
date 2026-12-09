import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { formatDate, formatTick } from './locale.js';
import type { DateOptions } from './locale.js';
import { DAY_MS, medianStep, timeTicks } from './ticks.js';
import { CanvasView, withAlpha } from './view.js';
import type { OverviewEvents, OverviewViewOptions } from './view.js';

/** Days back from the newest point, or everything. */
export type TimePeriod = number | 'all';

export interface TimePlotOptions extends OverviewViewOptions, DateOptions {
  /** Period buttons (default 30 days, 365 days and all); an empty list shows none. */
  readonly periods?: readonly TimePeriod[];
  /** Period shown (default 365 days). */
  readonly period?: TimePeriod;
}

export interface TimePlotEvents<T> extends OverviewEvents<T> {
  /** A period button was pressed. */
  period: { readonly period: TimePeriod };
}

/** Line or area named in the legend above the plot. */
export interface PlotLegendItem {
  readonly label: string;
  readonly color: string;
}

const DEFAULT_PERIODS: readonly TimePeriod[] = [30, 365, 'all'];
const MAX_PERIOD = 36_500;
const MAX_PERIODS = 12;
const PAD = 8;
/** Width of a line in the legend. */
const SWATCH = 14;
/** Lines and areas break where two points are further apart than this many usual steps. */
const GAP_STEPS = 5;

function checkPeriod(period: TimePeriod): void {
  if (period === 'all') return;
  if (!(Number.isInteger(period) && period >= 1 && period <= MAX_PERIOD))
    throw new OverviewError(`a period must be 'all' or whole days from 1 to ${MAX_PERIOD}`);
}

/** Throws for invalid periods; returns the options. */
export function checkPeriods<O extends Partial<TimePlotOptions>>(options: O): O {
  if (options.period !== undefined) checkPeriod(options.period);
  options.periods?.forEach(checkPeriod);
  if ((options.periods?.length ?? 0) > MAX_PERIODS)
    throw new OverviewError(`at most ${MAX_PERIODS} periods`);
  return options;
}

/**
 * Base of the views with a time axis: period buttons, a legend, dates under the plot, and a crosshair on the
 * hovered or focused point. Time runs to the right in every language, like on the charts. Subclasses supply the
 * points with `setSeries` and paint inside `plot`.
 */
export abstract class TimePlotView<
  T extends { readonly time: number },
  E extends TimePlotEvents<T> = TimePlotEvents<T>,
> extends CanvasView<T, E> {
  protected plotOptions: TimePlotOptions;
  protected plot: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  /** Points of the current period, oldest first. */
  protected visible: readonly T[] = [];
  /** Usual distance between points in ms. */
  protected step = DAY_MS;
  private all: readonly T[] = [];
  private legendY = 0;
  private legendRows: readonly (readonly PlotLegendItem[])[] = [];
  /** The legend is at the end of the buttons' row. */
  private legendShared = false;
  private readonly bar: HTMLDivElement;

  protected constructor(container: HTMLElement, options: TimePlotOptions) {
    super(container, checkPeriods(options));
    this.plotOptions = options;
    this.bar = this.root.ownerDocument.createElement('div');
    this.bar.setAttribute('role', 'group');
    this.bar.style.cssText = `position:absolute;z-index:1;top:${PAD}px;inset-inline-start:${PAD}px;display:flex;gap:4px`;
    this.root.append(this.bar);
  }

  override applyOptions(patch: Partial<TimePlotOptions>): void {
    this.assertAlive();
    checkPeriods(patch);
    this.plotOptions = { ...this.plotOptions, ...patch };
    super.applyOptions(patch);
  }

  period(): TimePeriod {
    return this.plotOptions.period ?? 365;
  }

  /** Shows the last `period` days, or everything. */
  setPeriod(period: TimePeriod): void {
    this.applyOptions({ period });
  }

  /** Points of the current period with their strips of the plot in CSS px (after layout), oldest first. */
  items(): readonly { readonly item: T; readonly rect: LayoutRect }[] {
    this.render();
    return this.targets.slice();
  }

  // ───────────────────────────── for subclasses ─────────────────────────────

  /** Width of the scales left and right of the plot, for the points in `visible`. */
  protected abstract axisWidths(): { readonly left: number; readonly right: number };
  /** Paints the data, its scales and grid. */
  protected abstract paintPlot(ctx: CanvasRenderingContext2D): void;
  /** Marks a point's values at `x` on the overlay. */
  protected abstract paintMarkers(ctx: CanvasRenderingContext2D, item: T, x: number): void;
  /** Names of the lines; a single line needs none. */
  protected legendItems(): readonly PlotLegendItem[] {
    return [];
  }

  /** Replaces the points (ascending by time). */
  protected setSeries(points: readonly T[]): void {
    this.all = points;
    this.step = medianStep(points.map((p) => p.time));
    this.invalidate(true);
  }

  protected newest(): T | null {
    return this.all.at(-1) ?? null;
  }

  protected dateText(time: number): string {
    return formatDate(time, this.dateOptions(), this.step < DAY_MS);
  }

  protected timeToX(time: number): number {
    const from = this.visible[0]?.time ?? 0;
    const to = this.visible.at(-1)?.time ?? 0;
    const { x, width } = this.plot;
    // A little room, so the first and last marks are not cut off.
    const inset = Math.min(5, width / 4);
    return to > from
      ? x + inset + ((time - from) / (to - from)) * (width - inset * 2)
      : x + width / 2;
  }

  /** Draws a line through the points that have a value; missing values and long gaps break it. */
  protected paintLine(
    ctx: CanvasRenderingContext2D,
    valueOf: (item: T) => number | null,
    toY: (value: number) => number,
    color: string,
    width: number,
  ): void {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const lonely: { x: number; y: number }[] = [];
    let previous: { x: number; y: number; time: number; count: number } | null = null;
    const end = () => {
      if (previous?.count === 1) lonely.push(previous);
    };
    for (const item of this.visible) {
      const value = valueOf(item);
      if (value === null) {
        end();
        previous = null;
        continue;
      }
      const x = this.timeToX(item.time);
      const y = toY(value);
      if (previous && item.time - previous.time <= this.step * GAP_STEPS) {
        ctx.lineTo(x, y);
        previous = { x, y, time: item.time, count: previous.count + 1 };
      } else {
        end();
        ctx.moveTo(x, y);
        previous = { x, y, time: item.time, count: 1 };
      }
    }
    end();
    ctx.stroke();
    for (const p of lonely) this.paintDot(ctx, p.x, p.y, color, 2.5);
  }

  /** First and last index of the visible points without a long gap between them. */
  protected runs(): (readonly [from: number, to: number])[] {
    const runs: [number, number][] = [];
    this.visible.forEach(({ time }, i) => {
      const before = this.visible[i - 1];
      if (before && time - before.time <= this.step * GAP_STEPS) runs.at(-1)![1] = i;
      else runs.push([i, i]);
    });
    return runs;
  }

  protected paintDot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    radius = 4,
  ): void {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** A crosshair label: `x` is its left edge, centre or right edge. */
  protected paintTag(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: 'left' | 'center' | 'right',
  ): void {
    if (!text) return;
    ctx.font = this.font(0.92);
    const width = ctx.measureText(text).width + 10;
    const height = this.fontSize + 8;
    const wanted = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
    const left = Math.max(0, Math.min(wanted, this.size.width - width));
    const top = Math.max(0, Math.min(y - height / 2, this.size.height - height));
    ctx.fillStyle = this.theme.crosshairLabelBackground;
    ctx.fillRect(left, top, width, height);
    ctx.fillStyle = this.theme.crosshairLabelText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.drawText(ctx, text, left + width / 2, top + height / 2);
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  private dateOptions(): TimePlotOptions {
    // Daily values are usually stamped at midnight UTC: the viewer's own zone could show the day before.
    return { ...this.plotOptions, timeZone: this.plotOptions.timeZone ?? 'UTC' };
  }

  protected override sameItem(a: T, b: T): boolean {
    return a.time === b.time;
  }

  /** The crosshair marks the point instead. */
  protected override outlineColor(): string | null {
    return null;
  }

  /** Keyboard users start at the newest point. */
  protected override firstFocus(): number {
    return this.targets.length - 1;
  }

  /** One point at a time, however close together they are. */
  protected override neighbour(from: number, key: string): number {
    const move = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    return Math.max(0, Math.min(this.targets.length - 1, from + move));
  }

  private periodText(period: TimePeriod): string {
    if (period === 'all') return this.t('overview.all');
    if (period === 365) return this.digits(this.t('overview.period.year'));
    const years = period / 365;
    return Number.isInteger(years)
      ? this.t('overview.period.years', { count: this.digits(String(years)) })
      : this.t('overview.period.days', { count: this.digits(String(period)) });
  }

  /** Brings the buttons up to date in place, so a focused button keeps its focus. */
  private syncButtons(): void {
    const periods = this.plotOptions.periods ?? DEFAULT_PERIODS;
    const doc = this.root.ownerDocument;
    while (this.bar.childElementCount > periods.length) this.bar.lastElementChild!.remove();
    while (this.bar.childElementCount < periods.length) {
      const index = this.bar.childElementCount;
      const button = doc.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => {
        const period = (this.plotOptions.periods ?? DEFAULT_PERIODS)[index];
        if (period === undefined) return;
        this.setPeriod(period);
        this.emitter.emit('period', { period } as E['period']);
      });
      this.bar.append(button);
    }
    this.bar.setAttribute('aria-label', this.t('overview.sentiment.period'));
    const color = this.theme.textColor;
    [...this.bar.children].forEach((el, i) => {
      const button = el as HTMLButtonElement;
      const pressed = periods[i] === this.period();
      const text = this.periodText(periods[i]!);
      if (button.textContent !== text) button.textContent = text;
      button.setAttribute('aria-pressed', String(pressed));
      button.style.cssText = `margin:0;padding:0 9px;height:${this.buttonHeight()}px;border-radius:5px;cursor:pointer;white-space:nowrap`;
      // One property at a time: a theme colour that is not a colour is dropped instead of adding CSS.
      button.style.border = `1px solid ${withAlpha(color, pressed ? 0.6 : 0.22)}`;
      button.style.background = withAlpha(color, pressed ? 0.16 : 0);
      button.style.font = this.font(0.95, pressed ? '600' : '');
      button.style.color = color;
    });
  }

  private buttonHeight(): number {
    return Math.max(24, Math.round(this.fontSize + 12));
  }

  /** Whether the legend wraps: with more than two names, or with values, which must not be cut off. */
  private wraps(items: readonly PlotLegendItem[]): boolean {
    return items.length > 2 || items.some((i) => i.label.includes('  '));
  }

  /** The legend shares the buttons' row when there is room for both, and wraps if it may. */
  private layoutLegend(width: number, height: number, buttons: boolean): void {
    const items = this.legendItems();
    const font = this.fontSize;
    this.legendShared = buttons && width >= font * 36;
    this.legendRows = items.length ? [items] : [];
    if (!this.wraps(items)) return;
    const widths = items.map((i) => SWATCH + 20 + this.textWidth(i.label, this.font(0.95)));
    const bar = [...this.bar.children].reduce(
      (sum, b) => sum + 24 + this.textWidth(b.textContent ?? '', this.font(0.95, '600')),
      PAD * 3,
    );
    this.legendShared = buttons && widths.reduce((a, b) => a + b, bar) <= width;
    if (this.legendShared) return;
    const rows: PlotLegendItem[][] = [];
    let left = 0;
    items.forEach((item, i) => {
      if (!rows.length || widths[i]! > left) {
        rows.push([]);
        left = width - PAD * 2;
      }
      rows.at(-1)!.push(item);
      left -= widths[i]!;
    });
    // The plot keeps most of the height; names without room are in the card.
    this.legendRows = rows.slice(0, Math.max(1, Math.floor((height * 0.35) / (font + PAD))));
  }

  protected layout(width: number, height: number): void {
    this.syncButtons();
    const buttons = this.bar.childElementCount ? this.buttonHeight() + PAD : 0;
    this.layoutLegend(width, height, buttons > 0);
    const rows = this.legendRows.length;
    const legend = rows * (this.fontSize + PAD);
    const below = buttons > 0 && rows > 0 && !this.legendShared;
    const top = PAD + (below ? buttons + legend : Math.max(buttons, legend));
    this.legendY = below
      ? PAD + buttons + this.fontSize / 2
      : rows > 1
        ? PAD + this.fontSize / 2
        : (PAD + top) / 2 - 2;

    const cutoff = this.all.length ? this.all.at(-1)!.time : 0;
    const period = this.period();
    this.visible =
      period === 'all'
        ? this.all
        : this.all.filter((p) => p.time > cutoff - (period as number) * DAY_MS);
    const { left, right } = this.axisWidths();
    this.plot = {
      x: left,
      y: top,
      width: Math.max(0, width - left - right),
      height: Math.max(0, height - top - this.fontSize - 12),
    };
    const { x, y, width: w, height: h } = this.plot;
    if (w <= 0 || h <= 0) {
      this.targets = [];
      return;
    }
    const centres = this.visible.map((p) => this.timeToX(p.time));
    this.targets = this.visible.map((item, i) => {
      const from = i ? (centres[i - 1]! + centres[i]!) / 2 : x;
      const to = i < centres.length - 1 ? (centres[i]! + centres[i + 1]!) / 2 : x + w;
      return { item, rect: { x: from, y, width: to - from, height: h } };
    });
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.textBaseline = 'middle';
    if (!this.visible.length) {
      ctx.fillStyle = this.theme.textColor;
      ctx.font = this.font();
      ctx.textAlign = 'center';
      this.drawText(ctx, this.t('overview.noData'), width / 2, height / 2);
      return;
    }
    if (!this.targets.length) return;
    this.paintPlot(ctx);
    this.paintDates(ctx);
    this.paintNames(ctx, width);
  }

  private paintDates(ctx: CanvasRenderingContext2D): void {
    const { x, y, width, height } = this.plot;
    const bottom = y + height;
    ctx.strokeStyle = this.theme.borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, Math.round(bottom) + 0.5);
    ctx.lineTo(x + width, Math.round(bottom) + 0.5);
    ctx.stroke();
    ctx.font = this.font(0.92);
    ctx.fillStyle = this.theme.textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const { unit, times } = timeTicks(
      this.visible[0]!.time,
      this.visible.at(-1)!.time,
      Math.floor(width / (this.fontSize * 7.5)),
    );
    let end = 0;
    for (const time of times) {
      const text = formatTick(time, this.dateOptions(), unit);
      const half = ctx.measureText(text).width / 2;
      const at = this.timeToX(time);
      // Skips a date that would be cut off or touch the one before it.
      if (at - half < end || at + half > this.size.width) continue;
      end = at + half + 8;
      this.drawText(ctx, text, at, bottom + (this.fontSize + 12) / 2);
    }
  }

  private paintNames(ctx: CanvasRenderingContext2D, width: number): void {
    ctx.font = this.font(0.95);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'start';
    const sign = this.rtl ? -1 : 1;
    const wraps = this.wraps(this.legendRows.flat());
    this.legendRows.forEach((items, row) => {
      const y = this.legendY + row * (this.fontSize + PAD);
      const room = wraps ? width - PAD * 2 - SWATCH - 6 : width / (items.length + 1);
      const names = items.map((i) => this.fitText(ctx, i.label, room));
      const widths = names.map((n) => SWATCH + 6 + ctx.measureText(n).width);
      const total = widths.reduce((a, b) => a + b, (items.length - 1) * 14);
      // At the end of the buttons' row, or at the start of a row of its own.
      let offset = this.legendShared ? width - PAD - total : PAD;
      items.forEach((item, i) => {
        const x = this.rtl ? width - offset : offset;
        ctx.fillStyle = item.color;
        ctx.fillRect(this.rtl ? x - SWATCH : x, y - 1.5, SWATCH, 3);
        ctx.fillStyle = this.theme.textColor;
        // Right to left, the name comes first from the right and its value after it.
        let at = x + sign * (SWATCH + 6);
        for (const part of this.rtl ? names[i]!.split('  ') : [names[i]!]) {
          this.drawText(ctx, part, at, y);
          at += sign * ctx.measureText(`${part}  `).width;
        }
        offset += widths[i]! + 14;
      });
    });
  }

  protected override paintHighlight(ctx: CanvasRenderingContext2D, item: T): void {
    const { y, height } = this.plot;
    const x = this.timeToX(item.time);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = this.theme.crosshairColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, y);
    ctx.lineTo(Math.round(x) + 0.5, y + height);
    ctx.stroke();
    ctx.restore();
    this.paintMarkers(ctx, item, x);
    this.paintTag(
      ctx,
      this.dateText(item.time),
      x,
      y + height + (this.fontSize + 12) / 2,
      'center',
    );
  }
}
