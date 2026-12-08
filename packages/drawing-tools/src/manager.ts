import {
  EventEmitter,
  createDigitLocalizer,
  createPriceFormatter,
  safeText,
} from '@market-chart/core';
import type {
  ChartApi,
  ChartInputHandler,
  ChartKeyEvent,
  ChartPluginContext,
  ChartPointerEvent,
  PaneLayerDrawContext,
  PriceFormatterFn,
  SeriesApi,
  TimeScaleApi,
  Unsubscribe,
} from '@market-chart/core';
import type { DrawingChange } from './history.js';
import { DrawingHistory } from './history.js';
import type { DrawingToolRegistry } from './registry.js';
import { createDefaultToolRegistry } from './registry.js';
import type { DrawingsSnapshot } from './serialization.js';
import { DRAWINGS_SCHEMA_VERSION, migrateSnapshot, validateDrawing } from './serialization.js';
import { baseStyle, resolveStyle, sanitizeStyle } from './style.js';
import type { Box } from './geometry.js';
import { simplifyPath } from './geometry.js';
import { project } from './tools/common.js';
import { datePriceRange, measureStats } from './tools/measure.js';
import { defaultDrawingTexts, resolveDrawingTexts } from './texts.js';
import type { DrawingTexts } from './texts.js';
import type {
  Anchor,
  Drawing,
  DrawingBar,
  DrawingDataAccess,
  DrawingStyle,
  DrawingToolDefinition,
  DrawingView,
  Point,
} from './types.js';
import {
  DrawingError,
  assertAnchorsInSpace,
  clampFraction,
  pointCountError,
  pointRange,
} from './types.js';

export type MagnetMode = 'off' | 'weak' | 'strong';

export interface DrawingManagerOptions {
  registry?: DrawingToolRegistry;
  magnet?: MagnetMode;
  /** Keep the tool active after a drawing is finished (default: return to the cursor). */
  keepToolActive?: boolean;
  /** Words drawn by built-in tools (for example translations); see `setTexts`. */
  texts?: Partial<DrawingTexts>;
}

/** Input for `add()`. `seriesId` defaults to the first series of pane 0. */
export interface DrawingInput {
  readonly type: string;
  readonly points: readonly Anchor[];
  readonly seriesId?: string;
  readonly style?: Partial<DrawingStyle>;
  readonly text?: string;
  readonly locked?: boolean;
  readonly visible?: boolean;
  readonly zIndex?: number;
  readonly groupId?: string | null;
  readonly id?: string;
}

export type DrawingPatch = Partial<
  Pick<Drawing, 'points' | 'text' | 'locked' | 'visible' | 'zIndex' | 'groupId' | 'seriesId'>
> & {
  readonly style?: Partial<DrawingStyle>;
};

export interface DrawingManagerEvents {
  change: { readonly drawings: readonly Drawing[] };
  selectionChange: { readonly ids: readonly string[] };
  toolChange: { readonly tool: string | null };
  historyChange: { readonly canUndo: boolean; readonly canRedo: boolean };
  /** A text tool was created or double-clicked: show an editor and call `setText`. */
  textEdit: { readonly id: string };
  magnetChange: { readonly mode: MagnetMode };
  /** The measure ruler started, moved or ended (`null` when it was cleared). */
  measure: { readonly measurement: Measurement | null };
  /** Lock all or hide all was switched (`setDrawingsLocked`, `setDrawingsHidden`). */
  modeChange: { readonly locked: boolean; readonly hidden: boolean };
  /** Favourite tools, tool default styles or style templates changed (see `toolPreferences`). */
  preferencesChange: { readonly preferences: DrawingToolPreferences };
  error: { readonly error: unknown };
}

/** Edge or centre that `align` lines drawings up on. */
export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export const ALIGN_EDGES: readonly AlignEdge[] = [
  'left',
  'center',
  'right',
  'top',
  'middle',
  'bottom',
];

/** A named style saved for a tool (`saveStyleTemplate`). */
export interface StyleTemplate {
  readonly name: string;
  readonly style: Partial<DrawingStyle>;
}

/**
 * The user's tool settings, plain JSON for storage: favourite tools, each tool's default style for new
 * drawings, and named style templates per tool. `loadToolPreferences` validates stored copies.
 */
export interface DrawingToolPreferences {
  readonly version: number;
  readonly favorites: readonly string[];
  readonly styles: Readonly<Record<string, Partial<DrawingStyle>>>;
  readonly templates: Readonly<Record<string, readonly StyleTemplate[]>>;
}

export const DRAWING_TOOL_PREFERENCES_VERSION = 1;
/** Most favourite tools kept. */
export const MAX_FAVORITE_TOOLS = 100;
/** Most style templates per tool (saving one more drops the oldest) and in all. */
export const MAX_TEMPLATES_PER_TOOL = 20;
export const MAX_STYLE_TEMPLATES = 200;
/** Longest template name (characters). */
export const MAX_TEMPLATE_NAME = 40;

interface Draft {
  readonly tool: DrawingToolDefinition;
  readonly series: SeriesApi;
  readonly pane: number;
  points: Anchor[];
  placing: number;
  pressX: number;
  pressY: number;
  initialPress: boolean;
  /** Chart coordinates of the clicks that placed anchors (to finish on the last or close on the first). */
  readonly clicks: { x: number; y: number }[];
  /** Freehand tools: pane pixels of every recorded anchor, for simplification on release. */
  readonly trail: Point[] | null;
}

interface Erasing {
  readonly pane: number;
  readonly changes: DrawingChange[];
  x: number;
  y: number;
}

interface Gesture {
  readonly kind: 'move' | 'handle';
  readonly ids: readonly string[];
  readonly handle: number;
  readonly series: SeriesApi;
  readonly pane: number;
  readonly startLogical: number;
  readonly startPrice: number;
  /** Pointer position at the press, in pane px (moves pane-space drawings). */
  readonly startX: number;
  readonly startY: number;
  readonly before: ReadonlyMap<string, Drawing>;
  moved: boolean;
  /** Alt+drag: `ids` are copies made at the press (removed again when the pointer does not move). */
  readonly cloneOf: readonly string[] | null;
}

const HANDLE_RADIUS = 5;
/** Handles are larger after a touch, so a fingertip can grab them. */
const TOUCH_HANDLE_RADIUS = 9;
const PASTE_OFFSET_BARS = 5;
/** Measure ruler colours for a rising and a falling price. */
const RULER_UP = '#089981';
const RULER_UP_FILL = 'rgba(8, 153, 129, 0.15)';
const RULER_DOWN = '#f23645';
const RULER_DOWN_FILL = 'rgba(242, 54, 69, 0.15)';
/** Paste offset of pane-space drawings, as a fraction of the pane width. */
const PASTE_OFFSET_PANE = 0.03;
/** Freehand: pointer samples closer than this (px) to the previous one are skipped. */
const STROKE_MIN_STEP = 2;
/** Freehand: samples recorded per stroke before simplification. */
const STROKE_MAX_SAMPLES = 5000;
/** Freehand: largest distance (px) of a dropped sample from the simplified stroke. */
const STROKE_TOLERANCE = 0.75;
/** Eraser: a drag is tested every few px, so fast moves do not skip thin lines. */
const ERASER_STEP = 4;
/** Arrow keys: bars (horizontally) or px (vertically) per press, and with Shift. */
const NUDGE_STEP = 1;
const NUDGE_STEP_LARGE = 10;
/** Arrow-key presses this close together (ms) are one undo step. */
const NUDGE_MERGE_MS = 1000;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};

/** `setActiveTool(ERASER_TOOL)`: presses and drags remove the unlocked drawings they touch. */
export const ERASER_TOOL = 'eraser';

/**
 * `setActiveTool(RULER_TOOL)`: a press-drag measures from the press to the pointer (the touch and pen way to
 * the measure ruler; with a mouse, Shift+drag on empty chart space does the same with any tool off).
 */
export const RULER_TOOL = 'ruler';

/** What the measure ruler shows: from where it was pressed to where it is (or was released). */
export interface Measurement {
  /** Series whose price scale the prices are on. */
  readonly seriesId: string;
  readonly from: Anchor;
  readonly to: Anchor;
  /** Price change (to − from). */
  readonly change: number;
  /** Change in percent of the first price (NaN when it is 0). */
  readonly percent: number;
  /** Bars between the points. */
  readonly bars: number;
  /** Time between the points in ms. */
  readonly duration: number;
}

interface Ruler {
  readonly series: SeriesApi;
  readonly pane: number;
  readonly from: Anchor;
  to: Anchor;
  /** True while the pointer is down; after release the measurement stays until the next press or Escape. */
  dragging: boolean;
}

let managerCounter = 0;

/** Default cap on drawings accepted by one `load()` (untrusted snapshots). */
export const MAX_LOADED_DRAWINGS = 5000;

/**
 * Interactive drawings on a chart: creation by click-click or drag, selection, moving, handle editing,
 * magnet snapping, copy/paste, z-order, locking, grouping, undo/redo and validated persistence.
 *
 * Built on the public chart API: input arrives through a plugin input handler, rendering through pane
 * layers (`above` for resting drawings, `top` for the one being drawn or dragged, so dragging only
 * repaints the overlay surface).
 */
