import {
  EventEmitter,
  FrameScheduler,
  canvas2dBackend,
  createPriceFormatter,
  fontString,
  resolveTheme,
} from '@market-chart/core';
import type {
  Canvas2DSurface,
  ChartTheme,
  OhlcBar,
  PriceFormat,
  ThemeInput,
  Unsubscribe,
} from '@market-chart/core';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { MINUS, digitsFor, directionFor, signedPercent, translatorFor } from './locale.js';
import type { LocaleOptions, Translate } from './locale.js';
import { sparklinePoints } from './sparkline-geometry.js';
import type { SparklineData, SparklineGeometry, SparklineItem } from './sparkline-geometry.js';

/** Points to mark with a dot. */
export type SparklineMarker = 'first' | 'last' | 'high' | 'low';

export interface SparklineStyle {
  /**
   * `line` (default), `columns` (one column per value, coloured by the move from the previous one), `candles`
   * (mini OHLC candles from bars) or `winloss` (equal bars up or down for each rise or fall).
   */
  readonly type?: 'line' | 'columns' | 'candles' | 'winloss';
  /** Line shape: straight segments (default), a smooth curve that never overshoots, or steps. */
  readonly curve?: 'linear' | 'smooth' | 'step';
  /**
   * `trend` (default): one colour, up or down by the overall move. `baseline`: the line and area are green
   * above the baseline (or the first value) and red below it.
   */
  readonly colorMode?: 'trend' | 'baseline';
  /** Fixed line colour (overrides the trend colour; `trend` means the default). */
  readonly color?: string;
  readonly upColor?: string;
  readonly downColor?: string;
  /** Line width in CSS px (default 1.5). */
  readonly lineWidth?: number;
  /** Fade an area under the line (default true). */
  readonly fill?: boolean;
  /** Dots on the first, last, highest or lowest value (default: last). */
  readonly markers?: readonly SparklineMarker[];
  /** Write the high and low values next to their markers (default false). */
  readonly markerLabels?: boolean;
  /** Dot at the last value (default true). Older switch; `markers` takes precedence. */
  readonly lastPoint?: boolean;
  /** Reference value (e.g. previous close), drawn as a dotted line and used for the trend; default none. */
  readonly baseline?: number | null;
  /** Space kept free at the edges (default 2). */
  readonly padding?: number;
  /** Colours of the trend, markers and baseline (default dark theme). */
  readonly theme?: ThemeInput;
  /** Format of values in labels (default: price with 2 decimals). */
  readonly priceFormat?: PriceFormat;
  /** Rewrites formatted numbers, e.g. into local digits. */
  readonly formatDigits?: ((text: string) => string) | null;
  /** Font family of labels. */
  readonly fontFamily?: string;
  /** Position in the drawn points of a scrubbed point: what follows it is dimmed. Default none. */
  readonly scrubIndex?: number;
  /** Share of the width drawn, 0–1 (entry animation; default 1). */
  readonly reveal?: number;
}

export type SparklineResult = SparklineGeometry & { readonly color: string };

const DEFAULT_FONT =
  "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";

/** Colour the style gives a sparkline with this geometry. */
function lineColor(style: SparklineStyle, theme: ChartTheme, g: SparklineGeometry): string {
  if (style.color && style.color !== 'trend') return style.color;
  return g.trend === 'down'
    ? (style.downColor ?? theme.downColor)
    : (style.upColor ?? theme.upColor);
}

/** `rgba()` of a `#rrggbb`/`#rgb`/`rgb()` colour; other colours unchanged. */
function withAlpha(color: string, alpha: number): string {
  const c = color.trim();
  let rgb: number[] | null = null;
  if (/^#[0-9a-f]{6}$/i.test(c)) rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  else if (/^#[0-9a-f]{3}$/i.test(c)) rgb = [1, 2, 3].map((i) => parseInt(c[i]! + c[i]!, 16));
  else {
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
    if (m) rgb = [m[1], m[2], m[3]].map(Number);
  }
  return rgb ? `rgba(${rgb.join(', ')}, ${alpha})` : color;
}

/** Traces the line through `items` (offset by the rect) with the chosen curve. */
function trace(
  ctx: CanvasRenderingContext2D,
  items: readonly SparklineItem[],
  ox: number,
  oy: number,
  curve: 'linear' | 'smooth' | 'step',
): void {
  const n = items.length;
  ctx.moveTo(ox + items[0]!.x, oy + items[0]!.y);
  if (curve === 'step') {
    for (let i = 1; i < n; i++) {
      ctx.lineTo(ox + items[i]!.x, oy + items[i - 1]!.y);
      ctx.lineTo(ox + items[i]!.x, oy + items[i]!.y);
    }
    return;
  }
  if (curve === 'linear' || n < 3) {
    for (let i = 1; i < n; i++) ctx.lineTo(ox + items[i]!.x, oy + items[i]!.y);
    return;
  }
  // Monotone cubic (Fritsch–Carlson): smooth, and never above the highest or below the lowest point between
  // two points, so a sparkline never shows a price that did not happen.
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(items[i + 1]!.x - items[i]!.x);
    slope.push(dx[i]! > 0 ? (items[i + 1]!.y - items[i]!.y) / dx[i]! : 0);
  }
  const tangent: number[] = [slope[0]!];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (a * b <= 0) tangent.push(0);
    else {
      const w1 = 2 * dx[i]! + dx[i - 1]!;
      const w2 = dx[i]! + 2 * dx[i - 1]!;
      tangent.push((w1 + w2) / (w1 / a + w2 / b));
    }
  }
  tangent.push(slope[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    const p = items[i]!;
    const q = items[i + 1]!;
    const h = dx[i]! / 3;
    ctx.bezierCurveTo(
      ox + p.x + h,
      oy + p.y + tangent[i]! * h,
      ox + q.x - h,
      oy + q.y - tangent[i + 1]! * h,
      ox + q.x,
      oy + q.y,
    );
  }
}

