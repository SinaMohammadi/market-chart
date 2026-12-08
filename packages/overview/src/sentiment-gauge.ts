import { safeText } from '@market-chart/core';
import type { LayoutRect } from './layout.js';
import { MINUS, formatDate } from './locale.js';
import type { DateOptions } from './locale.js';
import type { OverviewMessageKey } from './messages.js';
import { mix, rgbOf } from './color-scale.js';
import { OverviewError } from './errors.js';
import { cleanSentiment } from './sentiment.js';
import type { SentimentComparison } from './sentiment.js';
import {
  bandIndex,
  bandLabel,
  edgeText,
  roundSentiment,
  sentimentColors,
  sentimentScale,
  sentimentText,
  sentimentTone,
} from './sentiment-style.js';
import type { ResolvedScale, SentimentStyle } from './sentiment-style.js';
import { CanvasView, VISUALLY_HIDDEN, withAlpha } from './view.js';
import type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewTable,
  ViewTarget,
} from './view.js';

export interface SentimentGaugeData {
  /** 0 (extreme fear) to 100 (extreme greed), or inside `range`; anything else shows "No data". */
  readonly value: number | null;
  /** UTC time of the value in milliseconds. */
  readonly time?: number;
  /** Earlier values to compare with (at most 12), e.g. from `sentimentComparisons(history)`. */
  readonly comparisons?: readonly SentimentComparison[];
}

/** A reading of the gauge as hovered, focused or selected: the current value or a comparison. */
export interface SentimentReading {
  /** `current`, or the comparison's key. */
  readonly key: string;
  readonly type: 'current' | 'comparison';
  /** Name as shown, in the view's language. */
  readonly label: string;
  /** The value as it was given. */
  readonly value: number;
  /** Key of the band of the value as shown (rounded to `decimals`). */
  readonly band: string;
  readonly time: number | null;
}

export interface SentimentGaugeOptions extends OverviewViewOptions, DateOptions, SentimentStyle {
  /**
   * Move the pointer to a new value: true (the default, 700 ms), false, or a duration in milliseconds (at most
   * 5,000). Never with reduced motion.
   */
  readonly animate?: boolean | number;
  /**
   * `bands` (default) draws one segment per band, `gradient` blends their colours, and `progress` fills the ring
   * up to the value in the colour of its band.
   */
  readonly ring?: 'bands' | 'gradient' | 'progress';
  /**
   * `arc` (default) is a ring; `line` a horizontal bar with the value above it and the band names under it. `arc`
   * degrees do nothing then, and the pointer is a marker unless you choose another.
   */
  readonly shape?: 'arc' | 'line';
  /** Degrees the ring spans, 180 (default) to 300. */
  readonly arc?: number;
  /**
   * Thickness of the ring as a share of its radius, or of a line as a share of its height, 0.02 to 0.6 (never
   * under 2 px). Default 0.15 for a ring, 0.1 but at most 20 px for a line.
   */
  readonly thickness?: number;
  /** Gap between bands in CSS px, 0 to 20 (default 2). */
  readonly bandGap?: number;
  /** Opacity (0 to 1) of the bands the value is not in (default 0.42). */
  readonly inactiveOpacity?: number;
  /** A needle inside the ring (default), a round marker on it, or none. */
  readonly pointer?: 'needle' | 'marker' | 'none';
  /** Colour of the pointer (default: the theme's text colour). */
  readonly pointerColor?: string;
  /** Colour of the value and its band's name: `band` or a colour (default: the theme's text colour). */
  readonly valueColor?: string;
  /** Show the value in the middle (default true). */
  readonly showValue?: boolean;
  /** Show the band's name in the middle (default true). */
  readonly showBand?: boolean;
  /** Numbers on the scale: the ends of the bands (true, the default), none (false), or your own values. */
  readonly ticks?: boolean | readonly number[];
  /** A short line under the band's name, e.g. a symbol (left out in tiny gauges). */
  readonly caption?: string;
  /**
   * Comparisons beside the dial, below it, or only in the table for screen readers (`none`). Default `auto`:
   * beside it when the view is wide.
   */
  readonly comparisonPosition?: 'auto' | 'side' | 'below' | 'none';
}

export type SentimentGaugeEvents = OverviewEvents<SentimentReading>;

const MAX_COMPARISONS = 12;
const NEEDLE_MS = 700;
const MAX_TICKS = 50;
/** Pieces a gradient ring is drawn in. */
const GRADIENT_STEPS = 96;