export class DrawingManager {
  readonly chart: ChartApi;
  readonly registry: DrawingToolRegistry;
  private readonly drawings = new Map<string, Drawing>();
  private _selection: string[] = [];
  private _tool: string | null = null;
  private _magnet: MagnetMode;
  private readonly keepToolActive: boolean;
  private draft: Draft | null = null;
  private gesture: Gesture | null = null;
  private erasing: Erasing | null = null;
  private ruler: Ruler | null = null;
  /** Last press was a touch: handles are drawn and hit-tested at touch size. */
  private touchHandles = false;
  private hovered: string | null = null;
  private readonly history = new DrawingHistory();
  private clipboard: Drawing[] = [];
  private ctx: ChartPluginContext | null = null;
  private readonly layerPanes = new Set<number>();
  private readonly emitter = new EventEmitter<DrawingManagerEvents>();
  private readonly dataVersions = new Map<string, number>();
  /**
   * Data-derived values per drawing. `probes` are (time, logical index) pairs of the first and last data
   * points the computation read: derived values are in logical coordinates, which shift when any series
   * inserts or removes timestamps before or inside the range, so a cached value is only reused while
   * those points are still at the same logical positions.
   */
  private readonly derivedCache = new Map<
    string,
    { drawing: Drawing; version: number; value: unknown; probes: readonly number[] }
  >();
  private readonly formatters = new WeakMap<object, PriceFormatterFn>();
  private _texts: DrawingTexts = defaultDrawingTexts;
  /** Lock all / hide all (view state: not stored with the drawings, not in the history). */
  private _locked = false;
  private _hidden = false;
  private favorites: readonly string[] = [];
  private readonly toolStyles = new Map<string, Partial<DrawingStyle>>();
  private readonly templates = new Map<string, readonly StyleTemplate[]>();
  private idCounter = 0;
  private readonly pluginId: string;
  private destroyed = false;

  constructor(chart: ChartApi, options: DrawingManagerOptions = {}) {
    this.chart = chart;
    this.registry = options.registry ?? createDefaultToolRegistry();
    this._magnet = options.magnet ?? 'off';
    this.keepToolActive = options.keepToolActive ?? false;
    this._texts = resolveDrawingTexts(options.texts);
    this.pluginId = `market-chart/drawings/${++managerCounter}`;
    chart.use({
      id: this.pluginId,
      version: '1.0.0',
      // An arrow function keeps `this` bound to the manager.
      install: (ctx) => {
        this.ctx = ctx;
        ctx.addInputHandler(this.inputHandler);
        this.ensureLayers();
        ctx.on('seriesAdded', () => this.ensureLayers());
        ctx.on('seriesRemoved', ({ seriesId }) => this.onSeriesRemoved(seriesId));
        ctx.on('dataChanged', ({ series }) => {
          this.dataVersions.set(series.id, (this.dataVersions.get(series.id) ?? 0) + 1);
        });
        ctx.on('destroy', () => this.destroy());
      },
    });
  }

  // ───────────────────────────── public API ─────────────────────────────