/**
 * Draws a sparkline into `rect` of an existing context (CSS px, the context already scaled for the pixel
 * ratio): use it to draw many rows of a watchlist or table on one canvas. Returns the geometry and colour.
 */
export function drawSparkline(
  ctx: CanvasRenderingContext2D,
  data: SparklineData,
  rect: LayoutRect,
  style: SparklineStyle = {},
): SparklineResult {
  const theme = resolveTheme(style.theme ?? 'dark');
  const type = style.type ?? 'line';
  const hasBars = data.some((p) => typeof p === 'object' && p !== null && 'close' in p);
  const candles = type === 'candles' && hasBars;
  const g = sparklinePoints(data, {
    width: rect.width,
    height: rect.height,
    padding: style.padding ?? 2,
    baseline: style.baseline ?? null,
    range: candles ? 'highLow' : 'close',
  });
  const color = lineColor(style, theme, g);
  const items = g.items;
  if (!items.length) return { ...g, color };
  const up = style.upColor ?? theme.upColor;
  const down = style.downColor ?? theme.downColor;
  const ox = rect.x;
  const oy = rect.y;
  const bottom = oy + rect.height;
  const step =
    items.length > 1 ? (items[items.length - 1]!.x - items[0]!.x) / (items.length - 1) : rect.width;
  const reveal = Math.max(0, Math.min(1, style.reveal ?? 1));
  const scrub =
    style.scrubIndex !== undefined && style.scrubIndex >= 0 && style.scrubIndex < items.length
      ? items[style.scrubIndex]!
      : null;
  /** Regions drawn at full strength and dimmed (after the scrubbed point). */
  const regions: { x0: number; x1: number; alpha: number }[] = scrub
    ? [
        { x0: ox, x1: ox + scrub.x + 0.5, alpha: 1 },
        { x0: ox + scrub.x + 0.5, x1: ox + rect.width, alpha: 0.3 },
      ]
    : [{ x0: ox, x1: ox + rect.width * reveal, alpha: 1 }];
  const clipped = scrub !== null || reveal < 1;
  const inRegion = (layer: () => void) => {
    for (const r of regions) {
      ctx.save();
      if (clipped) {
        ctx.beginPath();
        ctx.rect(r.x0, oy, Math.max(0, r.x1 - r.x0), rect.height);
        ctx.clip();
      }
      ctx.globalAlpha = r.alpha;
      layer();
      ctx.restore();
    }
  };

  ctx.save();
  const splitValue = style.colorMode === 'baseline' ? (style.baseline ?? g.first) : style.baseline;
  const splitY =
    splitValue !== null && splitValue !== undefined && Number.isFinite(splitValue)
      ? g.valueToY(splitValue)
      : null;
  if (splitY !== null && type !== 'winloss') {
    ctx.strokeStyle = theme.crosshairColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(ox, oy + Math.round(splitY) + 0.5);
    ctx.lineTo(ox + rect.width, oy + Math.round(splitY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (type === 'columns' || (type === 'candles' && !candles)) {
    const width = Math.max(1, Math.min(12, step * 0.7));
    const base = splitY ?? rect.height - (style.padding ?? 2);
    inRegion(() => {
      items.forEach((item, i) => {
        const rising = i === 0 || item.value >= items[i - 1]!.value;
        ctx.fillStyle = rising ? up : down;
        const top = Math.min(item.y, base);
        ctx.fillRect(
          ox + item.x - width / 2,
          oy + top,
          width,
          Math.max(1, Math.abs(base - item.y)),
        );
      });
    });
  } else if (type === 'candles') {
    const width = Math.max(1, Math.min(10, step * 0.7));
    inRegion(() => {
      for (const item of items) {
        const bar = item.bar;
        if (!bar) continue;
        const rising = bar.close >= bar.open;
        ctx.fillStyle = rising ? up : down;
        const hi = g.valueToY(bar.high);
        const lo = g.valueToY(bar.low);
        ctx.fillRect(ox + Math.round(item.x) - 0.5, oy + hi, 1, Math.max(1, lo - hi));
        const yo = g.valueToY(bar.open);
        const yc = g.valueToY(bar.close);
        ctx.fillRect(
          ox + item.x - width / 2,
          oy + Math.min(yo, yc),
          width,
          Math.max(1, Math.abs(yc - yo)),
        );
      }
    });
  } else if (type === 'winloss') {
    const mid = oy + rect.height / 2;
    const height = Math.max(1, (rect.height / 2 - (style.padding ?? 2)) * 0.85);
    const width = Math.max(1, Math.min(12, step * 0.7));
    inRegion(() => {
      for (let i = 1; i < items.length; i++) {
        const diff = items[i]!.value - items[i - 1]!.value;
        if (diff === 0) continue;
        ctx.fillStyle = diff > 0 ? up : down;
        ctx.fillRect(ox + items[i]!.x - width / 2, diff > 0 ? mid - height : mid, width, height);
      }
    });
    ctx.fillStyle = withAlpha(theme.crosshairColor, 0.6);
  } else {
    const curve = style.curve ?? 'linear';
    const lineWidth = style.lineWidth ?? 1.5;
    const area = (stroke: string, toY: number) => {
      if (style.fill === false || items.length < 2) return;
      const gradient = ctx.createLinearGradient(0, oy, 0, bottom);
      try {
        gradient.addColorStop(0, withAlpha(stroke, 0.32));
        gradient.addColorStop(1, withAlpha(stroke, 0));
      } catch {
        // Colours the canvas cannot parse: no fill rather than an error.
      }
      ctx.beginPath();
      trace(ctx, items, ox, oy, curve);
      ctx.lineTo(ox + items[items.length - 1]!.x, oy + toY);
      ctx.lineTo(ox + items[0]!.x, oy + toY);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
    };
    const line = (stroke: string) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      trace(ctx, items, ox, oy, curve);
      ctx.stroke();
    };
    inRegion(() => {
      if (style.colorMode === 'baseline' && splitY !== null) {
        // Above the baseline in the up colour, below it in the down colour; areas fill towards the baseline.
        for (const [stroke, y0, y1] of [
          [up, oy, oy + splitY],
          [down, oy + splitY, bottom],
        ] as const) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(ox, y0, rect.width, Math.max(0, y1 - y0));
          ctx.clip();
          area(stroke, splitY);
          line(stroke);
          ctx.restore();
        }
      } else {
        area(color, rect.height);
        line(color);
      }
    });
  }

  // Markers and their labels.
  const markers = style.markers ?? (style.lastPoint === false ? [] : ['last']);
  const radius = Math.max(1.8, (style.lineWidth ?? 1.5) + 0.6);
  const format = (v: number) => {
    const text = createPriceFormatter(style.priceFormat ?? { type: 'price', precision: 2 })(v);
    return style.formatDigits ? style.formatDigits(text) : text;
  };
  const markerAt = (marker: SparklineMarker): [SparklineItem, string] => {
    switch (marker) {
      case 'first':
        return [items[0]!, color];
      case 'high':
        return [items[g.highIndex]!, up];
      case 'low':
        return [items[g.lowIndex]!, down];
      default:
        return [items[items.length - 1]!, color];
    }
  };
  for (const marker of markers) {
    const [item, fill] = markerAt(marker);
    if (reveal < 1 && item.x > rect.width * reveal) continue;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(ox + item.x, oy + item.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  if (style.markerLabels && reveal >= 1) {
    const size = Math.max(9, Math.min(11, rect.height / 3.2));
    ctx.font = fontString(size, style.fontFamily ?? DEFAULT_FONT);
    ctx.textBaseline = 'middle';
    for (const marker of ['high', 'low'] as const) {
      if (!markers.includes(marker)) continue;
      const [item, fill] = markerAt(marker);
      const text = format(item.value);
      const width = ctx.measureText(text).width;
      // Beside the marker at its height: a high or low is a peak, so the line falls away on both sides and
      // the label sits in clear space. On the side with more room; kept inside the rectangle.
      const right = item.x + radius + 3 + width <= rect.width || item.x < rect.width / 2;
      ctx.textAlign = right ? 'left' : 'right';
      const x = right
        ? Math.min(ox + item.x + radius + 3, ox + rect.width - width)
        : Math.max(ox + item.x - radius - 3, ox + width);
      const y = oy + Math.max(size / 2, Math.min(rect.height - size / 2, item.y));
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
  return { ...g, color };
}

/** A point of a sparkline as hovered, focused or selected. */
export interface SparklineHover {
  /** Position in the input data. */
  readonly index: number;
  readonly value: number;
  /** The point's time, null for plain numbers. */
  readonly time: number | null;
  /** Difference from the first value (or the baseline). */
  readonly change: number;
  /** The same in percent (null when the reference is 0). */
  readonly changePercent: number | null;
  /** The bar, for OHLC input. */
  readonly bar: OhlcBar | null;
}

export interface SparklineEvents {
  /** The pointer or keyboard moved to a point, or away from all points (null). */
  hover: { readonly point: SparklineHover | null };
  /** A point was clicked (or Enter on a focused point). */
  select: { readonly point: SparklineHover };
}

export interface SparklineOptions extends SparklineStyle, LocaleOptions {
  /** Size in CSS px (default 100 × 28). With `autoSize` the element follows its container. */
  readonly width?: number;
  readonly height?: number;
  readonly autoSize?: boolean;
  readonly data?: SparklineData;
  /** Accessible name, e.g. the symbol (default "Sparkline"); the trend, low and high are appended. */
  readonly label?: string;
  /** Hovering shows a crosshair, a halo on the point and a tooltip, and dims what follows (default true). */
  readonly interactive?: boolean;
  /** A floating tooltip with date, value and change (and OHLC and volume for bars); default true. */
  readonly tooltip?: boolean;
  /** Replaces the tooltip's lines. */
  readonly tooltipFormat?: (point: SparklineHover) => readonly string[];
  /**
   * Show the last value in the corner, and the hovered value while scrubbing (default false). Room is kept
   * for it at the top.
   */
  readonly valueLabel?: boolean;
  /**
   * Take keyboard focus: arrow keys, Home and End scrub, Enter selects, Escape leaves; each point is
   * announced. Off by default so a table of hundreds of sparklines stays quick to move through.
   */
  readonly focusable?: boolean;
  /** Draw the line in from the left on first show (default false; skipped with reduced motion). */
  readonly animate?: boolean;
  /** Time zone of tooltip dates (default: this computer's). */
  readonly timeZone?: string;
  /**
   * Calendar of tooltip dates (default `gregory`, like the chart axes; `persian` for Solar Hijri,
   * `islamic-umalqura` for Hijri).
   */
  readonly calendar?: string;
  /** Formats tooltip dates (replaces the built-in date format). */
  readonly formatTime?: (time: number) => string;
  /** Background colour; transparent by default, so it takes the colour of the table or card behind it. */
  readonly background?: string;
}

const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0';
const ANIMATION_MS = 600;

/**
 * A small chart without axes for watchlists and tables: line (straight, smooth or stepped, one colour or split
 * at a baseline), columns, mini candles or win/loss bars, with markers and an optional value label. Hovering
 * scrubs through the points with a crosshair and a floating tooltip (date, value, change, OHLC, volume).
 * It is an image to assistive technology unless `focusable` makes it a keyboard-operable group.
 */
export class Sparkline {
  private readonly root: HTMLDivElement;
  private readonly main: Canvas2DSurface;
  private readonly overlay: Canvas2DSurface;
  private readonly scheduler: FrameScheduler;
  private readonly emitter = new EventEmitter<SparklineEvents>();
  private options: SparklineOptions;
  private geometry: SparklineResult | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private size = { width: 0, height: 0 };
  private offs: Unsubscribe[] = [];
  private listeners: Unsubscribe[] = [];
  private live: HTMLDivElement | null = null;
  private tip: HTMLDivElement | null = null;
  private hovered = -1;
  private animation: { start: number | null; progress: number } = { start: null, progress: 1 };
  private finishAnimation = false;
  /** New data arrived while scrubbing: report the scrubbed point again after drawing. */
  private rehover = false;
  private _destroyed = false;

  constructor(container: HTMLElement, options: SparklineOptions = {}) {
    if (!container || typeof container.appendChild !== 'function')
      throw new OverviewError('a container element is required');
    this.options = options;
    const root = container.ownerDocument.createElement('div');
    root.className = 'mc-sparkline';
    root.style.cssText =
      'position:relative;display:inline-block;vertical-align:middle;overflow:hidden;outline-offset:1px';
    this.root = root;
    // Both layers transparent (the chart's data layer is opaque): a sparkline sits on tables and cards. The
    // data layer is made from an overlay surface and stops taking pointer input.
    this.main = canvas2dBackend.createSurface(root, 'overlay');
    this.main.element.setAttribute('data-layer', 'main');
    this.main.element.style.pointerEvents = 'none';
    this.main.element.style.touchAction = '';
    this.overlay = canvas2dBackend.createSurface(root, 'overlay');
    // Let a table or page scroll vertically on touch screens; horizontal moves scrub.
    this.overlay.element.style.touchAction = 'pan-y';
    this.main.element.setAttribute('aria-hidden', 'true');
    this.overlay.element.setAttribute('aria-hidden', 'true');
    container.appendChild(root);
    this.scheduler = new FrameScheduler(() => this.draw());
    if (options.animate && !this.reducedMotion()) this.animation = { start: null, progress: 0 };
    this.watchLocale();
    this.applySize();
    this.applyMode();
    this.bindInput();
    this.scheduler.invalidate(1);
  }

  element(): HTMLElement {
    return this.root;
  }

  get destroyed(): boolean {
    return this._destroyed;
  }

  on<K extends keyof SparklineEvents>(
    event: K,
    listener: (payload: SparklineEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  setData(data: SparklineData): void {
    this.applyOptions({ data });
  }

  applyOptions(patch: Partial<SparklineOptions>): void {
    if (this._destroyed) throw new OverviewError('this view has been destroyed');
    this.options = { ...this.options, ...patch };
    if ('i18n' in patch) this.watchLocale();
    if ('width' in patch || 'height' in patch || 'autoSize' in patch) this.applySize();
    if ('focusable' in patch) this.applyMode();
    // A scrub survives new data (realtime updates); the next drawing reports the point's new value.
    if ('data' in patch && this.hovered >= 0) this.rehover = true;
    if (patch.interactive === false || patch.tooltip === false) this.hideTip();
    this.scheduler.invalidate(1);
  }

  /** Draws pending changes now and ends the entry animation (tests, screenshots). */
  render(): void {
    if (this._destroyed) return;
    this.finishAnimation = true;
    this.scheduler.invalidate(1);
    this.scheduler.flush();
  }

  /** The line colour of the last drawing. */
  color(): string | null {
    this.render();
    return this.geometry?.color ?? null;
  }

  /** Data index of the hovered or focused point, or -1. */
  hoverIndex(): number {
    return this.geometry?.items[this.hovered]?.index ?? -1;
  }

  /** Entry animation progress, 0–1. */
  progress(): number {
    return this.animation.progress;
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.scheduler.destroy();
    this.resizeObserver?.disconnect();
    for (const off of [...this.offs.splice(0), ...this.listeners.splice(0)]) off();
    this.tip?.remove();
    this.tip = null;
    this.main.destroy();
    this.overlay.destroy();
    this.root.remove();
    this.emitter.clear();
  }

  // ───────────────────────────── internals ─────────────────────────────

  private reducedMotion(): boolean {
    const view = this.root?.ownerDocument.defaultView ?? null;
    try {
      return !!view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }

  private watchLocale(): void {
    for (const off of this.offs.splice(0)) off();
    if (this.options.i18n)
      this.offs.push(this.options.i18n.on('change', () => this.scheduler.invalidate(1)));
  }

  private applySize(): void {
    const width = this.options.width ?? 100;
    const height = this.options.height ?? 28;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.options.autoSize) {
      this.root.style.width = '100%';
      this.root.style.height = '100%';
      const measure = () => {
        const r = this.root.getBoundingClientRect();
        this.size = { width: Math.floor(r.width), height: Math.floor(r.height) };
        this.scheduler.invalidate(1);
      };
      const RO = (this.root.ownerDocument.defaultView as (Window & typeof globalThis) | null)
        ?.ResizeObserver;
      if (RO) {
        this.resizeObserver = new RO(measure);
        this.resizeObserver.observe(this.root);
      }
      measure();
    } else {
      this.root.style.width = `${width}px`;
      this.root.style.height = `${height}px`;
      this.size = { width, height };
    }
  }

  /** An image by default; a focusable group with a live region when `focusable`. */
  private applyMode(): void {
    if (this.options.focusable) {
      this.root.tabIndex = 0;
      this.root.setAttribute('role', 'group');
      if (!this.live) {
        this.live = this.root.ownerDocument.createElement('div');
        this.live.setAttribute('aria-live', 'polite');
        this.live.setAttribute('aria-atomic', 'true');
        this.live.style.cssText = VISUALLY_HIDDEN;
        this.root.appendChild(this.live);
      }
    } else {
      this.root.removeAttribute('tabindex');
      this.root.setAttribute('role', 'img');
      this.root.removeAttribute('aria-roledescription');
      this.live?.remove();
      this.live = null;
    }
  }

  private bindInput(): void {
    const el = this.overlay.element;
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
    ) => {
      target.addEventListener(type, handler as EventListener);
      this.listeners.push(() => target.removeEventListener(type, handler as EventListener));
    };
    const x = (event: MouseEvent) => event.clientX - this.root.getBoundingClientRect().left;
    on(el, 'pointermove', (event) => {
      if (this.options.interactive === false || !this.ready()) return;
      this.setHovered(this.geometry!.nearest(x(event)));
    });
    on(el, 'pointerdown', (event) => {
      if (this.options.interactive === false || !this.ready()) return;
      this.setHovered(this.geometry!.nearest(x(event)));
    });
    on(el, 'pointerleave', () => {
      if (this.options.interactive !== false) this.setHovered(-1);
    });
    on(el, 'click', (event) => {
      if (this.options.interactive === false || !this.ready()) return;
      const index = this.geometry!.nearest(x(event));
      const point = this.hoverPoint(index);
      if (point) this.emitter.emit('select', { point });
    });
    on(this.root, 'keydown', (event) => {
      if (!this.options.focusable || !this.ready()) return;
      const count = this.geometry!.items.length;
      if (!count) return;
      let handled = true;
      switch (event.key) {
        case 'ArrowLeft':
          this.setHovered(this.hovered < 0 ? count - 1 : Math.max(0, this.hovered - 1));
          break;
        case 'ArrowRight':
          this.setHovered(this.hovered < 0 ? 0 : Math.min(count - 1, this.hovered + 1));
          break;
        case 'Home':
          this.setHovered(0);
          break;
        case 'End':
          this.setHovered(count - 1);
          break;
        case 'Enter':
        case ' ': {
          const point = this.hoverPoint(this.hovered);
          if (point) this.emitter.emit('select', { point });
          else handled = false;
          break;
        }
        case 'Escape':
          handled = this.hovered >= 0;
          this.setHovered(-1);
          break;
        default:
          handled = false;
      }
      if (handled) event.preventDefault();
    });
    on(this.root, 'blur', () => {
      if (this.options.focusable) this.setHovered(-1);
    });
  }

  /** Draws pending changes before input is mapped to points; true when there is a drawing to use. */
  private ready(): boolean {
    this.scheduler.flush();
    return this.geometry !== null;
  }

  private setHovered(position: number): void {
    if (position === this.hovered) return;
    this.hovered = position;
    const point = this.hoverPoint(position);
    this.emitter.emit('hover', { point });
    if (this.live) this.live.textContent = point ? this.describePoint(point) : '';
    // The dimming after the scrubbed point is on the data layer.
    this.scheduler.invalidate(1);
    this.scheduler.flush();
  }

  private hoverPoint(position: number): SparklineHover | null {
    const g = this.geometry;
    const item = g?.items[position];
    if (!g || !item) return null;
    const reference = this.options.baseline ?? g.first ?? item.value;
    const change = item.value - reference;
    return {
      index: item.index,
      value: item.value,
      time: item.time,
      change,
      changePercent: reference !== 0 ? (change / Math.abs(reference)) * 100 : null,
      bar: item.bar,
    };
  }

  private t(): Translate {
    return translatorFor(this.options);
  }

  private formatValue(value: number): string {
    const text = createPriceFormatter(this.options.priceFormat ?? { type: 'price', precision: 2 })(
      value,
    );
    const digits = digitsFor(this.options);
    return digits ? digits(text) : text;
  }

  private formatDate(time: number | null, index: number): string {
    if (time === null) return this.t()('overview.point', { index: this.formatCount(index + 1) });
    if (this.options.formatTime) return this.options.formatTime(time);
    const g = this.geometry;
    let stepMs = Infinity;
    if (g)
      for (let i = 1; i < g.items.length; i++) {
        const a = g.items[i - 1]!.time;
        const b = g.items[i]!.time;
        if (a !== null && b !== null && b > a) stepMs = Math.min(stepMs, b - a);
      }
    const i18n = this.options.i18n;
    const locale = i18n ? i18n.formatLocale : (this.options.locale ?? 'en');
    const native = !!digitsFor(this.options);
    const options: Intl.DateTimeFormatOptions = {
      dateStyle: 'medium',
      ...(stepMs < 86_400_000 ? { timeStyle: 'short' as const } : {}),
      ...(this.options.timeZone ? { timeZone: this.options.timeZone } : {}),
      calendar: this.options.calendar ?? 'gregory',
      ...(native ? {} : { numberingSystem: 'latn' }),
    };
    try {
      return new Intl.DateTimeFormat(
        native ? locale.replace(/-u-nu-latn\b/, '') : locale,
        options,
      ).format(time);
    } catch {
      return new Date(time).toISOString().slice(0, 10);
    }
  }

  private formatCount(n: number): string {
    const digits = digitsFor(this.options);
    return digits ? digits(String(n)) : String(n);
  }

  private changeText(point: SparklineHover): string {
    const sign = point.change > 0 ? '+' : point.change < 0 ? MINUS : '';
    const percent = signedPercent(point.changePercent, digitsFor(this.options)) || '';
    const abs = `${sign}${this.formatValue(Math.abs(point.change))}`;
    return percent ? `${abs} (${percent})` : abs;
  }

  private tooltipLines(point: SparklineHover): readonly string[] {
    if (this.options.tooltipFormat) return this.options.tooltipFormat(point);
    const t = this.t();
    const lines = [
      this.formatDate(point.time, point.index),
      this.formatValue(point.value),
      this.changeText(point),
    ];
    const bar = point.bar;
    if (bar) {
      lines.push(
        t('overview.ohlc', {
          open: this.formatValue(bar.open),
          high: this.formatValue(bar.high),
          low: this.formatValue(bar.low),
          close: this.formatValue(bar.close),
        }),
      );
      if (typeof bar.volume === 'number' && Number.isFinite(bar.volume)) {
        const volume = createPriceFormatter({ type: 'volume', precision: 1 })(bar.volume);
        const digits = digitsFor(this.options);
        lines.push(t('overview.volumeValue', { value: digits ? digits(volume) : volume }));
      }
    }
    return lines;
  }

  private describePoint(point: SparklineHover): string {
    const separator = this.t()('overview.separator');
    return [
      this.formatDate(point.time, point.index),
      this.formatValue(point.value),
      this.changeText(point),
    ].join(separator);
  }

  private draw(): void {
    if (this._destroyed) return;
    const { width, height } = this.size;
    const ratio = this.root.ownerDocument.defaultView?.devicePixelRatio;
    const pr = ratio && ratio > 0 ? ratio : 1;
    this.main.resize(width, height, pr);
    this.overlay.resize(width, height, pr);
    const data = this.options.data ?? [];

    // Entry animation: grows from the left, then stays.
    const anim = this.animation;
    if (anim.progress < 1) {
      if (this.finishAnimation || !data.length) anim.progress = data.length ? 1 : 0;
      else {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        anim.start ??= now;
        const t = Math.min(1, (now - anim.start) / ANIMATION_MS);
        anim.progress = 1 - (1 - t) ** 3;
        if (anim.progress < 1) this.scheduler.invalidate(1);
      }
    }
    this.finishAnimation = false;

    const ctx = this.main.context;
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (this.options.background) {
      ctx.fillStyle = this.options.background;
      ctx.fillRect(0, 0, width, height);
    }
    const top = this.options.valueLabel ? Math.min(14, Math.floor(height / 3)) : 0;
    const digits = digitsFor(this.options);
    this.geometry = drawSparkline(
      ctx,
      data,
      { x: 0, y: top, width, height: Math.max(0, height - top) },
      {
        ...this.options,
        formatDigits: digits,
        reveal: anim.progress,
        scrubIndex: this.options.interactive === false ? -1 : this.hovered,
      },
    );
    // Geometry x/y are relative to the drawn rectangle: shift y for the label strip.
    if (top) this.shiftGeometry(top);
    if (this.rehover) {
      this.rehover = false;
      if (this.hovered >= this.geometry.items.length) this.hovered = -1;
      if (this.live && this.hovered < 0) this.live.textContent = '';
      this.emitter.emit('hover', { point: this.hoverPoint(this.hovered) });
    } else if (this.hovered >= this.geometry.items.length) this.hovered = -1;
    this.drawOverlay(pr);
    this.updateLabel();
  }

  /** Item positions in the element's coordinates (the drawing may start below the value label). */
  private shiftGeometry(top: number): void {
    const g = this.geometry!;
    const items = g.items.map((i) => ({ ...i, y: i.y + top }));
    this.geometry = { ...g, items, points: items.map((i) => [i.x, i.y] as const) };
  }

  private drawOverlay(pr: number): void {
    const ctx = this.overlay.context;
    const { width, height } = this.size;
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const g = this.geometry;
    const theme = resolveTheme(this.options.theme ?? 'dark');
    const item = g?.items[this.hovered];
    if (g && item && this.options.interactive !== false) {
      ctx.save();
      ctx.strokeStyle = withAlpha(theme.crosshairColor, 0.9);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(item.x) + 0.5, 0);
      ctx.lineTo(Math.round(item.x) + 0.5, height);
      ctx.stroke();
      ctx.setLineDash([]);
      const color =
        this.options.colorMode === 'baseline'
          ? item.value >= (this.options.baseline ?? g.first ?? item.value)
            ? (this.options.upColor ?? theme.upColor)
            : (this.options.downColor ?? theme.downColor)
          : g.color;
      ctx.fillStyle = withAlpha(color, 0.22);
      ctx.beginPath();
      ctx.arc(item.x, item.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = theme.background;
      ctx.beginPath();
      ctx.arc(item.x, item.y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(item.x, item.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (this.options.valueLabel && g && g.items.length) {
      const shown = item ?? g.items[g.items.length - 1]!;
      const text = this.formatValue(shown.value);
      const size = Math.max(9, Math.min(12, height / 3));
      ctx.font = fontString(size, this.options.fontFamily ?? DEFAULT_FONT, '600');
      ctx.textBaseline = 'top';
      const rtl = directionFor(this.options) === 'rtl';
      ctx.textAlign = rtl ? 'left' : 'right';
      ctx.direction = 'ltr';
      ctx.fillStyle = item ? theme.textColor : g.color;
      ctx.fillText(text, rtl ? 1 : width - 1, 0);
    }
    this.updateTip();
  }

  private updateTip(): void {
    const g = this.geometry;
    const item = g?.items[this.hovered];
    if (!g || !item || this.options.interactive === false || this.options.tooltip === false) {
      this.hideTip();
      return;
    }
    const point = this.hoverPoint(this.hovered)!;
    const doc = this.root.ownerDocument;
    const theme = resolveTheme(this.options.theme ?? 'dark');
    if (!this.tip) {
      // In the document body so it is not cut off by a table cell's overflow.
      const tip = doc.createElement('div');
      tip.className = 'mc-sparkline-tooltip';
      tip.setAttribute('aria-hidden', 'true');
      tip.style.cssText =
        'position:fixed;z-index:2147483000;pointer-events:none;padding:6px 9px;border-radius:6px;line-height:1.4;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.28);font-variant-numeric:tabular-nums';
      doc.body.appendChild(tip);
      this.tip = tip;
    }
    const tip = this.tip;
    tip.dir = directionFor(this.options);
    tip.style.background = theme.crosshairLabelBackground;
    tip.style.color = theme.crosshairLabelText;
    tip.style.font = fontString(12, this.options.fontFamily ?? DEFAULT_FONT);
    const lines = this.tooltipLines(point);
    const accent = point.change > 0 ? theme.upColor : point.change < 0 ? theme.downColor : '';
    tip.replaceChildren(
      ...lines.map((text, i) => {
        const line = doc.createElement('div');
        line.textContent = text;
        if (!this.options.tooltipFormat) {
          if (i === 0) line.style.opacity = '0.75';
          if (i === 1) line.style.fontWeight = '700';
          if (i === 2 && accent) line.style.color = accent;
          if (i > 2) line.style.opacity = '0.85';
        }
        return line;
      }),
    );
    tip.style.display = lines.length ? 'block' : 'none';
    // Above the sparkline, centred on the point; below when there is no room; inside the viewport.
    const rect = this.root.getBoundingClientRect();
    const view = doc.defaultView;
    const vw = view?.innerWidth ?? 0;
    const w = tip.offsetWidth || 120;
    const h = tip.offsetHeight || lines.length * 17 + 12;
    let left = rect.left + item.x - w / 2;
    left = Math.max(4, vw ? Math.min(left, vw - w - 4) : left);
    const above = rect.top - h - 8;
    const top = above >= 4 ? above : rect.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  private hideTip(): void {
    if (this.tip) this.tip.style.display = 'none';
  }

  private updateLabel(): void {
    const t = this.t();
    const g = this.geometry!;
    const digits = digitsFor(this.options);
    const change = signedPercent(g.change, digits);
    const trend =
      g.change === null || g.trend === 'flat'
        ? t('overview.trend.flat')
        : t(g.trend === 'up' ? 'overview.trend.up' : 'overview.trend.down', { change });
    const label = this.options.label ?? t('overview.sparkline');
    this.root.dir = directionFor(this.options);
    if (this.options.focusable)
      this.root.setAttribute('aria-roledescription', t('overview.sparkline'));
    if (!g.items.length) {
      this.root.setAttribute('aria-label', `${label}: ${t('overview.noData')}`);
      return;
    }
    const parts = [trend];
    if (g.items.length > 1)
      parts.push(
        t('overview.lowValue', { value: this.formatValue(g.min!) }),
        t('overview.highValue', { value: this.formatValue(g.max!) }),
      );
    this.root.setAttribute('aria-label', `${label}: ${parts.join(t('overview.separator'))}`);
  }
}

/** Creates a sparkline in `container`. */
export function createSparkline(container: HTMLElement, options: SparklineOptions = {}): Sparkline {
  return new Sparkline(container, options);
}