function inRange(name: string, value: number | undefined, min: number, max: number): void {
  if (value !== undefined && !(value >= min && value <= max))
    throw new OverviewError(`${name} must be a number from ${min} to ${max}`);
}

/** Throws for options that cannot be drawn; returns them. */
function checkGauge(options: SentimentGaugeOptions): SentimentGaugeOptions {
  sentimentScale(options);
  inRange('arc', options.arc, 180, 300);
  inRange('thickness', options.thickness, 0.02, 0.6);
  inRange('bandGap', options.bandGap, 0, 20);
  inRange('inactiveOpacity', options.inactiveOpacity, 0, 1);
  return options;
}

const COMPARISON_NAMES: ReadonlyMap<string, OverviewMessageKey> = new Map([
  ['yesterday', 'overview.sentiment.yesterday'],
  ['lastWeek', 'overview.sentiment.lastWeek'],
  ['lastMonth', 'overview.sentiment.lastMonth'],
  ['yearHigh', 'overview.sentiment.yearHigh'],
  ['yearLow', 'overview.sentiment.yearLow'],
]);

interface Dial {
  readonly cx: number;
  readonly cy: number;
  /** Outer radius of the band ring. */
  readonly radius: number;
  readonly thickness: number;
  /** Whether there is room for the scale's numbers. */
  readonly ticks: boolean;
}

/** Places of a line-shaped gauge; null parts have no room. Text places are the middle of their row. */
interface Line {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly thickness: number;
  readonly valueScale: number;
  readonly valueY: number | null;
  readonly nameY: number | null;
  readonly captionY: number | null;
  readonly ticksY: number | null;
  readonly bandsY: number | null;
}

/**
 * Gauge of a 0 to 100 sentiment value: by default a half circle with five bands, a needle, the value with its
 * band's name, and earlier values to compare with. The scale, the bands, every text and the look can be
 * changed. Use `createSentimentGauge`.
 */
export class SentimentGauge extends CanvasView<SentimentReading, SentimentGaugeEvents> {
  private gaugeOptions: SentimentGaugeOptions;
  private scale: ResolvedScale;
  private data: SentimentGaugeData = { value: null };
  /** Set when the gauge is a line. */
  private line: Line | null = null;
  private dial: Dial = { cx: 0, cy: 0, radius: 0, thickness: 0, ticks: false };
  /** A needle movement: from a value to the current one; `shown` is where the last frame drew it. */
  private motion: { readonly from: number; shown: number; start: number } | null = null;
  private readonly meter: HTMLDivElement;

  constructor(container: HTMLElement, options: SentimentGaugeOptions = {}) {
    super(container, checkGauge(options));
    this.gaugeOptions = options;
    this.scale = sentimentScale(options);
    // Not the root: a meter's children are hidden from assistive technology, and the root holds the table.
    this.meter = this.root.ownerDocument.createElement('div');
    this.meter.setAttribute('role', 'meter');
    this.meter.style.cssText = VISUALLY_HIDDEN;
    this.meter.hidden = true;
    this.root.prepend(this.meter);
    this.ready();
  }

  override applyOptions(patch: Partial<SentimentGaugeOptions>): void {
    const options = checkGauge({ ...this.gaugeOptions, ...patch });
    const { min, max } = this.scale;
    this.scale = sentimentScale(options);
    // A movement on another scale would start from a place that no longer exists.
    if (this.scale.min !== min || this.scale.max !== max) this.motion = null;
    this.gaugeOptions = options;
    super.applyOptions(patch);
  }

  /** Shows a value and its comparisons; the needle moves from where it is. */
  setData(data: SentimentGaugeData): void {
    this.assertAlive();
    const from = this.needle() ?? this.scale.min;
    this.data = data;
    const value = this.clean(data.value);
    const moves = value !== null && value !== from && this.duration() > 0 && !this.reducedMotion();
    this.motion = moves ? { from, shown: from, start: this.now() } : null;
    this.invalidate(true);
  }

  /** The value the needle points at now (on its way to the current value while it moves), or null. */
  needle(): number | null {
    return this.motion ? this.motion.shown : this.clean(this.data.value);
  }

  /** Readings with their rectangles in CSS px (after layout), the current value first. */
  items(): readonly ViewTarget<SentimentReading>[] {
    this.render();
    return this.targets.slice();
  }

  /** Draws pending changes now and finishes a running needle movement. */
  override render(): void {
    if (this.motion) {
      this.motion = null;
      this.invalidate();
    }
    super.render();
  }

