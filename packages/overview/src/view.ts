import {
  EventEmitter,
  FrameScheduler,
  canvas2dBackend,
  fontString,
  resolveTheme,
} from '@market-chart/core';
import type { Canvas2DSurface, ChartTheme, ThemeInput, Unsubscribe } from '@market-chart/core';
import type { I18n } from '@market-chart/i18n';
import { OverviewError } from './errors.js';
import type { LayoutRect } from './layout.js';
import {
  MINUS,
  digitsFor,
  directionFor,
  interpolate,
  signedPercent,
  translatorFor,
} from './locale.js';
import type { Translate, TranslationValues } from './locale.js';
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
  readonly fontFamily?: string;
  /** Base font size in CSS px (default 12). */
  readonly fontSize?: number;
  /** Accessible name (default: the view's kind, e.g. "Market map"). */
  readonly ariaLabel?: string;
  /** Show a tooltip for the hovered or focused item (default true). */
  readonly tooltip?: boolean;
  /** Most rows of the table offered to screen readers (default 500). */
  readonly tableLimit?: number;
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
const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0';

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
    if (i18nChanged || 'locale' in patch || 'direction' in patch || 'nativeDigits' in patch)
      this.applyLocale();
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
    this.layout(this.size.width, this.size.height);
    // Keep focus on the same item across layouts when it still exists.
    this.focused = previous === undefined ? -1 : this.targets.findIndex((t) => t.item === previous);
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
    if (width > 0 && height > 0) this.paint(ctx, width, height);
    this.paintOverlay();
    if (this.tableDirty) {
      this.tableDirty = false;
      this.renderTable();
    }
  }

  private paintOverlay(): void {
    const ctx = this.overlay.context;
    const pr = this.pixelRatio();
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    ctx.clearRect(0, 0, this.size.width, this.size.height);
    const outline = (index: number, width: number, dash: boolean) => {
      const target = this.targets[index];
      if (!target) return;
      const { x, y, width: w, height: h } = target.rect;
      ctx.save();
      ctx.strokeStyle = this.theme.crosshairLabelText;
      ctx.lineWidth = width;
      if (dash) ctx.setLineDash([4, 2]);
      ctx.strokeRect(x + width / 2, y + width / 2, Math.max(0, w - width), Math.max(0, h - width));
      ctx.restore();
    };
    if (this.hovered >= 0) outline(this.hovered, 1.5, false);
    if (this.focused >= 0 && this.focusVisible()) outline(this.focused, 2, true);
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
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const r = this.targets[i]!.rect;
      if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) return i;
    }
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
      const index = this.indexAt(this.pointer.x, this.pointer.y);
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
      this.pointer = null;
      if (this.hovered >= 0) {
        this.hovered = -1;
        this.emitter.emit('hover', { item: null } as E['hover']);
      }
      this.paintOverlay();
    });
    listen(el, 'click', (event) => {
      this.ensureLayout();
      const { x, y } = this.localPoint(event);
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
      if (this.focused < 0 && this.targets.length && this.focusVisible()) this.setFocused(0);
      else this.paintOverlay();
    });
    listen(this.root, 'blur', () => {
      this.paintOverlay();
    });
  }

  private onKey(event: KeyboardEvent): void {
    this.ensureLayout();
    const count = this.targets.length;
    let handled = true;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        if (!count) break;
        this.setFocused(this.focused < 0 ? 0 : this.neighbour(this.focused, event.key));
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
  private neighbour(from: number, key: string): number {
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
    const lines = this.tooltipLines(target.item);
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
    tip.style.font = this.font();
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
}
