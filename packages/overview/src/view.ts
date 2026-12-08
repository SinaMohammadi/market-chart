import {
  EventEmitter,
  FrameScheduler,
  canvas2dBackend,
  contrastText,
  fontString,
  parseColor,
  resolveTheme,
} from '@market-chart/core';
import type { Canvas2DSurface, ChartTheme, ThemeInput, Unsubscribe } from '@market-chart/core';
import type { I18n } from '@market-chart/i18n';
import { neutralColor } from './color-scale.js';
import type { ColorScale } from './color-scale.js';
import { OverviewError } from './errors.js';
import { drawSparkline } from './sparkline.js';
import type { SparklineData } from './sparkline-geometry.js';
import type { LayoutRect } from './layout.js';
import {
  MINUS,
  digitsFor,
  directionFor,
  interpolate,
  signedPercent,
  translatorFor,
} from './locale.js';
import type { OverviewTexts, Translate, TranslationValues } from './locale.js';
import { overviewMessagesEn } from './messages.js';
import type { OverviewMessageKey } from './messages.js';

export interface OverviewViewOptions {
  /** Size in CSS px. Without both, the view follows its container (`autoSize`). */
  readonly width?: number;
  readonly height?: number;
  /** Follow the container's size (default: true unless `width` and `height` are given). */
  readonly autoSize?: boolean;
  /** `dark` (default), `light` or a theme object, shared with the charts. */
  readonly theme?: ThemeInput;
  /** Fill the theme background (default true). */
  readonly background?: boolean;
  /**
   * Translations, direction and digits from `@market-chart/i18n` (e.g. the interface's `ui.i18n`); the view
   * adds its texts for English, Persian and Arabic and follows language changes.
   */
  readonly i18n?: I18n;
  /** Without `i18n`: language of the texts and number formats (default `en`). */
  readonly locale?: string;
  /** Text direction; default from `i18n` or `locale` (`fa` and `ar` are right to left). */
  readonly direction?: 'ltr' | 'rtl';
  /** Draw numbers in the language's digits (default: `i18n.numerals === 'native'`, otherwise Latin). */
  readonly nativeDigits?: boolean;
  /** Your own texts by key, e.g. `{ 'overview.sentiment.greed': 'Hot' }`; the others stay as they are. */
  readonly messages?: OverviewTexts;
  readonly fontFamily?: string;
  /** Base font size in CSS px (default 12). */
  readonly fontSize?: number;
  /** Accessible name (default: the view's kind, e.g. "Market map"). */
  readonly ariaLabel?: string;
  /** Show a card for the hovered or focused item (default true). */
  readonly tooltip?: boolean;
  /**
   * Colour legend under the view (default true for views coloured by a scale). Hovering it highlights the
   * items near the hovered value.
   */
  readonly legend?: boolean;
  /** Most rows of the table offered to screen readers (default 500). */
  readonly tableLimit?: number;
}

/** Tone of a value in a card: rising, falling or neither. */
export type ViewTone = 'up' | 'down' | 'flat';

/** A label and value line of a card. */
export interface ViewCardRow {
  readonly label: string;
  readonly value: string;
  readonly tone?: ViewTone | null;
  /** Colour of a small square in front of the label, e.g. of the line or area it belongs to. */
  readonly color?: string;
}

/**
 * Hover card of an item: everything in it is plain text (set with `textContent`), and everything is also in
 * the announcement or the table for screen readers.
 */
export interface ViewCard {
  readonly title: string;
  readonly subtitle?: string;
  /** Large value next to the title (a price, a correlation). */
  readonly headline?: string;
  /** Coloured pill (a change, a strength). */
  /** `color` overrides the tone's colour, e.g. a cell's colour from the view's scale. */
  readonly badge?: {
    readonly text: string;
    readonly tone: ViewTone;
    readonly color?: string;
  } | null;
  /** Small line chart of the item's recent values. */
  readonly spark?: SparklineData | null;
  readonly rows?: readonly ViewCardRow[];
  /** A share (0–1) shown as a value and a bar. */
  readonly share?: { readonly label: string; readonly value: number } | null;
  /** Rising, unchanged and falling counts, shown as a split bar. */
  readonly breadth?: {
    readonly label: string;
    readonly up: number;
    readonly down: number;
    readonly flat: number;
  } | null;
  /** How to act on the item ("Click or press Enter to open…"). */
  readonly hint?: string;
}

/** Colour legend of a view: its scale between `min` and `max`, with labelled ticks. */
export interface ViewLegend {
  readonly scale: ColorScale;
  readonly min: number;
  readonly max: number;
  readonly ticks: readonly number[];
  readonly format: (value: number) => string;
}

/** `rgba()` of a colour the canvas understands; unparsable colours are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const rgb = parseColor(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

export interface OverviewEvents<T> {
  /** The pointer moved onto an item (or off all items: null). */
  hover: { readonly item: T | null };
  /** An item was clicked or chosen with Enter or Space. */
  select: { readonly item: T };
  /** Keyboard focus moved to an item (or left the view: null). */
  focus: { readonly item: T | null };
}

/** An item the user can hover, focus and select, with its rectangle in CSS px. */
export interface ViewTarget<T> {
  readonly item: T;
  readonly rect: LayoutRect;
}