  // ───────────────────────────── values and texts ─────────────────────────────

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /** Milliseconds the pointer takes to a new value. */
  private duration(): number {
    const { animate } = this.gaugeOptions;
    if (typeof animate === 'number') return animate > 0 ? Math.min(5000, animate) : 0;
    return animate === false ? 0 : NEEDLE_MS;
  }

  private clean(value: number | null): number | null {
    return cleanSentiment(value, [this.scale.min, this.scale.max]);
  }

  /** Ends of the bands, lowest first. */
  private edges(): number[] {
    return [...this.scale.bands.map((b) => b.from), this.scale.max];
  }

  private bandOf(key: string): number {
    return this.scale.bands.findIndex((b) => b.key === key);
  }

  private rounded(value: number): number {
    return roundSentiment(value, this.gaugeOptions);
  }

  private valueText(value: number): string {
    return this.digits(sentimentText(value, this.gaugeOptions));
  }

  private bandName(key: string): string {
    const band = this.scale.bands[this.bandOf(key)];
    return band ? bandLabel(band, (k) => this.t(k)) : '';
  }

  private color(key: string): string {
    return sentimentColors(this.theme, this.scale)[this.bandOf(key)] ?? this.theme.textColor;
  }

  private reading(
    type: SentimentReading['type'],
    key: string,
    label: string,
    input: number | null,
    time: number | undefined,
  ): SentimentReading | null {
    const value = this.clean(input);
    if (value === null) return null;
    return {
      type,
      key,
      label,
      value,
      band: this.scale.bands[bandIndex(this.scale, this.rounded(value))]!.key,
      time: time !== undefined && Number.isFinite(time) ? time : null,
    };
  }

  private current(): SentimentReading | null {
    return this.reading(
      'current',
      'current',
      this.t('overview.sentiment.now'),
      this.data.value,
      this.data.time,
    );
  }

  private comparisons(): SentimentReading[] {
    return (this.data.comparisons ?? []).slice(0, MAX_COMPARISONS).flatMap((c) => {
      const name = COMPARISON_NAMES.get(c.key);
      const label = safeText(c.label, 40) || (name ? this.t(name) : safeText(c.key, 40));
      return this.reading('comparison', c.key, label, c.value, c.time) ?? [];
    });
  }

  private dateText(item: SentimentReading): string {
    // Daily values are usually stamped at midnight UTC: the viewer's own zone could show the day before.
    return item.time === null
      ? ''
      : formatDate(item.time, {
          ...this.gaugeOptions,
          timeZone: this.gaugeOptions.timeZone ?? 'UTC',
        });
  }

  /** Change from a comparison to the current value, from the numbers shown. */
  private change(item: SentimentReading): number | null {
    const now = this.clean(this.data.value);
    return item.type === 'current' || now === null
      ? null
      : this.rounded(this.rounded(now) - this.rounded(item.value));
  }

  private changeText(item: SentimentReading): string {
    const change = this.change(item);
    if (change === null) return '';
    const sign = change > 0 ? '+' : change < 0 ? MINUS : '';
    return `${sign}${this.valueText(Math.abs(change))}`;
  }

  // ───────────────────────────── view hooks ─────────────────────────────

  protected kind(): string {
    return this.t('overview.sentiment');
  }

  protected override summary(): string {
    const item = this.current();
    return item
      ? this.list([this.valueText(item.value), this.bandName(item.band)])
      : this.t('overview.noData');
  }

  protected override sameItem(a: SentimentReading, b: SentimentReading): boolean {
    return a.type === b.type && a.key === b.key;
  }

  protected override outlineColor(_item: SentimentReading, focus: boolean): string | null {
    // Hovering fills the row or marks the scale instead.
    return focus ? this.theme.textColor : null;
  }

  private updateMeter(): void {
    const item = this.current();
    this.meter.hidden = !item;
    this.meter.setAttribute('aria-valuemin', String(this.scale.min));
    this.meter.setAttribute('aria-valuemax', String(this.scale.max));
    this.meter.setAttribute('aria-label', this.options.ariaLabel ?? this.kind());
    if (item) {
      this.meter.setAttribute('aria-valuenow', String(this.rounded(item.value)));
      this.meter.setAttribute('aria-valuetext', this.summary());
    } else {
      this.meter.removeAttribute('aria-valuenow');
      this.meter.removeAttribute('aria-valuetext');
    }
  }