  on<K extends keyof DrawingManagerEvents>(
    event: K,
    listener: (payload: DrawingManagerEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  tools(): DrawingToolDefinition[] {
    return this.registry.list();
  }

  activeTool(): string | null {
    return this._tool;
  }

  /** The measure ruler's current measurement, or `null` when none is shown. */
  measurement(): Measurement | null {
    const r = this.ruler;
    const size = r ? this.paneSize(r.pane) : null;
    if (!r || !size) return null;
    const stats = measureStats(r.from, r.to, this.view(r.series, size.width, size.height));
    return { seriesId: r.series.id, from: r.from, to: r.to, ...stats };
  }

  /** Hides the measure ruler. */
  clearMeasurement(): void {
    this.clearRuler();
  }

  /**
   * Selects a tool for the next drawing, `ERASER_TOOL` for the eraser, or `null` for the cursor (select /
   * move).
   */
  setActiveTool(type: string | null): void {
    this.assertAlive();
    if (type !== null && type !== ERASER_TOOL && type !== RULER_TOOL) this.registry.get(type);
    this.draft = null;
    this.commitErasing();
    if (type !== null) this.clearRuler();
    if (this._tool === type) return;
    this._tool = type;
    this.emitter.emit('toolChange', { tool: type });
    this.redraw('overlay');
  }

  /** Words drawn by built-in tools (bars, angle, length, duration units). */
  texts(): DrawingTexts {
    return this._texts;
  }

  /**
   * Replaces the words drawn by built-in tools; keys left out return to English. Values are cleaned
   * (control and bidi-control characters, at most 40 characters); non-string values are ignored.
   */
  setTexts(texts: Partial<DrawingTexts>): void {
    this.assertAlive();
    this._texts = resolveDrawingTexts(texts);
    this.redraw();
  }

  magnet(): MagnetMode {
    return this._magnet;
  }

  setMagnet(mode: MagnetMode): void {
    if (!['off', 'weak', 'strong'].includes(mode))
      throw new DrawingError('magnet must be off, weak or strong');
    this._magnet = mode;
    this.emitter.emit('magnetChange', { mode });
  }

  list(): Drawing[] {
    return this.sorted();
  }

  get(id: string): Drawing | undefined {
    return this.drawings.get(id);
  }

  /**
   * Top-most visible drawing at a pane point (and the handle index when the point is on a handle of a selected
   * drawing). Accepts any pointer-like event, e.g. the core `contextMenu` event.
   */
  drawingAt(point: {
    readonly pane: number | null;
    readonly paneX: number;
    readonly paneY: number;
    readonly pointerType?: string;
  }): { readonly drawing: Drawing; readonly handle: number | null } | null {
    return this.hitTest({
      x: point.paneX,
      y: point.paneY,
      region: 'pane',
      pane: point.pane,
      paneX: point.paneX,
      paneY: point.paneY,
      pointerType: point.pointerType ?? 'mouse',
      button: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    });
  }

  add(input: DrawingInput): Drawing {
    this.assertAlive();
    const drawing = this.build(input);
    this.apply([{ id: drawing.id, before: null, after: drawing }], true);
    return drawing;
  }

  update(id: string, patch: DrawingPatch): Drawing {
    this.assertAlive();
    const current = this.drawings.get(id);
    if (!current) throw new DrawingError(`drawing "${id}" not found`);
    const next = this.patched(current, patch);
    this.apply([{ id, before: current, after: next }], true);
    return next;
  }

  setText(id: string, text: string): void {
    this.update(id, { text });
  }

  remove(ids: string | readonly string[]): void {
    const list = typeof ids === 'string' ? [ids] : ids;
    const changes = list.flatMap((id) => {
      const d = this.drawings.get(id);
      return d ? [{ id, before: d, after: null }] : [];
    });
    this.apply(changes, true);
  }

  clear(): void {
    this.remove([...this.drawings.keys()]);
  }

  selection(): readonly string[] {
    return this._selection;
  }

  select(ids: readonly string[]): void {
    const next = [...new Set(ids.filter((id) => this.drawings.has(id)))];
    if (next.length === this._selection.length && next.every((id, i) => id === this._selection[i]))
      return;
    this._selection = next;
    this.emitter.emit('selectionChange', { ids: next });
    this.redraw();
  }

  /** Selects every visible drawing (none while all drawings are hidden). */
  selectAll(): void {
    this.select(
      this._hidden
        ? []
        : this.sorted()
            .filter((d) => d.visible)
            .map((d) => d.id),
    );
  }

  /** Removes the selected drawings that may be edited (not locked, and lock all is off). */
  deleteSelected(): void {
    const ids = this._selection.filter((id) => this.editable(this.drawings.get(id)));
    this.remove(ids);
  }

  copy(ids: readonly string[] = this._selection): void {
    this.clipboard = ids.flatMap((id) => {
      const d = this.drawings.get(id);
      return d ? [d] : [];
    });
  }

  /** True when `copy()` has put something on the drawing clipboard. */
  canPaste(): boolean {
    return this.clipboard.length > 0;
  }

  /** Pastes copied drawings a few bars to the right and selects them. Returns the new drawings. */
  paste(): Drawing[] {
    this.assertAlive();
    if (!this.clipboard.length) return [];
    const created = this.addCopies(this.clipboard);
    this.clipboard = created;
    return created;
  }

  /**
   * Copies drawings a few bars to the right and selects the copies, as one undo step, without touching the
   * clipboard. Returns the copies. (Alt+drag on a drawing makes a copy in place and drags it.)
   */
  duplicate(ids: readonly string[] = this._selection): Drawing[] {
    this.assertAlive();
    return this.addCopies(
      ids.flatMap((id) => {
        const d = this.drawings.get(id);
        return d ? [d] : [];
      }),
    );
  }

  /**
   * Moves drawings by `bars` bars (negative: left) and `pixels` px (negative: up), skipping locked ones.
   * Repeated nudges of the same drawings less than a second apart are one undo step; the arrow keys nudge the
   * selection by one bar or pixel (ten with Shift).
   */
  nudge(bars: number, pixels: number, ids: readonly string[] = this._selection): void {
    this.assertAlive();
    if (!Number.isFinite(bars) || !Number.isFinite(pixels))
      throw new DrawingError('nudge needs finite bars and pixels');
    const changes = ids.flatMap((id) => {
      const d = this.drawings.get(id);
      const after = d && this.editable(d) ? this.shifted(d, Math.round(bars), pixels) : null;
      return d && after ? [{ id, before: d, after }] : [];
    });
    this.apply(changes, true, `nudge:${[...ids].sort().join(',')}`);
  }

  /**
   * Lines drawings up on an edge or centre of the box around them all, as one undo step: `left`, `center`
   * and `right` move them by whole bars, `top`, `middle` and `bottom` by pixels on their price scales.
   * Locked drawings stay where they are and do not count; fewer than two drawings do nothing.
   */
  align(edge: AlignEdge, ids: readonly string[] = this._selection): void {
    this.assertAlive();
    if (!ALIGN_EDGES.includes(edge))
      throw new DrawingError(`edge must be one of ${ALIGN_EDGES.join(', ')}`);
    const boxes = ids.flatMap((id) => {
      const d = this.drawings.get(id);
      const box = d && this.editable(d) ? this.boxOf(d) : null;
      return d && box ? [{ d, box }] : [];
    });
    if (boxes.length < 2) return;
    const all: Box = {
      left: Math.min(...boxes.map((b) => b.box.left)),
      right: Math.max(...boxes.map((b) => b.box.right)),
      top: Math.min(...boxes.map((b) => b.box.top)),
      bottom: Math.max(...boxes.map((b) => b.box.bottom)),
    };
    const spacing = this.chart.timeScale().barSpacing() || 1;
    const changes = boxes.flatMap(({ d, box }) => {
      const dx =
        edge === 'left'
          ? all.left - box.left
          : edge === 'right'
            ? all.right - box.right
            : edge === 'center'
              ? (all.left + all.right - box.left - box.right) / 2
              : 0;
      const dy =
        edge === 'top'
          ? all.top - box.top
          : edge === 'bottom'
            ? all.bottom - box.bottom
            : edge === 'middle'
              ? (all.top + all.bottom - box.top - box.bottom) / 2
              : 0;
      const bars = Math.round(dx / spacing);
      if (bars === 0 && Math.abs(dy) < 1e-9) return [];
      const after = this.shifted(d, bars, dy);
      return after ? [{ id: d.id, before: d, after }] : [];
    });
    this.apply(changes, true);
  }

  /** Applies a (partial) style to drawings as one undo step, for example a style template's. */
  setStyle(style: Partial<DrawingStyle>, ids: readonly string[] = this._selection): void {
    this.assertAlive();
    this.apply(this.patchMany(ids, { style: sanitizeStyle(style) }), true);
  }

  /** True while lock all is on (see `setDrawingsLocked`). */
  drawingsLocked(): boolean {
    return this._locked;
  }

  /**
   * Lock all: no drawing can be moved, resized, deleted, nudged, aligned, erased or have its text edited by the
   * user, on top of each drawing's own `locked` flag. Drawings stay selectable and new ones can still be
   * drawn; programmatic changes (`update`, `remove`…) still work. View state: not saved with the drawings and
   * not in the undo history.
   */
  setDrawingsLocked(locked: boolean): void {
    this.assertAlive();
    if (this._locked === Boolean(locked)) return;
    this._locked = Boolean(locked);
    this.emitMode();
    this.redraw();
  }

  /** True while hide all is on (see `setDrawingsHidden`). */
  drawingsHidden(): boolean {
    return this._hidden;
  }

  /**
   * Hide all: no drawing is drawn, hit-tested or selectable, without changing each drawing's own `visible`
   * flag or the undo history. Finishing a new drawing, pasting or duplicating turns it off again. View state:
   * not saved with the drawings.
   */
  setDrawingsHidden(hidden: boolean): void {
    this.assertAlive();
    if (this._hidden === Boolean(hidden)) return;
    this._hidden = Boolean(hidden);
    if (this._hidden) {
      this.hovered = null;
      this.select([]);
    }
    this.emitMode();
    this.redraw();
  }

  /** Favourite tools, in the order they were added. */
  favoriteTools(): readonly string[] {
    return this.favorites;
  }

  /** Adds or removes a favourite tool (a registered type, `ERASER_TOOL` or `RULER_TOOL`). */
  setFavoriteTool(type: string, favorite: boolean): void {
    this.assertAlive();
    if (!this.isToolType(type)) throw new DrawingError(`unknown drawing tool "${String(type)}"`);
    if (this.favorites.includes(type) === Boolean(favorite)) return;
    if (favorite && this.favorites.length >= MAX_FAVORITE_TOOLS)
      throw new DrawingError(`at most ${MAX_FAVORITE_TOOLS} favourite tools`);
    this.favorites = favorite
      ? [...this.favorites, type]
      : this.favorites.filter((t) => t !== type);
    this.emitPreferences();
  }

  /** A tool's default style for new drawings (only what differs from the tool's own defaults). */
  toolStyle(type: string): Partial<DrawingStyle> {
    return this.toolStyles.get(type) ?? {};
  }

  /**
   * Sets the style new drawings of a tool start with (by the user or by `add()`; a style passed to `add()` still
   * wins). `null` returns to the tool's own defaults. Throws on an invalid style.
   */
  setToolStyle(type: string, style: Partial<DrawingStyle> | null): void {
    this.assertAlive();
    this.registry.get(type);
    const clean = style === null ? {} : sanitizeStyle(style);
    if (Object.keys(clean).length) this.toolStyles.set(type, clean);
    else if (!this.toolStyles.delete(type)) return;
    this.emitPreferences();
  }

  /** A tool's style templates, oldest first. */
  styleTemplates(type: string): readonly StyleTemplate[] {
    return this.templates.get(type) ?? [];
  }

  /**
   * Saves a named style for a tool; a template of the same name is replaced in place. Names are cleaned
   * (`safeText`, at most 40 characters) and must not be empty. A tool keeps its 20 newest templates; 200 in all.
   */
  saveStyleTemplate(type: string, name: string, style: Partial<DrawingStyle>): StyleTemplate {
    this.assertAlive();
    this.registry.get(type);
    const clean = safeText(name, MAX_TEMPLATE_NAME);
    if (!clean) throw new DrawingError('a style template needs a name');
    const template: StyleTemplate = { name: clean, style: sanitizeStyle(style) };
    const list = [...this.styleTemplates(type)];
    const index = list.findIndex((t) => t.name === clean);
    if (index >= 0) list[index] = template;
    else {
      if (this.templateCount() >= MAX_STYLE_TEMPLATES)
        throw new DrawingError(`at most ${MAX_STYLE_TEMPLATES} style templates`);
      list.push(template);
      if (list.length > MAX_TEMPLATES_PER_TOOL) list.shift();
    }
    this.templates.set(type, list);
    this.emitPreferences();
    return template;
  }

  removeStyleTemplate(type: string, name: string): void {
    this.assertAlive();
    const list = this.styleTemplates(type).filter((t) => t.name !== name);
    if (list.length === this.styleTemplates(type).length) return;
    if (list.length) this.templates.set(type, list);
    else this.templates.delete(type);
    this.emitPreferences();
  }

  /** Favourite tools, default styles and style templates as plain JSON (see `loadToolPreferences`). */
  toolPreferences(): DrawingToolPreferences {
    return {
      version: DRAWING_TOOL_PREFERENCES_VERSION,
      favorites: [...this.favorites],
      styles: Object.fromEntries(this.toolStyles),
      templates: Object.fromEntries(this.templates),
    };
  }

  /**
   * Replaces the tool preferences with a stored (untrusted) copy. Entries for unknown tools, invalid styles
   * or names and anything beyond the limits are dropped and reported in `errors`.
   */
  loadToolPreferences(input: unknown): { errors: string[] } {
    this.assertAlive();
    const errors: string[] = [];
    this.favorites = [];
    this.toolStyles.clear();
    this.templates.clear();
    const obj = (v: unknown): Record<string, unknown> | null =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    const p = obj(input);
    const version = p?.['version'];
    if (!p) errors.push('tool preferences must be an object');
    else if (
      version !== undefined &&
      (typeof version !== 'number' || version > DRAWING_TOOL_PREFERENCES_VERSION)
    )
      errors.push(`tool preferences version ${String(version)} is not supported`);
    else {
      const favorites: string[] = [];
      const listed = p['favorites'] ?? [];
      if (!Array.isArray(listed)) errors.push('favorites must be an array');
      else
        for (const [i, type] of listed.entries()) {
          if (typeof type !== 'string' || !this.isToolType(type))
            errors.push(`favorites[${i}]: unknown tool`);
          else if (favorites.length >= MAX_FAVORITE_TOOLS)
            errors.push(`favorites[${i}]: more than ${MAX_FAVORITE_TOOLS} favourites`);
          else if (!favorites.includes(type)) favorites.push(type);
        }
      this.favorites = favorites;
      for (const [type, style] of Object.entries(obj(p['styles']) ?? {})) {
        try {
          this.registry.get(type);
          const clean = sanitizeStyle(style);
          if (Object.keys(clean).length) this.toolStyles.set(type, clean);
        } catch (error) {
          errors.push(`styles.${type}: ${message(error)}`);
        }
      }
      let total = 0;
      for (const [type, raw] of Object.entries(obj(p['templates']) ?? {})) {
        if (!this.registry.has(type) || !Array.isArray(raw)) {
          errors.push(`templates.${type}: unknown tool or not a list`);
          continue;
        }
        const list: StyleTemplate[] = [];
        for (const [i, entry] of raw.entries()) {
          const t = obj(entry);
          const name =
            typeof t?.['name'] === 'string' ? safeText(t['name'], MAX_TEMPLATE_NAME) : '';
          try {
            if (!name) throw new DrawingError('a style template needs a name');
            if (list.length >= MAX_TEMPLATES_PER_TOOL || total >= MAX_STYLE_TEMPLATES)
              throw new DrawingError('too many style templates');
            if (list.some((x) => x.name === name)) throw new DrawingError('duplicate name');
            list.push({ name, style: sanitizeStyle(t!['style']) });
            total++;
          } catch (error) {
            errors.push(`templates.${type}[${i}]: ${message(error)}`);
          }
        }
        if (list.length) this.templates.set(type, list);
      }
    }
    this.emitPreferences();
    return { errors };
  }

  /** Forgets the undo and redo history (for example after switching to another symbol's drawings). */
  clearHistory(): void {
    this.history.clear();
    this.emitter.emit('historyChange', { canUndo: false, canRedo: false });
  }

  bringToFront(ids: readonly string[] = this._selection): void {
    let z = this.maxZ();
    this.apply(
      this.restack(ids, () => ++z),
      true,
    );
  }

  sendToBack(ids: readonly string[] = this._selection): void {
    let z = Math.min(0, ...[...this.drawings.values()].map((d) => d.zIndex));
    this.apply(
      this.restack([...ids].reverse(), () => --z),
      true,
    );
  }

  /** Groups drawings so they are selected and moved together. Returns the group id. */
  group(ids: readonly string[] = this._selection): string {
    if (ids.length < 2) throw new DrawingError('a group needs at least two drawings');
    const groupId = this.nextId('group');
    this.apply(this.patchMany(ids, { groupId }), true);
    return groupId;
  }

  ungroup(ids: readonly string[] = this._selection): void {
    this.apply(this.patchMany(ids, { groupId: null }), true);
  }

  setLocked(locked: boolean, ids: readonly string[] = this._selection): void {
    this.apply(this.patchMany(ids, { locked }), true);
  }

  setVisible(visible: boolean, ids: readonly string[] = this._selection): void {
    this.apply(this.patchMany(ids, { visible }), true);
  }

  canUndo(): boolean {
    return this.history.canUndo;
  }

  canRedo(): boolean {
    return this.history.canRedo;
  }

  undo(): void {
    const changes = this.history.undo();
    if (changes) this.apply(changes, false);
  }

  redo(): void {
    const changes = this.history.redo();
    if (changes) this.apply(changes, false);
  }

  serialize(): DrawingsSnapshot {
    return {
      version: DRAWINGS_SCHEMA_VERSION,
      drawings: JSON.parse(JSON.stringify(this.sorted())) as Drawing[],
    };
  }

  /**
   * Loads drawings from an (untrusted) snapshot. Each drawing is validated; invalid ones are skipped and
   * reported in `errors`. `resolveSeriesId` maps stored series ids to the current chart's series.
   * With `replace` (default) existing drawings are removed first. The load is one undo step.
   * At most `maxDrawings` (default 5000) are loaded; drawings beyond that are reported in `errors`, so a
   * hostile or corrupted snapshot cannot freeze the page with hundreds of thousands of shapes.
   */
  load(
    snapshot: unknown,
    options: {
      resolveSeriesId?: (storedId: string) => string | undefined;
      replace?: boolean;
      maxDrawings?: number;
    } = {},
  ): { loaded: number; errors: string[] } {
    this.assertAlive();
    const migrated = migrateSnapshot(snapshot);
    const errors: string[] = [];
    const max = options.maxDrawings ?? MAX_LOADED_DRAWINGS;
    if (migrated.drawings.length > max) {
      errors.push(
        `snapshot has ${migrated.drawings.length} drawings; only the first ${max} were loaded`,
      );
      migrated.drawings = migrated.drawings.slice(0, max);
    }
    const changes: DrawingChange[] =
      options.replace === false
        ? []
        : [...this.drawings.values()].map((d) => ({ id: d.id, before: d, after: null }));
    const taken = new Set(options.replace === false ? this.drawings.keys() : []);
    let loaded = 0;
    migrated.drawings.forEach((raw, i) => {
      try {
        let drawing = validateDrawing(raw, this.registry);
        const seriesId = options.resolveSeriesId
          ? options.resolveSeriesId(drawing.seriesId)
          : drawing.seriesId;
        if (!seriesId || !this.seriesById(seriesId))
          throw new DrawingError(`series "${drawing.seriesId}" is not on this chart`);
        if (taken.has(drawing.id)) drawing = { ...drawing, id: this.nextId(drawing.type) };
        taken.add(drawing.id);
        drawing = { ...drawing, seriesId };
        const existing = changes.find((c) => c.id === drawing.id);
        if (existing)
          changes.splice(changes.indexOf(existing), 1, {
            id: drawing.id,
            before: existing.before,
            after: drawing,
          });
        else
          changes.push({
            id: drawing.id,
            before: this.drawings.get(drawing.id) ?? null,
            after: drawing,
          });
        loaded++;
      } catch (error) {
        errors.push(`drawings[${i}]: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    this.apply(changes, true);
    return { loaded, errors };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ruler = null;
    if (!this.chart.destroyed && this.chart.hasPlugin(this.pluginId))
      this.chart.removePlugin(this.pluginId);
    this.emitter.clear();
    this.drawings.clear();
    managers.delete(this.chart);
  }

  // ───────────────────────────── model helpers ─────────────────────────────

  private assertAlive(): void {
    if (this.destroyed) throw new DrawingError('drawing manager has been destroyed');
  }

  private nextId(prefix: string): string {
    let id: string;
    do id = `${prefix}-${++this.idCounter}`;
    while (this.drawings.has(id));
    return id;
  }

  private maxZ(): number {
    // A loop, not `Math.max(...spread)`: spreading a very large collection overflows the call stack.
    let max = 0;
    for (const d of this.drawings.values()) if (d.zIndex > max) max = d.zIndex;
    return max;
  }

  private sorted(): Drawing[] {
    return [...this.drawings.values()].sort((a, b) => a.zIndex - b.zIndex);
  }

  private seriesById(id: string): SeriesApi | undefined {
    return this.chart.series().find((s) => s.id === id);
  }

  /** Whether the user may change a drawing by pointer or keyboard (its own lock and lock all). */
  private editable(d: Drawing | undefined): boolean {
    return !!d && !d.locked && !this._locked;
  }

  /** A registered tool type or one of the manager's own modes (eraser, ruler). */
  private isToolType(type: unknown): type is string {
    return (
      typeof type === 'string' &&
      (type === ERASER_TOOL || type === RULER_TOOL || this.registry.has(type))
    );
  }

  private emitMode(): void {
    this.emitter.emit('modeChange', { locked: this._locked, hidden: this._hidden });
  }

  private emitPreferences(): void {
    this.emitter.emit('preferencesChange', { preferences: this.toolPreferences() });
  }

  private templateCount(): number {
    let count = 0;
    for (const list of this.templates.values()) count += list.length;
    return count;
  }

  /**
   * Copies of drawings (new ids and groups, on top), moved a few bars to the right unless `inPlace`; added and
   * selected as one undo step unless `record` is false. Shows hidden drawings again.
   */
  private addCopies(source: readonly Drawing[], inPlace = false, record = true): Drawing[] {
    if (!source.length) return [];
    const ts = this.chart.timeScale();
    const groups = new Map<string, string>();
    let z = this.maxZ();
    const created = source.map((d): Drawing => {
      const tool = this.registry.get(d.type);
      const groupId = d.groupId
        ? (groups.get(d.groupId) ?? groups.set(d.groupId, this.nextId('group')).get(d.groupId)!)
        : null;
      return {
        ...d,
        id: this.nextId(d.type),
        groupId,
        zIndex: ++z,
        points: inPlace
          ? [...d.points]
          : moveBody(
              tool,
              d.points,
              tool.space === 'pane'
                ? (p) => shiftFraction(p, PASTE_OFFSET_PANE, 0)
                : (p) => this.shiftAnchor(ts, p, PASTE_OFFSET_BARS, 0),
            ),
      };
    });
    this.setDrawingsHidden(false);
    this.apply(
      created.map((d) => ({ id: d.id, before: null, after: d })),
      record,
    );
    this.select(created.map((d) => d.id));
    return created;
  }

  /**
   * A drawing moved as a whole (the tool's `moveBody`) by whole bars and by `dy` px on its price scale; a
   * pane-space drawing by the same pixels. Null when it cannot be placed (no series or pane yet).
   */
  private shifted(d: Drawing, bars: number, dy: number): Drawing | null {
    const series = this.seriesById(d.seriesId);
    if (!series || !this.registry.has(d.type)) return null;
    const tool = this.registry.get(d.type);
    const ts = this.chart.timeScale();
    let shift: (p: Anchor) => Anchor;
    if (tool.space === 'pane') {
      const size = this.paneOf(d);
      if (!size || size.width <= 0 || size.height <= 0) return null;
      const dx = bars * ts.barSpacing();
      shift = (p) => shiftFraction(p, dx / size.width, dy / size.height);
    } else {
      shift = (p) => {
        const moved = bars ? this.shiftAnchor(ts, p, bars, 0) : p;
        if (!dy) return moved;
        const y = series.priceToCoordinate(p.price);
        const price = y === null ? null : series.coordinateToPrice(y + dy);
        return price === null || !Number.isFinite(price) ? moved : { time: moved.time, price };
      };
    }
    return { ...d, points: moveBody(tool, d.points, shift) };
  }

  /** Box around a drawing's handles in pane pixels (what `align` lines up). */
  private boxOf(d: Drawing): Box | null {
    const series = this.seriesById(d.seriesId);
    const size = this.paneOf(d);
    if (!series || !size || !this.registry.has(d.type)) return null;
    const tool = this.registry.get(d.type);
    const view = this.view(series, size.width, size.height);
    const points = this.handlePoints(d, tool, view, this.derived(d, tool, series)).filter(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
    );
    if (!points.length) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
  }

  private defaultSeries(pane = 0): SeriesApi | undefined {
    return this.chart.series().find((s) => s.options().pane === pane);
  }

  private themedBase(): DrawingStyle {
    return { ...baseStyle, textColor: this.chart.theme().textColor };
  }

  private validatePoints(tool: DrawingToolDefinition, points: readonly Anchor[]): Anchor[] {
    const range = pointRange(tool);
    if (!Array.isArray(points) || points.length < range.min || points.length > range.max)
      throw new DrawingError(pointCountError(tool));
    const out = points.map((p, i) => {
      if (!p || !Number.isFinite(p.time) || !Number.isFinite(p.price))
        throw new DrawingError(`points[${i}] must have finite time and price`);
      return { time: p.time, price: p.price };
    });
    assertAnchorsInSpace(tool, out);
    return out;
  }

  private build(input: DrawingInput): Drawing {
    if (!input || typeof input !== 'object')
      throw new DrawingError('drawing input must be an object');
    const tool = this.registry.get(input.type);
    const series =
      input.seriesId !== undefined ? this.seriesById(input.seriesId) : this.defaultSeries();
    if (!series)
      throw new DrawingError(
        input.seriesId
          ? `series "${input.seriesId}" is not on this chart`
          : 'the chart has no series to attach drawings to',
      );
    if (input.id !== undefined && (typeof input.id !== 'string' || this.drawings.has(input.id)))
      throw new DrawingError(`id "${String(input.id)}" is invalid or taken`);
    const text = input.text ?? tool.defaultText ?? '';
    if (typeof text !== 'string') throw new DrawingError('text must be a string');
    return {
      id: input.id ?? this.nextId(tool.type),
      type: tool.type,
      seriesId: series.id,
      points: this.validatePoints(tool, input.points),
      // The tool's default style (`setToolStyle`), then the style passed in.
      style: resolveStyle(
        tool,
        { ...this.toolStyles.get(tool.type), ...sanitizeStyle(input.style) },
        this.themedBase(),
      ),
      text,
      locked: input.locked ?? false,
      visible: input.visible ?? true,
      zIndex: input.zIndex ?? this.maxZ() + 1,
      groupId: input.groupId ?? null,
    };
  }

  private patched(current: Drawing, patch: DrawingPatch): Drawing {
    if (!patch || typeof patch !== 'object') throw new DrawingError('patch must be an object');
    const tool = this.registry.get(current.type);
    const next: { -readonly [K in keyof Drawing]: Drawing[K] } = { ...current };
    if (patch.points !== undefined) next.points = this.validatePoints(tool, patch.points);
    if (patch.style !== undefined) next.style = { ...current.style, ...sanitizeStyle(patch.style) };
    if (patch.text !== undefined) {
      if (typeof patch.text !== 'string') throw new DrawingError('text must be a string');
      next.text = patch.text;
    }
    if (patch.locked !== undefined) next.locked = Boolean(patch.locked);
    if (patch.visible !== undefined) next.visible = Boolean(patch.visible);
    if (patch.zIndex !== undefined) {
      if (!Number.isFinite(patch.zIndex)) throw new DrawingError('zIndex must be finite');
      next.zIndex = patch.zIndex;
    }
    if (patch.groupId !== undefined) next.groupId = patch.groupId;
    if (patch.seriesId !== undefined) {
      if (!this.seriesById(patch.seriesId))
        throw new DrawingError(`series "${patch.seriesId}" is not on this chart`);
      next.seriesId = patch.seriesId;
    }
    return next;
  }

  private patchMany(ids: readonly string[], patch: DrawingPatch): DrawingChange[] {
    return ids.flatMap((id) => {
      const d = this.drawings.get(id);
      return d ? [{ id, before: d, after: this.patched(d, patch) }] : [];
    });
  }

  private restack(ids: readonly string[], nextZ: () => number): DrawingChange[] {
    return this.sorted()
      .filter((d) => ids.includes(d.id))
      .map((d) => ({ id: d.id, before: d, after: { ...d, zIndex: nextZ() } }));
  }

  /**
   * Applies changes to the model, optionally recording them as one undo step (`mergeKey`: joined with the
   * previous step of the same key, see `DrawingHistory.push`).
   */
  private apply(changes: readonly DrawingChange[], record: boolean, mergeKey?: string): void {
    if (!changes.length) return;
    for (const change of changes) {
      if (change.after) this.drawings.set(change.id, change.after);
      else this.drawings.delete(change.id);
      this.derivedCache.delete(change.id);
    }
    if (record) this.history.push(changes, mergeKey, Date.now(), NUDGE_MERGE_MS);
    const removedSelected = this._selection.filter((id) => !this.drawings.has(id));
    if (removedSelected.length) this.select(this._selection.filter((id) => this.drawings.has(id)));
    this.emitter.emit('change', { drawings: this.sorted() });
    this.emitter.emit('historyChange', {
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    });
    this.redraw();
  }

  private onSeriesRemoved(seriesId: string): void {
    const orphaned = [...this.drawings.values()].filter((d) => d.seriesId === seriesId);
    if (!orphaned.length) return;
    // Their anchors can no longer be mapped; drop them and forget history that could restore them.
    this.apply(
      orphaned.map((d) => ({ id: d.id, before: d, after: null })),
      false,
    );
    this.history.clear();
    this.emitter.emit('historyChange', { canUndo: false, canRedo: false });
  }

  private shiftAnchor(ts: TimeScaleApi, anchor: Anchor, bars: number, price: number): Anchor {
    const logical = ts.timeToLogical(anchor.time);
    const time = logical === null ? anchor.time : (ts.logicalToTime(logical + bars) ?? anchor.time);
    return { time, price: anchor.price + price };
  }

  // ───────────────────────────── geometry & data access ─────────────────────────────

  private formatterFor(series: SeriesApi): PriceFormatterFn {
    const options = series.options();
    let formatter = this.formatters.get(options);
    if (!formatter) {
      formatter = createPriceFormatter(options.priceFormat);
      this.formatters.set(options, formatter);
    }
    return formatter;
  }

  private view(
    series: SeriesApi,
    width: number,
    height: number,
    ts: TimeScaleApi = this.chart.timeScale(),
  ): DrawingView {
    const nan = (v: number | null): number => (v === null ? Number.NaN : v);
    return {
      width,
      height,
      barSpacing: ts.barSpacing(),
      timeToX: (time) => {
        const logical = ts.timeToLogical(time);
        return logical === null ? Number.NaN : ts.logicalToCoordinate(logical);
      },
      xToTime: (x) => nan(ts.logicalToTime(ts.coordinateToLogical(x))),
      priceToY: (price) => nan(series.priceToCoordinate(price)),
      yToPrice: (y) => nan(series.coordinateToPrice(y)),
      timeToLogical: (time) => nan(ts.timeToLogical(time)),
      logicalToTime: (logical) => nan(ts.logicalToTime(logical)),
      logicalToX: (logical) => ts.logicalToCoordinate(logical),
      formatPrice: this.formatterFor(series),
      texts: this._texts,
      direction: this.chart.options().localization.direction,
      ...this.digitLocalizer(),
    };
  }

  /** The chart's digit conversion when it localizes numbers (absent otherwise). */
  private digitLocalizer(): { localizeDigits?: (text: string) => string } {
    const { locale, localizeNumbers } = this.chart.options().localization;
    const localize = localizeNumbers ? createDigitLocalizer(locale) : null;
    return localize ? { localizeDigits: localize } : {};
  }

  /**
   * Values of `series` between two times, read bar by bar along the chart's timeline (by time, so other
   * series' timestamps never shift them): O(m log n) for the m bars in range, without copying the series.
   * Pushes (time, logical) of the first and last point read onto `probes`.
   */
  private dataAccess(series: SeriesApi, probes: number[]): DrawingDataAccess {
    /** Visits the series' points in [from, to] in time order; remembers the first and last for the cache. */
    const visit = (
      from: number,
      to: number,
      each: (logical: number, time: number, point: Record<string, unknown>) => boolean,
    ): void => {
      const ts = this.chart.timeScale();
      const last = series.lastPoint();
      const a = ts.timeToLogical(from);
      const b = last ? ts.timeToLogical(Math.min(to, last.time)) : null;
      if (a === null || b === null) return;
      let first = -1;
      let lastIndex = -1;
      for (let i = Math.max(0, Math.ceil(a)); i <= Math.floor(b); i++) {
        const time = ts.logicalToTime(i);
        if (time === null || time < from) continue;
        const p = series.dataAt(time) as Record<string, unknown> | undefined;
        if (!p || !each(i, time, p)) continue;
        if (first < 0) first = i;
        lastIndex = i;
      }
      if (first >= 0) {
        probes.push(ts.logicalToTime(first)!, first);
        probes.push(ts.logicalToTime(lastIndex)!, lastIndex);
      }
    };
    const num = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
    return {
      values: (from, to) => {
        const logical: number[] = [];
        const value: number[] = [];
        visit(from, to, (i, _time, p) => {
          const v = num(p['close'] ?? p['value']);
          if (!Number.isFinite(v)) return false;
          logical.push(i);
          value.push(v);
          return true;
        });
        return { logical, value };
      },
      bars: (from, to) => {
        const out: DrawingBar[] = [];
        visit(from, to, (i, time, p) => {
          const close = num(p['close'] ?? p['value']);
          if (!Number.isFinite(close)) return false;
          const open = num(p['open']);
          const high = num(p['high']);
          const low = num(p['low']);
          out.push({
            time,
            logical: i,
            open: Number.isFinite(open) ? open : close,
            high: Number.isFinite(high) ? high : close,
            low: Number.isFinite(low) ? low : close,
            close,
            volume: num(p['volume']),
          });
          return true;
        });
        return out;
      },
    };
  }

  private derived(drawing: Drawing, tool: DrawingToolDefinition, series: SeriesApi): unknown {
    if (!tool.compute) return undefined;
    const version = this.dataVersions.get(series.id) ?? 0;
    const cached = this.derivedCache.get(drawing.id);
    if (cached && cached.drawing === drawing && cached.version === version) {
      const ts = this.chart.timeScale();
      let valid = true;
      for (let k = 0; k < cached.probes.length && valid; k += 2)
        valid = ts.timeToLogical(cached.probes[k]!) === cached.probes[k + 1]!;
      if (valid) return cached.value;
    }
    const probes: number[] = [];
    const value = tool.compute(drawing, this.dataAccess(series, probes));
    this.derivedCache.set(drawing.id, { drawing, version, value, probes });
    return value;
  }

  // ───────────────────────────── rendering ─────────────────────────────

  private redraw(surface: 'all' | 'overlay' = 'all'): void {
    if (this.destroyed || !this.ctx) return;
    this.ensureLayers();
    this.ctx.requestRedraw(surface);
  }

  private ensureLayers(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const panes = this.chart.panes().length;
    for (let pane = 0; pane < panes; pane++) {
      if (this.layerPanes.has(pane)) continue;
      this.layerPanes.add(pane);
      ctx.addPaneLayer({ pane, zOrder: 'above', draw: (c) => this.drawLayer(c, pane, false) });
      ctx.addPaneLayer({ pane, zOrder: 'top', draw: (c) => this.drawLayer(c, pane, true) });
    }
  }

  private activeIds(): Set<string> {
    return new Set(this.gesture?.ids ?? []);
  }

  private drawLayer(c: PaneLayerDrawContext, pane: number, active: boolean): void {
    const ctx = c.ctx;
    const ts = this.chart.timeScale();
    const activeIds = this.activeIds();
    const views = new Map<string, DrawingView>();
    const viewFor = (series: SeriesApi): DrawingView => {
      let v = views.get(series.id);
      if (!v) views.set(series.id, (v = this.view(series, c.width, c.height, ts)));
      return v;
    };
    ctx.save();
    ctx.scale(c.pixelRatio, c.pixelRatio);
    for (const drawing of this._hidden ? [] : this.sorted()) {
      if (!drawing.visible || activeIds.has(drawing.id) !== active) continue;
      const series = this.seriesById(drawing.seriesId);
      if (!series || series.options().pane !== pane || !this.registry.has(drawing.type)) continue;
      this.paint(ctx, drawing, this.registry.get(drawing.type), viewFor(series), series);
    }
    const draft = this.draft;
    if (active && draft && draft.pane === pane) {
      const preview: Drawing = {
        id: '__draft__',
        type: draft.tool.type,
        seriesId: draft.series.id,
        points: draft.points,
        style: resolveStyle(draft.tool, this.toolStyles.get(draft.tool.type), this.themedBase()),
        text: draft.tool.defaultText ?? '',
        locked: false,
        visible: true,
        zIndex: Infinity,
        groupId: null,
      };
      this.paint(ctx, preview, draft.tool, viewFor(draft.series), draft.series, true);
    }
    const ruler = this.ruler;
    if (active && ruler && ruler.pane === pane) this.paintRuler(ctx, ruler, viewFor(ruler.series));
    ctx.restore();
  }

  private paint(
    ctx: CanvasRenderingContext2D,
    drawing: Drawing,
    tool: DrawingToolDefinition,
    view: DrawingView,
    series: SeriesApi,
    isDraft = false,
  ): void {
    const selected = this._selection.includes(drawing.id);
    let derived: unknown;
    ctx.save();
    try {
      derived =
        isDraft && tool.compute
          ? tool.compute(drawing, this.dataAccess(series, []))
          : this.derived(drawing, tool, series);
      tool.draw(ctx, drawing, view, { selected, hovered: this.hovered === drawing.id }, derived);
    } catch (error) {
      this.emitter.emit('error', { error });
    } finally {
      ctx.restore();
    }
    if (selected || isDraft) {
      try {
        this.paintHandles(ctx, drawing, tool, view, derived);
      } catch (error) {
        this.emitter.emit('error', { error });
      }
    }
  }

  /** The measure ruler: a date and price range, green when the price rises and red when it falls. */
  private paintRuler(ctx: CanvasRenderingContext2D, ruler: Ruler, view: DrawingView): void {
    const style = resolveStyle(datePriceRange, undefined, this.themedBase());
    const rising = ruler.to.price >= ruler.from.price;
    const d: Drawing = {
      id: '__ruler__',
      type: datePriceRange.type,
      seriesId: ruler.series.id,
      points: [ruler.from, ruler.to],
      style: {
        ...style,
        lineColor: rising ? RULER_UP : RULER_DOWN,
        fillColor: rising ? RULER_UP_FILL : RULER_DOWN_FILL,
      },
      text: '',
      locked: false,
      visible: true,
      zIndex: Infinity,
      groupId: null,
    };
    ctx.save();
    try {
      datePriceRange.draw(ctx, d, view, { selected: false, hovered: false }, undefined);
    } catch (error) {
      this.emitter.emit('error', { error });
    } finally {
      ctx.restore();
    }
  }

  private handlePoints(
    drawing: Drawing,
    tool: DrawingToolDefinition,
    view: DrawingView,
    derived: unknown,
  ): Point[] {
    return tool.handles?.(drawing, view, derived) ?? project(drawing, view);
  }

  private paintHandles(
    ctx: CanvasRenderingContext2D,
    drawing: Drawing,
    tool: DrawingToolDefinition,
    view: DrawingView,
    derived: unknown,
  ): void {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = drawing.style.lineColor;
    ctx.fillStyle = this.editable(drawing)
      ? this.chart.theme().background
      : drawing.style.lineColor;
    for (const p of this.handlePoints(drawing, tool, view, derived)) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, this.touchHandles ? TOUCH_HANDLE_RADIUS : HANDLE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ───────────────────────────── input ─────────────────────────────

  private paneSize(pane: number): { width: number; height: number; top: number } | null {
    const rect = this.ctx?.paneRect(pane);
    return rect ? { width: rect.width, height: rect.height, top: rect.y } : null;
  }

  /** Size of the pane a drawing is drawn in. */
  private paneOf(d: Drawing): { width: number; height: number; top: number } | null {
    const series = this.seriesById(d.seriesId);
    return series ? this.paneSize(series.options().pane) : null;
  }

  private seriesInPane(pane: number): SeriesApi | undefined {
    return this.defaultSeries(pane);
  }

  /**
   * Bar-snapped (and optionally magnet-snapped) anchor under the pointer, in `pane` coordinates. `exact`
   * keeps the time between bars (freehand strokes).
   */
  private anchorAt(
    e: ChartPointerEvent,
    series: SeriesApi,
    pane: number,
    magnet = true,
    exact = false,
  ): Anchor | null {
    const size = this.paneSize(pane);
    if (!size) return null;
    const ts = this.chart.timeScale();
    const y = e.y - size.top;
    const x = ts.coordinateToLogical(e.paneX);
    const logical = exact ? x : Math.round(x);
    const time = ts.logicalToTime(logical);
    let price = series.coordinateToPrice(y);
    if (time === null || price === null) return null;
    if (magnet && this._magnet !== 'off') price = this.snapPrice(series, time, y, price);
    return { time, price };
  }

  /**
   * Anchor under the pointer for `tool`: pane fractions for pane-space tools (never snapped), otherwise as
   * `anchorAt`.
   */
  private anchorFor(
    tool: DrawingToolDefinition,
    e: ChartPointerEvent,
    series: SeriesApi,
    pane: number,
    magnet = true,
    exact = false,
  ): Anchor | null {
    if (tool.space !== 'pane') return this.anchorAt(e, series, pane, magnet, exact);
    const size = this.paneSize(pane);
    if (!size || size.width <= 0 || size.height <= 0) return null;
    return {
      time: clampFraction(e.paneX / size.width),
      price: clampFraction((e.y - size.top) / size.height),
    };
  }

  private snapPrice(series: SeriesApi, time: number, y: number, price: number): number {
    const point = series.dataAt(time) as
      { open?: number; high?: number; low?: number; close?: number; value?: number } | undefined;
    if (!point) return price;
    const candidates = [point.open, point.high, point.low, point.close, point.value].filter(
      (v): v is number => typeof v === 'number',
    );
    let best = price;
    let bestDistance = Infinity;
    for (const v of candidates) {
      const cy = series.priceToCoordinate(v);
      if (cy === null) continue;
      const dist = Math.abs(cy - y);
      if (dist < bestDistance) {
        bestDistance = dist;
        best = v;
      }
    }
    return this._magnet === 'strong' || bestDistance <= 15 ? best : price;
  }

  /**
   * Top-most drawing (or handle of a selected drawing) under the pointer. `accept` skips drawings (the eraser
   * passes locked ones by); `handles: false` ignores handles.
   */
  private hitTest(
    e: ChartPointerEvent,
    options: { readonly handles?: boolean; readonly accept?: (d: Drawing) => boolean } = {},
  ): { drawing: Drawing; handle: number | null } | null {
    if (this._hidden || e.pane === null || Number.isNaN(e.paneY)) return null;
    const size = this.paneSize(e.pane);
    if (!size) return null;
    const touch = e.pointerType === 'touch';
    const tolerance = touch ? 12 : 6;
    const radius = touch ? TOUCH_HANDLE_RADIUS : HANDLE_RADIUS;
    const ts = this.chart.timeScale();
    const p = { x: e.paneX, y: e.paneY };
    const candidates = this.sorted().reverse();
    const inPane = (d: Drawing): SeriesApi | null => {
      const series = this.seriesById(d.seriesId);
      return series &&
        d.visible &&
        series.options().pane === e.pane &&
        this.registry.has(d.type) &&
        (!options.accept || options.accept(d))
        ? series
        : null;
    };
    for (const d of candidates) {
      if (options.handles === false || !this._selection.includes(d.id)) continue;
      const series = inPane(d);
      if (!series) continue;
      const tool = this.registry.get(d.type);
      const handles = this.handlePoints(
        d,
        tool,
        this.view(series, size.width, size.height, ts),
        this.derived(d, tool, series),
      );
      const index = handles.findIndex(
        (h) => Math.hypot(h.x - p.x, h.y - p.y) <= radius + tolerance / 2,
      );
      if (index >= 0) return { drawing: d, handle: index };
    }
    for (const d of candidates) {
      const series = inPane(d);
      if (!series) continue;
      const tool = this.registry.get(d.type);
      const view = this.view(series, size.width, size.height, ts);
      try {
        if (tool.distance(d, view, p.x, p.y, this.derived(d, tool, series)) <= tolerance)
          return { drawing: d, handle: null };
      } catch (error) {
        this.emitter.emit('error', { error });
      }
    }
    return null;
  }

  private withGroup(drawing: Drawing): string[] {
    if (!drawing.groupId) return [drawing.id];
    return [...this.drawings.values()]
      .filter((d) => d.groupId === drawing.groupId)
      .map((d) => d.id);
  }

  /** Creates the drawing from the first `count` anchors of the draft. */
  private finishDraft(count: number): void {
    const draft = this.draft;
    if (!draft) return;
    this.draft = null;
    const drawing = this.build({
      type: draft.tool.type,
      seriesId: draft.series.id,
      points: draft.points.slice(0, count),
    });
    this.setDrawingsHidden(false);
    this.apply([{ id: drawing.id, before: null, after: drawing }], true);
    this.select([drawing.id]);
    if (!this.keepToolActive) this.setActiveTool(null);
    if (draft.tool.editableText) this.emitter.emit('textEdit', { id: drawing.id });
  }

  private readonly inputHandler: ChartInputHandler = {
    pointerDown: (e) => this.onPointerDown(e),
    pointerMove: (e) => this.onPointerMove(e),
    pointerUp: (e) => this.onPointerUp(e),
    pointerCancel: () => this.onPointerCancel(),
    // Holding a finger on a drawing opens its context menu (instead of moving it).
    longPress: () => this.gesture !== null || this.ruler?.dragging === true,
    hover: (e) => this.onHover(e),
    doubleClick: (e) => this.onDoubleClick(e),
    keyDown: (e) => this.onKeyDown(e),
  };

  /** Switches between mouse-sized and touch-sized handles. */
  private setTouchHandles(touch: boolean): void {
    if (touch === this.touchHandles) return;
    this.touchHandles = touch;
    if (this._selection.length || this.draft) this.redraw();
  }

  /**
   * A click of a variable-point tool on its last anchor ends placing; with `closable`, a click on the first
   * anchor closes the shape. Returns whether the draft was finished.
   */
  private finishOnClick(draft: Draft, e: ChartPointerEvent): boolean {
    const { min, max } = pointRange(draft.tool);
    if (max === min || draft.placing < min) return false;
    const tolerance = e.pointerType === 'touch' ? 12 : 6;
    const near = (c: { x: number; y: number } | undefined): boolean =>
      !!c && Math.hypot(e.x - c.x, e.y - c.y) <= tolerance;
    if (near(draft.clicks[draft.clicks.length - 1])) {
      this.finishDraft(draft.placing);
      return true;
    }
    if (draft.tool.closable && draft.placing >= 3 && draft.placing < max && near(draft.clicks[0])) {
      draft.points[draft.placing] = draft.points[0]!;
      this.finishDraft(draft.placing + 1);
      return true;
    }
    return false;
  }

  /** Records the pointer as the next anchor of a freehand stroke (skipping tiny steps). */
  private extendStroke(draft: Draft, e: ChartPointerEvent): void {
    const trail = draft.trail!;
    const last = trail[trail.length - 1]!;
    if (
      trail.length >= STROKE_MAX_SAMPLES ||
      Math.hypot(e.paneX - last.x, e.paneY - last.y) < STROKE_MIN_STEP
    )
      return;
    const anchor = this.anchorFor(draft.tool, e, draft.series, draft.pane, false, true);
    if (!anchor) return;
    trail.push({ x: e.paneX, y: e.paneY });
    draft.points.push(anchor);
    this.redraw('overlay');
  }

  /**
   * Ends a freehand stroke: a press without movement becomes a dot (the anchor twice); otherwise the stroke is
   * simplified, more coarsely if needed, and thinned evenly as a last resort, to fit `maxPoints`.
   */
  private finishStroke(draft: Draft, e: ChartPointerEvent): void {
    this.extendStroke(draft, e);
    const trail = draft.trail!;
    if (draft.points.length === 1) {
      draft.points.push(draft.points[0]!);
      this.finishDraft(2);
      return;
    }
    const max = pointRange(draft.tool).max;
    let tolerance = STROKE_TOLERANCE;
    let kept = simplifyPath(trail, tolerance);
    while (kept.length > max && tolerance < 4) {
      tolerance *= 2;
      kept = simplifyPath(trail, tolerance);
    }
    if (kept.length > max) {
      const all = kept;
      kept = Array.from(
        { length: max },
        (_, k) => all[Math.round((k * (all.length - 1)) / (max - 1))]!,
      );
    }
    draft.points = kept.map((i) => draft.points[i]!);
    this.finishDraft(draft.points.length);
  }

  // ───────────────────────────── eraser ─────────────────────────────

  private startErasing(e: ChartPointerEvent): boolean {
    if (e.region !== 'pane' || e.pane === null) return false;
    this.erasing = { pane: e.pane, changes: [], x: e.paneX, y: e.paneY };
    this.eraseAt(e, e.paneX, e.paneY);
    return true;
  }

  /** Erases along the way from the last pointer position, in small steps. */
  private eraseAlong(e: ChartPointerEvent): void {
    const erasing = this.erasing!;
    const dx = e.paneX - erasing.x;
    const dy = e.paneY - erasing.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / ERASER_STEP));
    for (let i = 1; i <= steps; i++)
      this.eraseAt(e, erasing.x + (dx * i) / steps, erasing.y + (dy * i) / steps);
    erasing.x = e.paneX;
    erasing.y = e.paneY;
  }

  private eraseAt(e: ChartPointerEvent, x: number, y: number): void {
    const erasing = this.erasing!;
    const hit = this.hitTest(
      { ...e, pane: erasing.pane, paneX: x, paneY: y },
      { handles: false, accept: (d) => this.editable(d) },
    );
    if (!hit) return;
    const change: DrawingChange = { id: hit.drawing.id, before: hit.drawing, after: null };
    erasing.changes.push(change);
    if (this.hovered === hit.drawing.id) this.hovered = null;
    this.apply([change], false);
  }

  /** Ends an eraser gesture: everything it removed is one undo step. */
  private commitErasing(): void {
    const erasing = this.erasing;
    if (!erasing) return;
    this.erasing = null;
    if (!erasing.changes.length) return;
    this.history.push(erasing.changes);
    this.emitter.emit('historyChange', {
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    });
  }

  private onPointerDown(e: ChartPointerEvent): boolean {
    if (this.destroyed || (e.pointerType === 'mouse' && e.button !== 0)) return false;
    this.setTouchHandles(e.pointerType === 'touch');
    // A finished measurement stays until the next press.
    if (this.ruler) this.clearRuler();
    if (this._tool === RULER_TOOL) return this.startRuler(e);
    if (this._tool === ERASER_TOOL) return this.startErasing(e);
    if (this._tool) {
      const draft = this.draft;
      if (draft) {
        if (draft.tool.input === 'freehand') return true;
        if (this.finishOnClick(draft, e)) return true;
        const anchor = this.anchorFor(draft.tool, e, draft.series, draft.pane);
        if (anchor) draft.points[draft.placing] = anchor;
        draft.pressX = e.x;
        draft.pressY = e.y;
        draft.initialPress = false;
        this.redraw('overlay');
        return true;
      }
      if (e.region !== 'pane' || e.pane === null) return false;
      const series = this.seriesInPane(e.pane);
      const size = this.paneSize(e.pane);
      if (!series || !size) return false;
      const tool = this.registry.get(this._tool);
      const freehand = tool.input === 'freehand';
      const anchor = this.anchorFor(tool, e, series, e.pane, !freehand, freehand);
      if (!anchor) return false;
      if (freehand) {
        this.draft = {
          tool,
          series,
          pane: e.pane,
          points: [anchor],
          placing: 0,
          pressX: e.x,
          pressY: e.y,
          initialPress: true,
          clicks: [],
          trail: [{ x: e.paneX, y: e.paneY }],
        };
        this.redraw('overlay');
        return true;
      }
      const seeded = tool.seed?.(anchor, this.view(series, size.width, size.height)) ?? [anchor];
      this.draft = {
        tool,
        series,
        pane: e.pane,
        points:
          seeded.length >= tool.points
            ? seeded.slice(0, tool.points)
            : [...seeded, seeded[seeded.length - 1]!],
        placing: Math.min(seeded.length, tool.points),
        pressX: e.x,
        pressY: e.y,
        initialPress: true,
        clicks: [{ x: e.x, y: e.y }],
        trail: null,
      };
      if (seeded.length >= tool.points) this.finishDraft(tool.points);
      else this.redraw('overlay');
      return true;
    }
    if (e.region !== 'pane') return false;
    const hit = this.hitTest(e);
    if (!hit) {
      // Shift+drag on empty chart space measures (the chart does not pan).
      if (e.shiftKey) return this.startRuler(e);
      if (this._selection.length) this.select([]);
      return false;
    }
    const ids = this.withGroup(hit.drawing);
    if (e.shiftKey) {
      const selected = this._selection.includes(hit.drawing.id);
      this.select(
        selected ? this._selection.filter((id) => !ids.includes(id)) : [...this._selection, ...ids],
      );
    } else if (!this._selection.includes(hit.drawing.id)) {
      this.select(ids);
    }
    let moving: readonly string[] = hit.handle !== null ? [hit.drawing.id] : this._selection;
    let cloneOf: readonly string[] | null = null;
    if (e.altKey && hit.handle === null && !this._locked) {
      // Alt+drag: drag copies made in place (unlocked); the originals stay.
      cloneOf = moving;
      const originals = moving.flatMap((id) => {
        const d = this.drawings.get(id);
        return d ? [{ ...d, locked: false }] : [];
      });
      moving = this.addCopies(originals, true, false).map((d) => d.id);
    }
    if (moving.some((id) => !this.editable(this.drawings.get(id)))) return true;
    const series = this.seriesById(hit.drawing.seriesId)!;
    const size = this.paneSize(e.pane!)!;
    this.gesture = {
      kind: hit.handle !== null ? 'handle' : 'move',
      ids: moving,
      handle: hit.handle ?? -1,
      series,
      pane: e.pane!,
      startLogical: this.chart.timeScale().coordinateToLogical(e.paneX),
      startPrice: series.coordinateToPrice(e.y - size.top) ?? Number.NaN,
      startX: e.paneX,
      startY: e.y - size.top,
      before: new Map(moving.map((id) => [id, this.drawings.get(id)!])),
      moved: false,
      cloneOf,
    };
    return true;
  }

  /** Starts the measure ruler at the pointer (snapped like a drawing's anchor). */
  private startRuler(e: ChartPointerEvent): boolean {
    if (e.region !== 'pane' || e.pane === null) return false;
    const series = this.seriesInPane(e.pane);
    const anchor = series ? this.anchorAt(e, series, e.pane) : null;
    if (!series || !anchor) return false;
    this.ruler = { series, pane: e.pane, from: anchor, to: anchor, dragging: true };
    this.emitMeasure();
    this.redraw('overlay');
    return true;
  }

  private moveRuler(e: ChartPointerEvent, ruler: Ruler): void {
    const anchor = this.anchorAt(e, ruler.series, ruler.pane);
    if (anchor) ruler.to = anchor;
    this.emitMeasure();
    this.redraw('overlay');
  }

  private clearRuler(): void {
    if (!this.ruler) return;
    this.ruler = null;
    this.emitMeasure();
    this.redraw('overlay');
  }

  private emitMeasure(): void {
    this.emitter.emit('measure', { measurement: this.measurement() });
  }

  private onPointerMove(e: ChartPointerEvent): void {
    if (this.ruler?.dragging) {
      this.moveRuler(e, this.ruler);
      return;
    }
    if (this.erasing) {
      this.eraseAlong(e);
      return;
    }
    const draft = this.draft;
    if (draft?.tool.input === 'freehand') {
      this.extendStroke(draft, e);
      return;
    }
    if (draft) {
      const anchor = this.anchorFor(draft.tool, e, draft.series, draft.pane);
      if (anchor) draft.points[draft.placing] = anchor;
      this.redraw('overlay');
      return;
    }
    const g = this.gesture;
    if (!g) return;
    const size = this.paneSize(g.pane);
    if (!size) return;
    const ts = this.chart.timeScale();
    if (!g.moved) {
      g.moved = true;
      this.redraw(); // move the dragged drawings to the top layer
    }
    if (g.kind === 'handle') {
      const id = g.ids[0]!;
      const before = g.before.get(id)!;
      const tool = this.registry.get(before.type);
      const anchor = this.anchorFor(tool, e, g.series, g.pane);
      if (!anchor) return;
      const view = this.view(g.series, size.width, size.height, ts);
      const points =
        tool.moveHandle?.(before.points, g.handle, anchor, view) ??
        before.points.map((p, i) => (i === g.handle ? anchor : p));
      this.drawings.set(id, { ...this.drawings.get(id)!, points });
    } else {
      const bars = Math.round(ts.coordinateToLogical(e.paneX) - g.startLogical);
      const price = g.series.coordinateToPrice(e.y - size.top);
      const dp = price === null ? 0 : price - g.startPrice;
      const dx = e.paneX - g.startX;
      const dy = e.y - size.top - g.startY;
      for (const id of g.ids) {
        const before = g.before.get(id)!;
        const shift = before.seriesId === g.series.id ? dp : 0;
        const own = this.paneOf(before);
        const tool = this.registry.get(before.type);
        const one =
          tool.space === 'pane'
            ? own && own.width > 0 && own.height > 0
              ? (p: Anchor) => shiftFraction(p, dx / own.width, dy / own.height)
              : (p: Anchor) => p
            : (p: Anchor) => this.shiftAnchor(ts, p, bars, shift);
        const points = moveBody(tool, before.points, one);
        this.drawings.set(id, { ...this.drawings.get(id)!, points });
      }
    }
    for (const id of g.ids) this.derivedCache.delete(id);
    this.redraw('overlay');
  }

  private onPointerUp(e: ChartPointerEvent): void {
    const ruler = this.ruler;
    if (ruler?.dragging) {
      ruler.dragging = false;
      this.moveRuler(e, ruler);
      // A click without a drag measures nothing.
      if (ruler.to.time === ruler.from.time && ruler.to.price === ruler.from.price)
        this.clearRuler();
      if (this._tool === RULER_TOOL && !this.keepToolActive) this.setActiveTool(null);
      return;
    }
    if (this.erasing) {
      this.eraseAlong(e);
      this.commitErasing();
      this.redraw();
      return;
    }
    const draft = this.draft;
    if (draft?.tool.input === 'freehand') {
      this.finishStroke(draft, e);
      return;
    }
    if (draft) {
      const moved = Math.hypot(e.x - draft.pressX, e.y - draft.pressY) > 4;
      if (!draft.initialPress || moved) {
        const anchor = this.anchorFor(draft.tool, e, draft.series, draft.pane);
        if (anchor) draft.points[draft.placing] = anchor;
        draft.placing++;
        draft.clicks.push({ x: e.x, y: e.y });
        if (draft.placing >= pointRange(draft.tool).max) {
          this.finishDraft(draft.placing);
          return;
        }
        draft.points.push({ ...draft.points[draft.placing - 1]! });
      }
      this.redraw('overlay');
      return;
    }
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    if (g.cloneOf && !g.moved) {
      // Alt+click without a drag: no copy.
      this.dropClones(g);
      return;
    }
    if (g.moved) {
      const changes = g.ids.map((id) => ({
        id,
        // Copies did not exist before the gesture: adding and moving them is one step.
        before: g.cloneOf ? null : g.before.get(id)!,
        after: this.drawings.get(id)!,
      }));
      this.history.push(changes);
      this.emitter.emit('change', { drawings: this.sorted() });
      this.emitter.emit('historyChange', {
        canUndo: this.history.canUndo,
        canRedo: this.history.canRedo,
      });
    }
    this.redraw();
  }

  private onPointerCancel(): void {
    this.clearRuler();
    const erasing = this.erasing;
    if (erasing) {
      // Put back what this gesture erased; nothing is recorded.
      this.erasing = null;
      this.apply(
        erasing.changes.map((c) => ({ id: c.id, before: null, after: c.before })),
        false,
      );
    }
    const g = this.gesture;
    if (g) {
      this.gesture = null;
      if (g.cloneOf) this.dropClones(g);
      else for (const [id, d] of g.before) this.drawings.set(id, d);
    }
    this.draft = null;
    this.redraw();
  }

  /** Removes the copies of an Alt+drag that did not happen (nothing recorded) and reselects the originals. */
  private dropClones(g: Gesture): void {
    this.apply(
      g.ids.flatMap((id) => {
        const d = this.drawings.get(id);
        return d ? [{ id, before: d, after: null }] : [];
      }),
      false,
    );
    this.select(g.cloneOf ?? []);
  }

  private onHover(e: ChartPointerEvent): string | null {
    this.setTouchHandles(false);
    if (this._tool === ERASER_TOOL) {
      // Highlights the drawing a press would erase.
      const hit =
        e.region === 'pane' ? this.hitTest(e, { handles: false, accept: (d) => !d.locked }) : null;
      const id = hit?.drawing.id ?? null;
      if (id !== this.hovered) {
        this.hovered = id;
        this.redraw();
      }
      return e.region === 'pane' ? 'crosshair' : null;
    }
    if (this.draft?.tool.input === 'freehand') return 'crosshair';
    if (this.draft) {
      const anchor = this.anchorFor(this.draft.tool, e, this.draft.series, this.draft.pane);
      if (anchor) this.draft.points[this.draft.placing] = anchor;
      this.redraw('overlay');
      return 'crosshair';
    }
    if (this._tool) return e.region === 'pane' ? 'crosshair' : null;
    const hit = e.region === 'pane' ? this.hitTest(e) : null;
    const id = hit?.drawing.id ?? null;
    if (id !== this.hovered) {
      this.hovered = id;
      this.redraw();
    }
    if (!hit) return null;
    if (!this.editable(hit.drawing)) return 'default';
    if (hit.handle !== null) return 'pointer';
    return e.altKey ? 'copy' : 'move';
  }

  private onDoubleClick(e: ChartPointerEvent): boolean {
    if (this._tool || e.region !== 'pane') return false;
    const hit = this.hitTest(e);
    if (!hit) return false;
    if (this.editable(hit.drawing) && this.registry.get(hit.drawing.type).editableText)
      this.emitter.emit('textEdit', { id: hit.drawing.id });
    return true;
  }

  private onKeyDown(k: ChartKeyEvent): boolean {
    const mod = k.ctrlKey || k.metaKey;
    const key = k.key.toLowerCase();
    if (key === 'escape' && this.ruler) {
      this.clearRuler();
      return true;
    }
    if (key === 'escape') {
      if (this.draft || this._tool) {
        this.draft = null;
        this.setActiveTool(null);
        return true;
      }
      if (this._selection.length) {
        this.select([]);
        return true;
      }
      return false;
    }
    const draft = this.draft;
    if (draft && draft.tool.input !== 'freehand' && !mod) {
      // While placing: Enter ends a variable-point tool, Backspace takes back the last anchor.
      if (key === 'enter') {
        if (pointRange(draft.tool).max > draft.tool.points && draft.placing >= draft.tool.points)
          this.finishDraft(draft.placing);
        return true;
      }
      if (key === 'backspace') {
        if (draft.placing <= 1) this.draft = null;
        else {
          draft.placing--;
          draft.points.splice(draft.placing, 1);
          draft.clicks.pop();
        }
        this.redraw('overlay');
        return true;
      }
    }
    if (key === 'enter' && !mod && !draft && this._selection.length === 1) {
      // Enter on one selected text drawing opens its text editor (the keyboard path to double-click).
      const d = this.drawings.get(this._selection[0]!);
      if (!d || !this.editable(d) || !this.registry.get(d.type).editableText) return false;
      this.emitter.emit('textEdit', { id: d.id });
      return true;
    }
    if ((key === 'delete' || key === 'backspace') && !mod) {
      if (!this._selection.length) return false;
      this.deleteSelected();
      return true;
    }
    const arrow = ARROWS[key];
    if (arrow && !mod && !k.altKey && !draft) {
      // Arrow keys nudge the selection (the chart scrolls when nothing is selected).
      if (!this._selection.length) return false;
      const step = k.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP;
      this.nudge(arrow[0] * step, arrow[1] * step);
      return true;
    }
    if (!mod) return false;
    if (key === 'a' && !k.shiftKey) {
      if (this._hidden || !this.drawings.size) return false;
      this.selectAll();
      return true;
    }
    if (key === 'z' && !k.shiftKey) {
      this.undo();
      return true;
    }
    if ((key === 'z' && k.shiftKey) || key === 'y') {
      this.redo();
      return true;
    }
    if (key === 'c' && this._selection.length) {
      this.copy();
      return true;
    }
    if (key === 'v' && this.clipboard.length) {
      this.paste();
      return true;
    }
    return false;
  }
}

/** A pane-space anchor moved by a fraction of the pane, kept inside it. */
function shiftFraction(p: Anchor, dx: number, dy: number): Anchor {
  return { time: clampFraction(p.time + dx), price: clampFraction(p.price + dy) };
}

/** Anchors of a drawing dragged or pasted as a whole: the tool's `moveBody`, or every anchor shifted. */
function moveBody(
  tool: DrawingToolDefinition,
  points: readonly Anchor[],
  shift: (anchor: Anchor) => Anchor,
): Anchor[] {
  return tool.moveBody ? tool.moveBody(points, shift) : points.map(shift);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const managers = new WeakMap<ChartApi, DrawingManager>();

/** The chart's shared drawing manager (created on first use, destroyed with the chart). */
export function getDrawingManager(
  chart: ChartApi,
  options?: DrawingManagerOptions,
): DrawingManager {
  let manager = managers.get(chart);
  if (!manager) {
    manager = new DrawingManager(chart, options);
    managers.set(chart, manager);
  }
  return manager;
}