export interface ViewTable {
  readonly caption: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

const DEFAULT_FONT =
  "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
export const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0';

/** A right-to-left letter (Persian and Arabic digits are not letters). */
const RTL_LETTER = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/**
 * Parts of a label that must not reorder each other. Labels put two spaces between a name and its value; after
 * a right-to-left name the value's sign would otherwise move behind its digits.
 */
function labelParts(text: string): string[] {
  return RTL_LETTER.test(text) ? text.split(/ {2,}/) : [text];
}

function positiveSize(value: number | undefined, name: string): void {
  if (value !== undefined && !(Number.isFinite(value) && value >= 0))
    throw new OverviewError(`${name} must be a non-negative number`);
}

/**
 * Base of the overview views: two canvas layers (data and hover/focus), sizing, theme, language, digits and
 * direction, pointer and keyboard navigation between items, a tooltip, a live region announcing the focused
 * item and a visually hidden table with the same data for screen readers. Subclasses lay out and paint.
 */
export abstract class CanvasView<T, E extends OverviewEvents<T> = OverviewEvents<T>> {
  protected readonly root: HTMLDivElement;
  protected readonly emitter = new EventEmitter<E>();
  protected options: OverviewViewOptions;
  protected theme: ChartTheme;
  protected targets: ViewTarget<T>[] = [];
  protected size = { width: 0, height: 0 };
  private readonly main: Canvas2DSurface;
  private readonly overlay: Canvas2DSurface;
  private readonly scheduler: FrameScheduler;
  private readonly live: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly tableHost: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;
  private readonly offs: Unsubscribe[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private layoutDirty = true;
  private tableDirty = true;
  private hovered = -1;
  private focused = -1;
  private pointer: { x: number; y: number } | null = null;
  /** Value under the pointer on the legend, or null. */
  private legendValue: number | null = null;
  /** Bar of the legend in CSS px (null without a legend). */
  private legendBar: LayoutRect | null = null;
  private translate: Translate = (key, values) => interpolate(overviewMessagesEn[key], values);
  private localizeDigits: ((text: string) => string) | null = null;
  private _destroyed = false;
  /** Set by `ready()` once the subclass has initialised its own fields. */
  private initialized = false;

  protected constructor(container: HTMLElement, options: OverviewViewOptions) {
    if (!container || typeof container.appendChild !== 'function')
      throw new OverviewError('a container element is required');
    positiveSize(options.width, 'width');
    positiveSize(options.height, 'height');
    this.options = options;
    this.theme = resolveTheme(options.theme ?? 'dark');
    const doc = container.ownerDocument;
    const root = doc.createElement('div');
    root.className = 'mc-overview';
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.style.cssText = 'position:relative;overflow:hidden;outline-offset:-2px;user-select:none';
    this.root = root;
    this.main = canvas2dBackend.createSurface(root, 'main');
    this.overlay = canvas2dBackend.createSurface(root, 'overlay');
    this.main.element.setAttribute('aria-hidden', 'true');
    this.overlay.element.setAttribute('aria-hidden', 'true');

    this.hint = doc.createElement('div');
    this.hint.style.cssText = VISUALLY_HIDDEN;
    this.hint.id = `mc-overview-${Math.random().toString(36).slice(2, 10)}`;
    root.setAttribute('aria-describedby', this.hint.id);
    this.live = doc.createElement('div');
    this.live.setAttribute('aria-live', 'polite');
    this.live.setAttribute('aria-atomic', 'true');
    this.live.style.cssText = VISUALLY_HIDDEN;
    this.tableHost = doc.createElement('div');
    this.tableHost.style.cssText = VISUALLY_HIDDEN;
    this.tooltipEl = doc.createElement('div');
    this.tooltipEl.setAttribute('role', 'presentation');
    this.tooltipEl.setAttribute('aria-hidden', 'true');
    this.tooltipEl.style.cssText =
      'position:absolute;display:none;pointer-events:none;z-index:2;padding:6px 8px;border-radius:4px;max-width:260px;line-height:1.35;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    root.append(this.hint, this.live, this.tableHost, this.tooltipEl);
    container.appendChild(root);

    this.scheduler = new FrameScheduler(() => this.renderFrame());
    this.applyLocale();
    this.applySize();
    this.bindInput();
  }

  // ───────────────────────────── public API ─────────────────────────────

  /** The view's root element (focusable, labelled). */
  element(): HTMLElement {
    return this.root;
  }

  get destroyed(): boolean {
    return this._destroyed;
  }

  on<K extends keyof E>(event: K, listener: (payload: E[K]) => void): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  /** Changes options (size, theme, language, colours…); unspecified options keep their values. */
  applyOptions(patch: Partial<OverviewViewOptions>): void {
    this.assertAlive();
    positiveSize(patch.width, 'width');
    positiveSize(patch.height, 'height');
    const i18nChanged = 'i18n' in patch && patch.i18n !== this.options.i18n;
    this.options = { ...this.options, ...patch };
    if (patch.theme !== undefined) this.theme = resolveTheme(patch.theme);
    const language = ['locale', 'direction', 'nativeDigits', 'messages'] as const;
    if (i18nChanged || language.some((key) => key in patch)) this.applyLocale();
    if ('width' in patch || 'height' in patch || 'autoSize' in patch) this.applySize();
    this.invalidate(true);
  }

  /** Sets a fixed size in CSS px (turns `autoSize` off). */
  resize(width: number, height: number): void {
    this.applyOptions({ width, height, autoSize: false });
  }

  /** Draws pending changes now (tests, screenshots). */
  render(): void {
    if (!this._destroyed) this.scheduler.flush();
  }

  /** The item under a point in CSS px relative to the view, or null. */
  itemAt(x: number, y: number): T | null {
    this.ensureLayout();
    const index = this.indexAt(x, y);
    return index >= 0 ? this.targets[index]!.item : null;
  }

  /** The keyboard-focused item, or null. */
  focusedItem(): T | null {
    return this.targets[this.focused]?.item ?? null;
  }

  /** Moves keyboard focus to the first item matching `predicate` (and focuses the view). */
  focusItem(predicate: (item: T) => boolean): boolean {
    this.ensureLayout();
    const index = this.targets.findIndex((t) => predicate(t.item));
    if (index < 0) return false;
    this.root.focus();
    this.setFocused(index);
    return true;
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.scheduler.destroy();
    this.resizeObserver?.disconnect();
    for (const off of this.offs.splice(0)) off();
    this.main.destroy();
    this.overlay.destroy();
    this.root.remove();
    this.emitter.clear();
  }

  // ───────────────────────────── for subclasses ─────────────────────────────

  /** Kind of view, used as `aria-roledescription` and default label. */
  protected abstract kind(): string;
  /** Lays out items for the current size; fills `this.targets` in reading order. */
  protected abstract layout(width: number, height: number): void;
  /** Paints the data layer (context scaled to CSS px). */
  protected abstract paint(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  /** Short spoken description of an item. */
  protected abstract describe(item: T): string;
  /** Tooltip lines of an item. */
  protected abstract tooltipLines(item: T): readonly string[];
  /** Data for the screen-reader table. */
  protected abstract table(): ViewTable;
  /** Summary added to the accessible name (e.g. "40 symbols"). */
  protected summary(): string {
    return '';
  }
  /** Enter, Space or click on an item. Default: emits `select`. */
  protected activate(item: T): void {
    this.emitter.emit('select', { item } as E['select']);
  }
  /** Escape; return true when handled (e.g. drilled back up). */
  protected escape(): boolean {
    return false;
  }
  /** Clicks outside items (e.g. a "back" header). Return true when handled. */
  protected clickAt(_x: number, _y: number): boolean {
    return false;
  }
  /** Rich hover card of an item; null shows `tooltipLines` instead. */
  protected card(_item: T): ViewCard | null {
    return null;
  }
  /** Colour legend of the view, or null for none. */
  protected legendSpec(): ViewLegend | null {
    return null;
  }
  /** Value of an item on the legend's scale: null for none, undefined for items that are not data (headers). */
  protected legendValueOf(_item: T): number | null | undefined {
    return undefined;
  }
  /** Extra highlight on the overlay for the hovered (or keyboard-focused) item, e.g. a row and a column. */
  protected paintHighlight(_ctx: CanvasRenderingContext2D, _item: T): void {}

  /** Whether a point in CSS px is on an item (default: inside its rectangle). */
  protected hits({ rect: r }: ViewTarget<T>, x: number, y: number): boolean {
    return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
  }

  /** Whether two items are the same one across data updates, so keyboard focus stays on it. */
  protected sameItem(a: T, b: T): boolean {
    return a === b;
  }
  /** Index of the item keyboard users start at. */
  protected firstFocus(): number {
    return 0;
  }
  /** Outline colour of the focused (dashed) or hovered item; null draws none. */
  protected outlineColor(_item: T, _focus: boolean): string | null {
    return this.theme.crosshairLabelText;
  }

  /** Colour of a tone in the current theme. */
  protected toneColor(tone: ViewTone): string {
    return tone === 'up'
      ? this.theme.upColor
      : tone === 'down'
        ? this.theme.downColor
        : neutralColor(this.theme);
  }

  /** Tone of a signed value (null and 0 are flat). */
  protected toneOf(value: number | null | undefined): ViewTone {
    return value === null || value === undefined || !Number.isFinite(value) || value === 0
      ? 'flat'
      : value > 0
        ? 'up'
        : 'down';
  }

  /** A legend tick: `−3%`, `0%`, `+1.5%` (true minus sign, at most one decimal, the view's digits). */
  protected tickText(value: number, suffix = ''): string {
    if (Math.abs(value) < 1e-9) return this.digits(`0${suffix}`);
    const abs = Math.abs(value);
    const text = Number.isInteger(abs) ? String(abs) : String(Math.round(abs * 10) / 10);
    return this.digits(`${value < 0 ? MINUS : '+'}${text}${suffix}`);
  }

  /** A share as a percentage with two decimals, in the view's digits. */
  protected sharePercent(share: number): string {
    return this.digits(`${(Math.max(0, share) * 100).toFixed(2)}%`);
  }

  /** Whether the user asked for reduced motion. */
  protected reducedMotion(): boolean {
    try {
      const view = this.root.ownerDocument.defaultView;
      return !!view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }

  /**
   * Called at the end of every subclass constructor: hooks such as `kind()` and `summary()` read subclass
   * fields, which do not exist yet while the base constructor runs.
   */
  protected ready(): void {
    this.initialized = true;
    this.syncAttributes();
    this.invalidate(true);
  }

  /** Marks the layout (and the table) as changed and schedules a frame. */
  protected invalidate(layout = false): void {
    if (this._destroyed) return;
    if (layout) {
      this.layoutDirty = true;
      this.tableDirty = true;
    }
    this.scheduler.invalidate(1);
  }

  protected assertAlive(): void {
    if (this._destroyed) throw new OverviewError('this view has been destroyed');
  }

  protected get direction(): 'ltr' | 'rtl' {
    return directionFor(this.options);
  }

  protected get rtl(): boolean {
    return this.direction === 'rtl';
  }

  protected get fontSize(): number {
    const size = this.options.fontSize;
    return size && size > 0 ? size : 12;
  }

  protected font(scale = 1, weight = ''): string {
    return fontString(
      Math.round(this.fontSize * scale * 10) / 10,
      this.options.fontFamily ?? DEFAULT_FONT,
      weight,
    );
  }

  protected t(key: OverviewMessageKey, values?: TranslationValues): string {
    return this.translate(key, values);
  }

  /** Joins non-empty parts with the language's list separator (`, `, Persian and Arabic `، `). */
  protected list(parts: readonly (string | null | undefined)[]): string {
    return parts.filter((p): p is string => !!p).join(this.t('overview.separator'));
  }

  /** Rewrites ASCII digits into the language's digits when asked to. */
  protected digits(text: string): string {
    return this.localizeDigits ? this.localizeDigits(text) : text;
  }

  /** `+1.25%` / `−0.40%` (true minus sign) in the view's digits. */
  protected percent(value: number | null | undefined, fraction = 2): string {
    return signedPercent(value, this.localizeDigits, fraction);
  }

  /** Plain number with a true minus sign, in the view's digits. */
  protected number(value: number | null | undefined, fraction = 2): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    const sign = value < 0 ? MINUS : '';
    return this.digits(`${sign}${Math.abs(value).toFixed(fraction)}`);
  }

  /**
   * Draws a label at `x` with the context's `textAlign` (`start` and `end` follow the view's direction). Text
   * without right-to-left letters is drawn left to right, so signs stay in front of digits; a right-to-left
   * name and the value after it (two spaces between them) are drawn apart, in reading order.
   */
  protected drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
    const parts = labelParts(text);
    if (parts.length === 1 && !this.rtl) {
      ctx.fillText(text, x, y);
      return;
    }
    const { textAlign, direction } = ctx;
    const rtl = this.rtl;
    const atRight = textAlign === 'right' || textAlign === (rtl ? 'start' : 'end');
    const directionOf = (part: string) => (RTL_LETTER.test(part) ? 'rtl' : 'ltr');
    if (parts.length === 1) {
      ctx.textAlign = textAlign === 'center' ? 'center' : atRight ? 'right' : 'left';
      ctx.direction = directionOf(text);
      ctx.fillText(text, x, y);
    } else {
      const gap = ctx.measureText('  ').width;
      const widths = parts.map((part) => ctx.measureText(part).width);
      const total = widths.reduce((sum, w) => sum + w, gap * (parts.length - 1));
      const left = textAlign === 'center' ? x - total / 2 : atRight ? x - total : x;
      ctx.textAlign = 'left';
      let offset = 0;
      parts.forEach((part, i) => {
        const width = widths[i]!;
        ctx.direction = directionOf(part);
        ctx.fillText(part, rtl ? left + total - offset - width : left + offset, y);
        offset += width + gap;
      });
    }
    ctx.textAlign = textAlign;
    ctx.direction = direction;
  }

  /** Width of a text in CSS px, for layouts. */
  protected textWidth(text: string, font: string): number {
    const ctx = this.main.context;
    const before = ctx.font;
    ctx.font = font;
    const { width } = ctx.measureText(text);
    ctx.font = before;
    return width;
  }

  /** Fits `text` into `maxWidth` with an ellipsis; empty when not even one character fits. */
  protected fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (maxWidth <= 0) return '';
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo)}…` : '';
  }

  // ───────────────────────────── internals ─────────────────────────────

  private applyLocale(): void {
    for (const off of this.offs.splice(0)) off();
    const i18n = this.options.i18n;
    this.translate = translatorFor(this.options);
    if (i18n) {
      this.offs.push(
        i18n.on('change', () => {
          this.updateDigits();
          this.syncAttributes();
          this.invalidate(true);
        }),
      );
    }
    this.updateDigits();
    this.syncAttributes();
  }

  private updateDigits(): void {
    this.localizeDigits = digitsFor(this.options);
  }

  private syncAttributes(): void {
    if (!this.initialized) return;
    const kind = this.kind();
    this.root.dir = this.direction;
    this.root.setAttribute('aria-roledescription', kind);
    const summary = this.summary();
    const label = this.options.ariaLabel ?? kind;
    this.root.setAttribute('aria-label', summary ? this.list([label, summary]) : label);
    this.hint.textContent = this.t('overview.keys');
    this.tooltipEl.dir = this.direction;
  }

  private applySize(): void {
    const { width, height } = this.options;
    const auto = this.options.autoSize ?? !(width !== undefined && height !== undefined);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (auto) {
      this.root.style.width = width !== undefined ? `${width}px` : '100%';
      this.root.style.height = height !== undefined ? `${height}px` : '100%';
      const measure = () => {
        const rect = this.root.getBoundingClientRect();
        this.setSize(width ?? rect.width, height ?? rect.height);
      };
      const RO = (this.root.ownerDocument.defaultView as (Window & typeof globalThis) | null)
        ?.ResizeObserver;
      if (RO) {
        this.resizeObserver = new RO(() => measure());
        this.resizeObserver.observe(this.root);
      }
      measure();
    } else {
      this.root.style.width = `${width ?? 0}px`;
      this.root.style.height = `${height ?? 0}px`;
      this.setSize(width ?? 0, height ?? 0);
    }
  }

  private setSize(width: number, height: number): void {
    const w = Math.max(0, Math.floor(width));
    const h = Math.max(0, Math.floor(height));
    if (w === this.size.width && h === this.size.height) return;
    this.size = { width: w, height: h };
    this.layoutDirty = true;
    this.invalidate();
  }

  private ensureLayout(): void {
    if (!this.layoutDirty || !this.initialized) return;
    this.layoutDirty = false;
    const previous = this.targets[this.focused]?.item;
    this.layout(this.size.width, this.plotHeight());
    // Keep focus on the same item across layouts when it still exists.
    this.focused =
      previous === undefined ? -1 : this.targets.findIndex((t) => this.sameItem(t.item, previous));
    this.hovered = this.pointer ? this.indexAt(this.pointer.x, this.pointer.y) : -1;
    this.syncAttributes();
  }

  private pixelRatio(): number {
    const ratio = this.root.ownerDocument.defaultView?.devicePixelRatio;
    return ratio && ratio > 0 ? ratio : 1;
  }

  private renderFrame(): void {
    if (this._destroyed || !this.initialized) return;
    this.ensureLayout();
    const { width, height } = this.size;
    const pr = this.pixelRatio();
    this.main.resize(width, height, pr);
    this.overlay.resize(width, height, pr);
    const ctx = this.main.context;
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (this.options.background !== false) {
      ctx.fillStyle = this.theme.background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.direction = this.direction;
    const plot = this.plotHeight();
    if (width > 0 && height > 0) {
      ctx.save();
      this.paint(ctx, width, plot);
      ctx.restore();
      this.paintLegend(ctx, width, height);
    }
    this.paintOverlay();
    if (this.tableDirty) {
      this.tableDirty = false;
      this.renderTable();
    }
  }

  /** The legend in use, or null (turned off, none for this view, or no room for it). */
  private activeLegend(): ViewLegend | null {
    if (!this.initialized || this.options.legend === false) return null;
    if (this.size.height < this.legendHeight() * 4 || this.size.width < 120) return null;
    const spec = this.legendSpec();
    return spec && spec.max > spec.min ? spec : null;
  }

  private legendHeight(): number {
    return Math.round(this.fontSize + 18);
  }

  /** Height left for the items above the legend. */
  private plotHeight(): number {
    return this.activeLegend() ? this.size.height - this.legendHeight() : this.size.height;
  }

  /** A gradient bar sampled from the scale (no canvas gradient: works with any scale), ticks under it. */
  private paintLegend(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const legend = this.activeLegend();
    this.legendBar = null;
    if (!legend) return;
    const top = height - this.legendHeight();
    const barWidth = Math.min(320, width - 32);
    const bar: LayoutRect = { x: (width - barWidth) / 2, y: top + 5, width: barWidth, height: 7 };
    this.legendBar = bar;
    const steps = 64;
    const span = legend.max - legend.min;
    for (let i = 0; i < steps; i++) {
      ctx.fillStyle = legend.scale(legend.min + ((i + 0.5) / steps) * span);
      const x0 = bar.x + (i / steps) * bar.width;
      ctx.fillRect(x0, bar.y, bar.width / steps + 0.5, bar.height);
    }
    ctx.fillStyle = this.theme.textColor;
    ctx.font = this.font(0.82);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.direction = 'ltr';
    for (const tick of legend.ticks) {
      const x = bar.x + ((tick - legend.min) / span) * bar.width;
      ctx.fillText(legend.format(tick), x, bar.y + bar.height + 3);
    }
    ctx.direction = this.direction;
  }

  /** Legend value at a point, or null when the point is not on the legend. */
  private legendValueAt(x: number, y: number): number | null {
    const legend = this.activeLegend();
    const bar = this.legendBar;
    if (!legend || !bar) return null;
    if (y < bar.y - 4 || y > this.size.height || x < bar.x - 4 || x > bar.x + bar.width + 4)
      return null;
    const t = Math.max(0, Math.min(1, (x - bar.x) / bar.width));
    return legend.min + t * (legend.max - legend.min);
  }

  private paintOverlay(): void {
    const ctx = this.overlay.context;
    const pr = this.pixelRatio();
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, this.size.width, this.size.height);
    const legend = this.activeLegend();
    if (legend && this.legendValue !== null && this.legendBar) {
      // Dim everything not near the hovered value; items without a value are dimmed too.
      const band = (legend.max - legend.min) / 12;
      ctx.fillStyle = withAlpha(this.theme.background, 0.72);
      for (const target of this.targets) {
        const value = this.legendValueOf(target.item);
        if (value === undefined) continue;
        if (value === null || Math.abs(value - this.legendValue) > band) {
          const r = target.rect;
          ctx.fillRect(r.x, r.y, r.width, r.height);
        }
      }
      const bar = this.legendBar;
      const x = bar.x + ((this.legendValue - legend.min) / (legend.max - legend.min)) * bar.width;
      ctx.fillStyle = this.theme.crosshairLabelText;
      ctx.beginPath();
      ctx.moveTo(x - 5, bar.y - 5);
      ctx.lineTo(x + 5, bar.y - 5);
      ctx.lineTo(x, bar.y + 1);
      ctx.closePath();
      ctx.fill();
    }
    const keyboard = this.focusVisible();
    const active = this.hovered >= 0 ? this.hovered : keyboard ? this.focused : -1;
    const activeTarget = this.targets[active];
    if (activeTarget) {
      ctx.save();
      this.paintHighlight(ctx, activeTarget.item);
      ctx.restore();
    }
    const outline = (index: number, width: number, dash: boolean) => {
      const target = this.targets[index];
      const color = target && this.outlineColor(target.item, dash);
      if (!target || !color) return;
      const { x, y, width: w, height: h } = target.rect;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dash) ctx.setLineDash([4, 2]);
      else {
        // A soft glow lifts the hovered item off the map.
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 10;
      }
      ctx.strokeRect(x + width / 2, y + width / 2, Math.max(0, w - width), Math.max(0, h - width));
      ctx.restore();
    };
    if (this.hovered >= 0) outline(this.hovered, 2, false);
    if (this.focused >= 0 && keyboard) outline(this.focused, 2, true);
    this.updateTooltip();
  }

  private renderTable(): void {
    const doc = this.root.ownerDocument;
    const data = this.table();
    const limit = Math.max(0, Math.floor(this.options.tableLimit ?? 500));
    const table = doc.createElement('table');
    const caption = doc.createElement('caption');
    caption.textContent = data.caption;
    table.appendChild(caption);
    const head = doc.createElement('thead');
    const headRow = doc.createElement('tr');
    for (const text of data.headers) {
      const th = doc.createElement('th');
      th.scope = 'col';
      th.textContent = text;
      headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);
    const body = doc.createElement('tbody');
    for (const row of data.rows.slice(0, limit)) {
      const tr = doc.createElement('tr');
      row.forEach((text, i) => {
        const cell = doc.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) (cell as HTMLTableCellElement).scope = 'row';
        cell.textContent = text;
        tr.appendChild(cell);
      });
      body.appendChild(tr);
    }
    table.appendChild(body);
    this.tableHost.replaceChildren(table);
  }

  /** Focused from the keyboard (`:focus-visible`; plain focus where the selector is unknown). */
  private focusVisible(): boolean {
    if (this.root.ownerDocument.activeElement !== this.root) return false;
    try {
      return this.root.matches(':focus-visible');
    } catch {
      return true;
    }
  }

  private indexAt(x: number, y: number): number {
    for (let i = this.targets.length - 1; i >= 0; i--)
      if (this.hits(this.targets[i]!, x, y)) return i;
    return -1;
  }

  private localPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.root.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private bindInput(): void {
    const el = this.overlay.element;
    const listen = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
    ) => {
      target.addEventListener(type, handler as EventListener);
    };
    const move = (event: MouseEvent) => {
      this.ensureLayout();
      this.pointer = this.localPoint(event);
      this.legendValue = this.legendValueAt(this.pointer.x, this.pointer.y);
      const index = this.legendValue === null ? this.indexAt(this.pointer.x, this.pointer.y) : -1;
      if (index !== this.hovered) {
        this.hovered = index;
        this.emitter.emit('hover', { item: this.targets[index]?.item ?? null } as E['hover']);
      }
      this.paintOverlay();
    };
    listen(el, 'pointermove', move);
    listen(el, 'mousemove', (event) => {
      // Environments without pointer events (older test DOMs) still get hover.
      if (!('PointerEvent' in (this.root.ownerDocument.defaultView ?? {}))) move(event);
    });
    listen(el, 'pointerleave', () => {
      this.endHover();
      this.paintOverlay();
    });
    listen(el, 'click', (event) => {
      this.ensureLayout();
      const { x, y } = this.localPoint(event);
      // A tap clicks without a pointermove first: bring the hover state up to this point.
      this.pointer = { x, y };
      this.legendValue = this.legendValueAt(x, y);
      if (this.legendValue !== null) {
        this.paintOverlay();
        return;
      }
      const index = this.indexAt(x, y);
      if (index >= 0) {
        const item = this.targets[index]!.item;
        this.setFocused(index);
        this.activate(item);
      } else this.clickAt(x, y);
    });
    listen(this.root, 'keydown', (event) => this.onKey(event));
    listen(this.root, 'focus', () => {
      this.ensureLayout();
      // Keyboard users land on the first item; a mouse click focuses the clicked one instead.
      if (this.focused < 0 && this.targets.length && this.focusVisible())
        this.setFocused(this.firstFocus());
      else this.paintOverlay();
    });
    listen(this.root, 'blur', () => {
      this.paintOverlay();
    });
  }

  private endHover(): void {
    this.pointer = null;
    this.legendValue = null;
    if (this.hovered < 0) return;
    this.hovered = -1;
    this.emitter.emit('hover', { item: null } as E['hover']);
  }

  private onKey(event: KeyboardEvent): void {
    // Keys pressed on a control inside the view (a button) belong to that control.
    if (event.target !== this.root) return;
    this.ensureLayout();
    const count = this.targets.length;
    // The card follows the keys, also while the mouse rests on the view.
    if (count && /^(Arrow|Home$|End$)/.test(event.key)) this.endHover();
    let handled = true;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        if (!count) break;
        this.setFocused(
          this.focused < 0 ? this.firstFocus() : this.neighbour(this.focused, event.key),
        );
        break;
      case 'Home':
        if (count) this.setFocused(0);
        break;
      case 'End':
        if (count) this.setFocused(count - 1);
        break;
      case 'Enter':
      case ' ': {
        const target = this.targets[this.focused];
        if (target) this.activate(target.item);
        else handled = false;
        break;
      }
      case 'Escape':
        handled = this.escape();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  }

  /** Nearest item in the pressed arrow's direction (on screen, so it is right in RTL layouts too). */
  protected neighbour(from: number, key: string): number {
    const r = this.targets[from]!.rect;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    let best = from;
    let bestScore = Infinity;
    this.targets.forEach((target, i) => {
      if (i === from) return;
      const t = target.rect;
      const dx = t.x + t.width / 2 - cx;
      const dy = t.y + t.height / 2 - cy;
      const along =
        key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? dy : -dy;
      const across = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
      if (along <= 0.5) return;
      const score = along + across * 2;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best;
  }

  private setFocused(index: number): void {
    if (index === this.focused) {
      this.paintOverlay();
      return;
    }
    this.focused = index;
    const item = this.targets[index]?.item ?? null;
    this.live.textContent = item === null ? '' : this.describe(item);
    this.emitter.emit('focus', { item } as E['focus']);
    this.paintOverlay();
  }

  private updateTooltip(): void {
    const tip = this.tooltipEl;
    const keyboard = this.focusVisible() && this.hovered < 0;
    const index = this.hovered >= 0 ? this.hovered : keyboard ? this.focused : -1;
    const target = this.targets[index];
    if (this.options.tooltip === false || !target) {
      tip.style.display = 'none';
      return;
    }
    const card = this.card(target.item);
    let count: number;
    if (card) {
      tip.replaceChildren(this.renderCard(card));
      count = 6 + (card.rows?.length ?? 0) + (card.spark ? 3 : 0);
      tip.style.display = 'block';
      tip.style.background = this.theme.background;
      tip.style.color = this.theme.textColor;
      tip.style.border = `1px solid ${withAlpha(this.theme.textColor, 0.22)}`;
      tip.style.padding = '10px 12px';
      tip.style.borderRadius = '8px';
      tip.style.minWidth = '190px';
      tip.style.maxWidth = '280px';
      tip.style.boxShadow = '0 10px 28px rgba(0, 0, 0, 0.38)';
    } else {
      const lines = this.tooltipLines(target.item);
      count = lines.length;
      tip.replaceChildren(
        ...lines.map((text, i) => {
          const line = this.root.ownerDocument.createElement('div');
          line.textContent = text;
          if (i === 0) line.style.fontWeight = '600';
          return line;
        }),
      );
      tip.style.display = lines.length ? 'block' : 'none';
      tip.style.background = this.theme.crosshairLabelBackground;
      tip.style.color = this.theme.crosshairLabelText;
      tip.style.border = '';
      tip.style.padding = '6px 8px';
      tip.style.borderRadius = '4px';
      tip.style.minWidth = '';
      tip.style.maxWidth = '260px';
      tip.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.3)';
    }
    tip.style.font = this.font();
    const lines = { length: count };
    // Near the pointer, or below the focused item; kept inside the view.
    const anchor =
      this.hovered >= 0 && this.pointer
        ? { x: this.pointer.x + 14, y: this.pointer.y + 14 }
        : { x: target.rect.x + 4, y: target.rect.y + target.rect.height + 4 };
    const w = tip.offsetWidth || 160;
    const h = tip.offsetHeight || lines.length * 18 + 12;
    const x = Math.max(0, Math.min(anchor.x, this.size.width - w));
    const y = anchor.y + h > this.size.height ? Math.max(0, anchor.y - h - 20) : anchor.y;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  /** Builds a card's elements. All text goes in with `textContent`; colours come from the theme. */
  private renderCard(card: ViewCard): HTMLElement {
    const doc = this.root.ownerDocument;
    const el = (css: string, text?: string, part?: string): HTMLDivElement => {
      const div = doc.createElement('div');
      div.style.cssText = css;
      if (text !== undefined) div.textContent = text;
      if (part) div.dataset['part'] = part;
      return div;
    };
    // Next to right-to-left text a number would show its sign behind its digits: isolate each part.
    const number = (css: string, text: string, part?: string): HTMLDivElement => {
      const parts = labelParts(text);
      if (parts.length === 1 && !this.rtl) return el(css, text, part);
      const div = el(css, undefined, part);
      parts.forEach((value, i) => {
        const bdi = doc.createElement('bdi');
        bdi.dir = RTL_LETTER.test(value) ? 'rtl' : 'ltr';
        bdi.textContent = value;
        div.append(...(i ? ['  ', bdi] : [bdi]));
      });
      return div;
    };
    const root = el('display:flex;flex-direction:column;gap:6px');
    root.className = 'mc-overview-card';

    const head = el('display:flex;align-items:flex-start;justify-content:space-between;gap:12px');
    const names = el('min-width:0');
    names.append(el('font-weight:700;font-size:1.12em;line-height:1.2', card.title));
    if (card.subtitle) names.append(el('opacity:.7;font-size:.9em', card.subtitle, 'subtitle'));
    head.append(names);
    if (card.headline || card.badge) {
      const side = el('display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex:none');
      if (card.headline)
        side.append(
          number(
            'font-weight:700;font-size:1.12em;font-variant-numeric:tabular-nums',
            card.headline,
          ),
        );
      if (card.badge) {
        const color = card.badge.color ?? this.toneColor(card.badge.tone);
        const badge = number(
          'padding:1px 7px;border-radius:999px;font-weight:600;font-size:.88em;font-variant-numeric:tabular-nums;white-space:nowrap',
          card.badge.text,
          'change',
        );
        badge.dataset['tone'] = card.badge.tone;
        badge.style.background = color;
        badge.style.color = contrastText(color);
        side.append(badge);
      }
      head.append(side);
    }
    root.append(head);

    if (card.spark && card.spark.length > 1) {
      const width = 200;
      const height = 44;
      const canvas = doc.createElement('canvas');
      const pr = this.pixelRatio();
      canvas.width = Math.round(width * pr);
      canvas.height = Math.round(height * pr);
      canvas.style.cssText = `display:block;width:${width}px;height:${height}px;max-width:100%`;
      canvas.setAttribute('aria-hidden', 'true');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(pr, 0, 0, pr, 0, 0);
        drawSparkline(
          ctx,
          card.spark,
          { x: 0, y: 0, width, height },
          {
            theme: this.theme,
            curve: 'smooth',
            colorMode: 'baseline',
            markers: ['high', 'low', 'last'],
            padding: 4,
          },
        );
      }
      root.append(canvas);
    }

    if (card.rows?.length) {
      const grid = el(
        'display:grid;grid-template-columns:auto 1fr;column-gap:14px;row-gap:2px;font-size:.92em',
        undefined,
        'rows',
      );
      for (const row of card.rows) {
        if (row.color) {
          const label = el('display:flex;align-items:center;gap:6px;white-space:nowrap');
          const swatch = el(
            'width:9px;height:9px;border-radius:2px;flex:none',
            undefined,
            'swatch',
          );
          swatch.style.background = row.color;
          label.append(swatch, el('opacity:.7', row.label));
          grid.append(label);
        } else grid.append(el('opacity:.7;white-space:nowrap', row.label));
        const value = number(
          'text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap',
          row.value,
        );
        if (row.tone && row.tone !== 'flat') value.style.color = this.toneColor(row.tone);
        grid.append(value);
      }
      root.append(grid);
    }

    const track = withAlpha(this.theme.textColor, 0.18);
    if (card.share) {
      const share = Math.max(0, Math.min(1, card.share.value));
      const block = el('display:flex;flex-direction:column;gap:3px;font-size:.92em');
      const line = el('display:flex;justify-content:space-between;gap:12px');
      line.append(
        el('opacity:.7', card.share.label),
        el('font-variant-numeric:tabular-nums', this.sharePercent(share)),
      );
      const bar = el('height:4px;border-radius:2px;overflow:hidden', undefined, 'share');
      bar.style.background = track;
      const fill = el('height:100%');
      fill.style.width = `${Math.round(share * 1000) / 10}%`;
      fill.style.background = this.theme.lineColor;
      bar.append(fill);
      block.append(line, bar);
      root.append(block);
    }

    if (card.breadth) {
      const { up, down, flat, label } = card.breadth;
      const block = el('display:flex;flex-direction:column;gap:3px;font-size:.92em');
      block.append(el('opacity:.7', label));
      const bar = el(
        'display:flex;height:6px;border-radius:3px;overflow:hidden',
        undefined,
        'breadth',
      );
      bar.style.background = track;
      for (const [count, tone] of [
        [up, 'up'],
        [flat, 'flat'],
        [down, 'down'],
      ] as const) {
        const part = el('height:100%');
        part.style.flexGrow = String(count);
        part.style.flexBasis = '0';
        part.style.background = this.toneColor(tone);
        bar.append(part);
      }
      block.append(bar);
      root.append(block);
    }

    if (card.hint) root.append(el('opacity:.6;font-size:.85em;margin-top:2px', card.hint));
    return root;
  }
}