  protected layout(width: number, height: number): void {
    this.updateMeter();
    const current = this.current();
    const position = this.gaugeOptions.comparisonPosition ?? 'auto';
    const comparisons = position === 'none' ? [] : this.comparisons();
    const font = this.fontSize;
    const pad = Math.round(font * 0.8);
    let dialBox: LayoutRect = { x: 0, y: 0, width, height };
    let listBox: LayoutRect | null = null;
    if (comparisons.length) {
      if (position === 'side' || (position !== 'below' && width >= font * 34)) {
        const listWidth = Math.min(font * 24, Math.round(width * 0.42));
        dialBox = { x: this.rtl ? listWidth : 0, y: 0, width: width - listWidth, height };
        listBox = {
          x: this.rtl ? pad : width - listWidth,
          y: pad,
          width: listWidth - pad,
          height: height - pad * 2,
        };
      } else {
        // The dial keeps at least half the height; rows that do not fit are only in the table.
        const listHeight = Math.min(height / 2, comparisons.length * font * 2.4 + pad);
        dialBox = { x: 0, y: 0, width, height: height - listHeight };
        listBox = {
          x: pad,
          y: height - listHeight,
          width: width - pad * 2,
          height: listHeight - pad,
        };
      }
    }
    this.dial = this.layoutDial(dialBox, pad);
    this.line = this.gaugeOptions.shape === 'line' ? this.layoutLine(dialBox, pad) : null;
    this.targets = current ? [{ item: current, rect: dialBox }] : [];
    if (!listBox || listBox.width <= 0) return;
    const shown = Math.min(comparisons.length, Math.floor(listBox.height / (font * 1.8)));
    if (shown <= 0) return;
    const rowHeight = Math.min(font * 3.4, listBox.height / shown);
    const top = listBox.y + (listBox.height - rowHeight * shown) / 2;
    comparisons.slice(0, shown).forEach((item, i) => {
      const { x, width: w } = listBox;
      this.targets.push({
        item,
        rect: { x, y: top + i * rowHeight, width: w, height: rowHeight },
      });
    });
  }

  /** Half of the ring's angle, from its top to an end. */
  private get half(): number {
    return ((this.gaugeOptions.arc ?? 180) * Math.PI) / 360;
  }

  /** How far the ring reaches below its centre, as a share of the radius. */
  private get below(): number {
    return Math.max(0, -Math.cos(this.half));
  }

  /** Largest ring in `box`, with room around it for the scale's numbers when it is big enough. */
  private layoutDial(box: LayoutRect, pad: number): Dial {
    const fit = (margin: number) =>
      Math.max(
        0,
        Math.min(
          box.width / 2 - margin - pad,
          (box.height - margin - pad * 2 - this.fontSize) / (1 + this.below),
        ),
      );
    const label = this.fontSize * 1.7;
    const ticks = this.gaugeOptions.ticks !== false && fit(label) >= this.fontSize * 5;
    const radius = fit(ticks ? label : 0);
    const above = ticks ? label : 0;
    const total = above + radius * (1 + this.below) + this.fontSize * 1.2;
    return {
      cx: box.x + box.width / 2,
      cy: box.y + (box.height - total) / 2 + above + radius,
      radius,
      thickness:
        this.gaugeOptions.thickness === undefined
          ? Math.max(6, radius * 0.15)
          : Math.max(2, radius * this.gaugeOptions.thickness),
      ticks,
    };
  }

  /** Stacks the texts, the bar and its labels in the middle of `box`, leaving out what does not fit. */
  private layoutLine(box: LayoutRect, pad: number): Line {
    const font = this.fontSize;
    const options = this.gaugeOptions;
    const valueScale = Math.max(1.4, Math.min(3.2, (box.height * 0.24) / font));
    const thickness =
      options.thickness === undefined
        ? Math.max(8, Math.min(20, box.height * 0.1))
        : Math.max(2, box.height * options.thickness);
    const rows: Record<'value' | 'name' | 'caption' | 'gap' | 'bar' | 'ticks' | 'bands', number> = {
      value: options.showValue === false ? 0 : valueScale * font * 1.15,
      name: options.showBand === false ? 0 : font * 1.6,
      caption: options.caption ? font * 1.3 : 0,
      gap: font * (options.pointer === 'needle' ? 1.3 : 0.8),
      bar: thickness,
      ticks: options.ticks === false ? 0 : font * 1.8,
      bands: this.scale.bands.length > 1 ? font * 1.4 : 0,
    };
    const total = () => Object.values(rows).reduce((a, b) => a + b, 0);
    for (const row of ['bands', 'caption', 'ticks', 'name'] as const)
      if (total() > box.height - font * 0.4) rows[row] = 0;
    let y = box.y + Math.max(0, box.height - total()) / 2;
    const place = (row: keyof typeof rows) => {
      const middle = y + rows[row] / 2;
      y += rows[row];
      return rows[row] ? middle : null;
    };
    const valueY = place('value');
    const nameY = place('name');
    const captionY = place('caption');
    place('gap');
    const top = y;
    place('bar');
    return {
      x: box.x + pad * 1.5,
      y: top,
      width: Math.max(0, box.width - pad * 3),
      thickness,
      valueScale,
      valueY,
      nameY,
      captionY,
      ticksY: place('ticks'),
      bandsY: place('bands'),
    };
  }

