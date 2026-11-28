import { FrameScheduler, canvas2dBackend, resolveTheme } from '@market-chart/core';
import type { Canvas2DSurface, ChartTheme, ThemeInput, Unsubscribe } from '@market-chart/core';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import { digitsFor, directionFor, signedPercent, translatorFor } from './locale.js';
import type { LocaleOptions } from './locale.js';
import { sparklinePoints } from './sparkline-geometry.js';
import type { SparklineData, SparklineGeometry } from './sparkline-geometry.js';

export interface SparklineStyle {
  /** Line colour, or `trend` (default): up colour when the last value is above the first, else down. */
  readonly color?: string;
  readonly upColor?: string;
  readonly downColor?: string;
  /** Line width in CSS px (default 1.5). */
  readonly lineWidth?: number;
  /** Fade an area under the line (default true). */
  readonly fill?: boolean;
  /** Dot at the last value (default true). */
  readonly lastPoint?: boolean;
  /** Reference value (e.g. previous close), drawn as a dotted line and used for the trend; default none. */
  readonly baseline?: number | null;
  /** Space kept free at the edges (default 2). */
  readonly padding?: number;
  /** Colours of `trend` and the baseline (default dark theme). */
  readonly theme?: ThemeInput;
}

/** Colour the style gives a sparkline with this geometry. */
function lineColor(style: SparklineStyle, theme: ChartTheme, g: SparklineGeometry): string {
  if (style.color && style.color !== 'trend') return style.color;
  return g.trend === 'down'
    ? (style.downColor ?? theme.downColor)
    : (style.upColor ?? theme.upColor);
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
): SparklineGeometry & { readonly color: string } {
  const theme = resolveTheme(style.theme ?? 'dark');
  const g = sparklinePoints(data, {
    width: rect.width,
    height: rect.height,
    padding: style.padding ?? 2,
    baseline: style.baseline ?? null,
  });
  const color = lineColor(style, theme, g);
  const points = g.points;
  if (!points.length) return { ...g, color };
  ctx.save();
  if (g.baselineY !== null) {
    ctx.strokeStyle = theme.crosshairColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + Math.round(g.baselineY) + 0.5);
    ctx.lineTo(rect.x + rect.width, rect.y + Math.round(g.baselineY) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const trace = () => {
    ctx.moveTo(rect.x + points[0]![0], rect.y + points[0]![1]);
    for (let i = 1; i < points.length; i++)
      ctx.lineTo(rect.x + points[i]![0], rect.y + points[i]![1]);
  };
  if (style.fill !== false && points.length > 1) {
    const gradient = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.height);
    try {
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, 'transparent');
    } catch {
      // Colours the canvas cannot parse: no fill rather than an error.
    }
    ctx.beginPath();
    trace();
    ctx.lineTo(rect.x + points[points.length - 1]![0], rect.y + rect.height);
    ctx.lineTo(rect.x + points[0]![0], rect.y + rect.height);
    ctx.closePath();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = style.lineWidth ?? 1.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  trace();
  ctx.stroke();
  if (style.lastPoint !== false) {
    const [x, y] = points[points.length - 1]!;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(rect.x + x, rect.y + y, Math.max(1.5, (style.lineWidth ?? 1.5) + 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return { ...g, color };
}

export interface SparklineOptions extends SparklineStyle, LocaleOptions {
  /** Size in CSS px (default 100 × 28). With `autoSize` the element follows its container. */
  readonly width?: number;
  readonly height?: number;
  readonly autoSize?: boolean;
  readonly data?: SparklineData;
  /** Accessible name, e.g. the symbol (default "Sparkline"); the trend is appended. */
  readonly label?: string;
}

/**
 * A small line chart without axes for watchlists and tables. It is an image to assistive technology
 * (`role="img"`, labelled with its trend) and takes no keyboard focus, so a table of hundreds stays usable.
 */
export class Sparkline {
  private readonly root: HTMLDivElement;
  private readonly surface: Canvas2DSurface;
  private readonly scheduler: FrameScheduler;
  private options: SparklineOptions;
  private geometry: (SparklineGeometry & { color: string }) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private size = { width: 0, height: 0 };
  private offs: Unsubscribe[] = [];
  private _destroyed = false;

  constructor(container: HTMLElement, options: SparklineOptions = {}) {
    if (!container || typeof container.appendChild !== 'function')
      throw new OverviewError('a container element is required');
    this.options = options;
    const root = container.ownerDocument.createElement('div');
    root.className = 'mc-sparkline';
    root.setAttribute('role', 'img');
    root.style.cssText =
      'position:relative;display:inline-block;vertical-align:middle;overflow:hidden';
    this.root = root;
    this.surface = canvas2dBackend.createSurface(root, 'main');
    container.appendChild(root);
    this.scheduler = new FrameScheduler(() => this.draw());
    this.watchLocale();
    this.applySize();
    this.scheduler.invalidate(1);
  }

  element(): HTMLElement {
    return this.root;
  }

  get destroyed(): boolean {
    return this._destroyed;
  }

  setData(data: SparklineData): void {
    this.applyOptions({ data });
  }

  applyOptions(patch: Partial<SparklineOptions>): void {
    if (this._destroyed) throw new OverviewError('this view has been destroyed');
    this.options = { ...this.options, ...patch };
    if ('i18n' in patch) this.watchLocale();
    if ('width' in patch || 'height' in patch || 'autoSize' in patch) this.applySize();
    this.scheduler.invalidate(1);
  }

  /** Draws pending changes now (tests, screenshots). */
  render(): void {
    if (!this._destroyed) this.scheduler.flush();
  }

  /** The line colour of the last drawing. */
  color(): string | null {
    this.render();
    return this.geometry?.color ?? null;
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.scheduler.destroy();
    this.resizeObserver?.disconnect();
    for (const off of this.offs.splice(0)) off();
    this.surface.destroy();
    this.root.remove();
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

  private draw(): void {
    if (this._destroyed) return;
    const { width, height } = this.size;
    const ratio = this.root.ownerDocument.defaultView?.devicePixelRatio;
    const pr = ratio && ratio > 0 ? ratio : 1;
    this.surface.resize(width, height, pr);
    const ctx = this.surface.context;
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.geometry = drawSparkline(
      ctx,
      this.options.data ?? [],
      { x: 0, y: 0, width, height },
      this.options,
    );
    const t = translatorFor(this.options);
    const g = this.geometry;
    const change = signedPercent(g.change, digitsFor(this.options));
    const trend =
      g.change === null || g.trend === 'flat'
        ? t('overview.trend.flat')
        : t(g.trend === 'up' ? 'overview.trend.up' : 'overview.trend.down', { change });
    const label = this.options.label ?? t('overview.sparkline');
    this.root.dir = directionFor(this.options);
    this.root.setAttribute(
      'aria-label',
      g.points.length ? `${label}: ${trend}` : `${label}: ${t('overview.noData')}`,
    );
  }
}

/** Creates a sparkline in `container`. */
export function createSparkline(container: HTMLElement, options: SparklineOptions = {}): Sparkline {
  return new Sparkline(container, options);
}