  /** Middle of the ring or line at a value. */
  private trackPoint(value: number): { x: number; y: number } {
    const line = this.line;
    return line
      ? { x: this.lineX(line, value), y: line.y + line.thickness / 2 }
      : this.at(value, this.dial.radius - this.dial.thickness / 2);
  }

  private lineX(line: Line, value: number): number {
    const { min, max } = this.scale;
    return line.x + ((value - min) / (max - min)) * line.width;
  }

  /** Angle of a value: the lowest at the left end of the ring, the highest at the right end. */
  private angle(value: number): number {
    const { min, max } = this.scale;
    return Math.PI * 1.5 + this.half * (((value - min) / (max - min)) * 2 - 1);
  }

  /** Point at a value and a distance from the dial's centre. */
  private at(value: number, distance: number): { x: number; y: number } {
    const angle = this.angle(value);
    return {
      x: this.dial.cx + Math.cos(angle) * distance,
      y: this.dial.cy + Math.sin(angle) * distance,
    };
  }

  protected paint(ctx: CanvasRenderingContext2D): void {
    const motion = this.motion;
    const target = this.clean(this.data.value);
    if (motion && target !== null) {
      const t = Math.min(
        1,
        Math.max(0, (this.now() - motion.start) / Math.max(1, this.duration())),
      );
      motion.shown = motion.from + (target - motion.from) * (1 - (1 - t) ** 3);
      if (t >= 1) this.motion = null;
      else this.invalidate();
    }
    if (this.line) this.paintLine(ctx, this.line);
    else this.paintDial(ctx);
    for (const { item, rect } of this.targets)
      if (item.type === 'comparison') this.paintRow(ctx, item, rect);
  }

  private paintDial(ctx: CanvasRenderingContext2D): void {
    const { cx, cy, radius, thickness } = this.dial;
    const options = this.gaugeOptions;
    const current = this.current();
    const inner = radius - thickness;
    if (inner > 0) {
      this.paintRing(ctx, current);
      this.paintTicks(ctx);
      const value = this.needle();
      if (value !== null && options.pointer === 'marker') this.paintMarker(ctx, value);
      else if (value !== null && options.pointer !== 'none') this.paintNeedle(ctx, value, inner);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = this.theme.textColor;
    const room = Math.max(0, inner) * 1.5;
    // A ring that closes further down has its middle further down.
    const y = cy + this.below * radius * 0.25;
    if (!current) {
      ctx.font = this.font(1.1);
      this.drawText(ctx, this.fitText(ctx, this.t('overview.noData'), Math.max(room, 60)), cx, y);
      return;
    }
    const nameScale = Math.max(1, Math.min(1.6, (radius * 0.14) / this.fontSize));
    const valueScale = Math.max(1.4, Math.min(5, (radius * 0.36) / this.fontSize));
    const name = options.showBand === false ? '' : this.bandName(current.band);
    const { valueColor = this.theme.textColor } = options;
    ctx.fillStyle = valueColor === 'band' ? this.color(current.band) : valueColor;
    if (name) {
      ctx.font = this.font(nameScale, '600');
      this.drawText(ctx, this.fitText(ctx, name, room), cx, y);
    }
    if (options.showValue !== false) {
      ctx.font = this.font(valueScale, '700');
      const value = this.valueText(current.value);
      const width = ctx.measureText(value).width;
      // Long values (other ranges, own formats) shrink to fit between the ends of the ring.
      if (width > room && room > 0)
        ctx.font = this.font(Math.max(0.8, (valueScale * room) / width), '700');
      this.drawText(ctx, value, cx, name ? y - nameScale * this.fontSize * 1.35 : y);
    }
    const caption = safeText(options.caption, 60);
    // In a tiny dial it would run into the ring.
    if (!caption || room < this.fontSize * 6) return;
    ctx.fillStyle = withAlpha(this.theme.textColor, 0.75);
    ctx.font = this.font(0.9);
    ctx.textBaseline = 'middle';
    this.drawText(ctx, this.fitText(ctx, caption, room), cx, y + this.fontSize);
  }

  private paintLine(ctx: CanvasRenderingContext2D, line: Line): void {
    if (line.width <= 0) return;
    const options = this.gaugeOptions;
    const current = this.current();
    this.paintRing(ctx, current);
    ctx.textBaseline = 'middle';
    this.paintLineLabels(ctx, line);
    const value = this.needle();
    if (value !== null && options.pointer === 'needle') {
      const x = this.lineX(line, value);
      const size = this.fontSize * 0.45;
      ctx.fillStyle = options.pointerColor ?? this.theme.textColor;
      ctx.beginPath();
      ctx.moveTo(x, line.y - 2);
      ctx.lineTo(x - size, line.y - 2 - size * 1.7);
      ctx.lineTo(x + size, line.y - 2 - size * 1.7);
      ctx.closePath();
      ctx.fill();
    } else if (value !== null && options.pointer !== 'none') this.paintMarker(ctx, value);
    const centre = line.x + line.width / 2;
    const write = (text: string, y: number | null) => {
      if (y !== null) this.drawText(ctx, this.fitText(ctx, text, line.width), centre, y);
    };
    ctx.textAlign = 'center';
    ctx.fillStyle = this.theme.textColor;
    if (!current) {
      ctx.font = this.font(1.1);
      write(this.t('overview.noData'), line.valueY ?? line.nameY);
      return;
    }
    const { valueColor = this.theme.textColor } = options;
    ctx.fillStyle = valueColor === 'band' ? this.color(current.band) : valueColor;
    ctx.font = this.font(line.valueScale, '700');
    write(this.valueText(current.value), line.valueY);
    ctx.font = this.font(1.15, '600');
    write(this.bandName(current.band), line.nameY);
    ctx.fillStyle = withAlpha(this.theme.textColor, 0.75);
    ctx.font = this.font(0.9);
    write(safeText(options.caption, 60), line.captionY);
  }

  /** The numbers of the scale and, under them, the names of the bands. */
  private paintLineLabels(ctx: CanvasRenderingContext2D, line: Line): void {
    const { min, max, bands } = this.scale;
    ctx.fillStyle = this.theme.textColor;
    ctx.font = this.font(0.85);
    const align = (first: boolean, last: boolean) => (first ? 'left' : last ? 'right' : 'center');
    if (line.ticksY !== null) {
      for (const value of this.tickValues()) {
        ctx.textAlign = align(value === min, value === max);
        const text = this.digits(edgeText(value, this.gaugeOptions));
        this.drawText(ctx, text, this.lineX(line, value), line.ticksY);
      }
    }
    if (line.bandsY === null) return;
    ctx.font = this.font(0.92);
    const names = bands.map((b) => this.bandName(b.key));
    const room = bands.map((b) => this.lineX(line, b.to) - this.lineX(line, b.from) - 8);
    // All of them, or else only the two ends.
    const all = names.every((name, i) => ctx.measureText(name).width <= room[i]!);
    bands.forEach((band, i) => {
      const first = i === 0;
      const last = i === bands.length - 1;
      if (!all && !first && !last) return;
      ctx.textAlign = align(first, last);
      const x = first
        ? line.x
        : last
          ? line.x + line.width
          : this.lineX(line, (band.from + band.to) / 2);
      const text = all ? names[i]! : this.fitText(ctx, names[i]!, line.width / 2 - 8);
      this.drawText(ctx, text, x, line.bandsY!);
    });
  }

  /** A piece of the ring or line between two values, with a gap (CSS px) at either end. */
  private segment(
    ctx: CanvasRenderingContext2D,
    low: number,
    high: number,
    color: string,
    gaps: readonly [number, number] = [0, 0],
  ): void {
    const line = this.line;
    if (line) {
      const x = this.lineX(line, low) + gaps[0];
      ctx.fillStyle = color;
      ctx.fillRect(x, line.y, Math.max(0, this.lineX(line, high) - gaps[1] - x), line.thickness);
      return;
    }
    const from = this.angle(low);
    const to = this.angle(high);
    const { cx, cy, radius, thickness } = this.dial;
    const inner = radius - thickness;
    const gap = (px: number, r: number) => Math.min(px / r, (to - from) / 3);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, from + gap(gaps[0], radius), to - gap(gaps[1], radius));
    ctx.arc(cx, cy, inner, to - gap(gaps[1], inner), from + gap(gaps[0], inner), true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  private paintRing(ctx: CanvasRenderingContext2D, current: SentimentReading | null): void {
    const { ring = 'bands', inactiveOpacity = 0.42, bandGap = 2 } = this.gaugeOptions;
    const { min, max, bands } = this.scale;
    const colors = sentimentColors(this.theme, this.scale);
    if (ring === 'progress') {
      this.segment(ctx, min, max, withAlpha(this.theme.textColor, 0.15));
      const value = this.needle();
      if (value !== null && value > min && current)
        this.segment(ctx, min, value, this.color(current.band));
      return;
    }
    if (ring === 'gradient') {
      // Each band has its own colour in its middle and blends into its neighbours.
      const middles = bands.map((b) => (b.from + b.to) / 2);
      const rgb = colors.map((c) => rgbOf(c, 'color'));
      const step = (max - min) / GRADIENT_STEPS;
      for (let i = 0; i < GRADIENT_STEPS; i++) {
        const value = min + (i + 0.5) * step;
        const next = middles.findIndex((m) => m > value);
        const color =
          next <= 0
            ? colors.at(next)!
            : mix(
                rgb[next - 1]!,
                rgb[next]!,
                (value - middles[next - 1]!) / (middles[next]! - middles[next - 1]!),
              );
        // A little overlap hides the seams.
        const overlap = i < GRADIENT_STEPS - 1 ? step * 0.5 : 0;
        this.segment(ctx, min + i * step, min + (i + 1) * step + overlap, color);
      }
      return;
    }
    bands.forEach((band, i) => {
      const color = colors[i]!;
      this.segment(
        ctx,
        band.from,
        band.to,
        current?.band === band.key ? color : withAlpha(color, inactiveOpacity),
        [i > 0 ? bandGap / 2 : 0, i < bands.length - 1 ? bandGap / 2 : 0],
      );
    });
  }

  private tickValues(): readonly number[] {
    const { ticks = true } = this.gaugeOptions;
    const { min, max } = this.scale;
    if (typeof ticks === 'boolean') return ticks ? this.edges() : [];
    return ticks.slice(0, MAX_TICKS).filter((v) => v >= min && v <= max);
  }

  /** Numbers outside the ring; those of its two ends stand just past them. */
  private paintTicks(ctx: CanvasRenderingContext2D): void {
    const { radius, thickness } = this.dial;
    const { min, max } = this.scale;
    ctx.fillStyle = this.theme.textColor;
    ctx.font = this.font(0.85);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const value of this.tickValues()) {
      const text = this.digits(edgeText(value, this.gaugeOptions));
      const side = value === min ? -1 : value === max ? 1 : 0;
      if (side) {
        const p = this.at(value, radius - thickness / 2);
        const past = side * this.fontSize * 0.8;
        const angle = this.angle(value);
        this.drawText(ctx, text, p.x - Math.sin(angle) * past, p.y + Math.cos(angle) * past);
      } else if (this.dial.ticks) {
        const p = this.at(value, radius + this.fontSize);
        this.drawText(ctx, text, p.x, p.y);
      }
    }
  }

  private paintMarker(ctx: CanvasRenderingContext2D, value: number): void {
    const p = this.trackPoint(value);
    const size = Math.max(4, this.line ? this.line.thickness * 0.7 : this.dial.thickness * 0.5);
    for (const [r, color] of [
      [size + 2, this.theme.background],
      [size, this.gaugeOptions.pointerColor ?? this.theme.textColor],
    ] as const) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  /** A short tapered needle just inside the ring, so the value keeps the middle of the dial. */
  private paintNeedle(ctx: CanvasRenderingContext2D, value: number, inner: number): void {
    const tip = this.at(value, inner - 2);
    const base = this.at(value, inner * 0.74);
    const angle = this.angle(value);
    const half = Math.max(3, inner * 0.04);
    const nx = -Math.sin(angle) * half;
    const ny = Math.cos(angle) * half;
    ctx.fillStyle = this.gaugeOptions.pointerColor ?? this.theme.textColor;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(base.x + nx, base.y + ny);
    ctx.arc(base.x, base.y, half, angle + Math.PI / 2, angle + (Math.PI * 3) / 2);
    ctx.closePath();
    ctx.fill();
  }

  private paintRow(ctx: CanvasRenderingContext2D, item: SentimentReading, rect: LayoutRect): void {
    const theme = this.theme;
    const font = this.fontSize;
    const dot = font * 0.36;
    const gap = font * 0.7;
    const sign = this.rtl ? -1 : 1;
    const start = this.rtl ? rect.x + rect.width : rect.x;
    const end = this.rtl ? rect.x : rect.x + rect.width;
    const mid = rect.y + rect.height / 2;
    const value = this.valueText(item.value);
    ctx.fillStyle = this.color(item.band);
    ctx.beginPath();
    ctx.arc(start + sign * (gap + dot), mid, dot, 0, Math.PI * 2);
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'end';
    ctx.fillStyle = theme.textColor;
    ctx.font = this.font(1.2, '700');
    this.drawText(ctx, value, end - sign * gap, mid);
    const textStart = start + sign * (gap * 2 + dot * 2);
    const room = rect.width - gap * 4 - dot * 2 - ctx.measureText(value).width;
    ctx.textAlign = 'start';
    const name = this.bandName(item.band);
    if (rect.height >= font * 2.7) {
      ctx.font = this.font();
      this.drawText(ctx, this.fitText(ctx, item.label, room), textStart, mid - font * 0.65);
      ctx.fillStyle = withAlpha(theme.textColor, 0.75);
      ctx.font = this.font(0.9);
      this.drawText(ctx, this.fitText(ctx, name, room), textStart, mid + font * 0.7);
    } else {
      ctx.font = this.font();
      this.drawText(ctx, this.fitText(ctx, item.label, room), textStart, mid);
    }
  }

  protected override paintHighlight(ctx: CanvasRenderingContext2D, item: SentimentReading): void {
    if (item.type === 'current') return;
    const row = this.targets.find((t) => this.sameItem(t.item, item));
    if (row) {
      ctx.fillStyle = withAlpha(this.theme.textColor, 0.08);
      ctx.fillRect(row.rect.x, row.rect.y, row.rect.width, row.rect.height);
    }
    const { radius, thickness } = this.line
      ? { radius: Infinity, thickness: this.line.thickness }
      : this.dial;
    if (radius <= thickness) return;
    // Where the earlier value was on the scale.
    const p = this.trackPoint(item.value);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(4, thickness * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = this.theme.background;
    ctx.fill();
    ctx.strokeStyle = this.theme.textColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  protected override card(item: SentimentReading): ViewCard {
    const date = this.dateText(item);
    const change = this.changeText(item);
    const i = this.bandOf(item.band);
    const band = this.scale.bands[i]!;
    return {
      title: item.label,
      ...(date ? { subtitle: date } : {}),
      headline: this.valueText(item.value),
      badge: {
        text: this.bandName(item.band),
        tone: sentimentTone(this.scale, i),
        color: this.color(item.band),
      },
      rows: change
        ? [
            {
              label: this.t('overview.sentiment.changeSince'),
              value: change,
              tone: this.toneOf(this.change(item)),
            },
          ]
        : [
            {
              label: this.t('overview.range'),
              value: this.digits(
                [band.from, band.to].map((e) => edgeText(e, this.gaugeOptions)).join('–'),
              ),
            },
          ],
    };
  }

  protected describe(item: SentimentReading): string {
    const change = this.changeText(item);
    return this.list([
      item.label,
      this.valueText(item.value),
      this.bandName(item.band),
      this.dateText(item),
      change && `${this.t('overview.sentiment.changeSince')} ${change}`,
    ]);
  }

  protected tooltipLines(item: SentimentReading): readonly string[] {
    return [item.label, this.valueText(item.value), this.bandName(item.band)];
  }

  protected table(): ViewTable {
    const current = this.current();
    return {
      caption: this.kind(),
      headers: [
        this.t('overview.sentiment.period'),
        this.t('overview.value'),
        this.t('overview.sentiment.level'),
        this.t('overview.sentiment.date'),
        this.t('overview.sentiment.changeSince'),
      ],
      rows: [...(current ? [current] : []), ...this.comparisons()].map((item) => [
        item.label,
        this.valueText(item.value),
        this.bandName(item.band),
        this.dateText(item),
        this.changeText(item),
      ]),
    };
  }
}

/** Creates a sentiment gauge in `container`. */
export function createSentimentGauge(
  container: HTMLElement,
  options: SentimentGaugeOptions = {},
): SentimentGauge {
  return new SentimentGauge(container, options);
}
