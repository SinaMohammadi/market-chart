import type { TradingSession } from '../time/session.js';
import type {
  LogicalRange,
  Point,
  SeriesColumnsInput,
  SeriesData,
  SeriesType,
  Size,
  TimeRange,
  Unsubscribe,
} from '../model/types.js';
import type {
  ChartFormatters,
  ChartOptions,
  ChartOptionsInput,
  ChartStyleOverrides,
} from '../options/chart-options.js';
import type { SeriesOptions, SeriesOptionsInput } from '../options/series-options.js';
import type { PriceScaleOptions } from '../scales/price-scale.js';
import type { TimeScaleOptions } from '../scales/time-scale.js';
import type { ChartTheme, ThemeInput } from '../theme/themes.js';
import type { DeepPartial } from '../utils/merge.js';
import type { ChartPlugin } from '../plugins/plugin.js';
import type { PriceFormatterFn } from '../format/price-format.js';
import type { CustomSeriesView } from '../series/custom.js';
import type { ChartPointerEvent } from '../interaction/input-handler.js';
import type { PriceLineApi, PriceLineOptions } from '../series/price-line.js';

/** Column copies of a series' data (see `SeriesApi.columns`). */
export interface SeriesColumns {
  readonly length: number;
  /** UTC ms, strictly increasing. */
  readonly times: Float64Array;
  /** One array per field (`open`, `high`, `low`, `close`, `volume` or `value`; custom series: their fields). Missing values are NaN. */
  readonly fields: Readonly<Record<string, Float64Array>>;
}

export interface SeriesApi<T extends SeriesType = SeriesType> {
  readonly id: string;
  readonly type: T;
  /** Replaces all data. Rows must be sorted by strictly increasing `time` (UTC ms). */
  setData(data: readonly SeriesData<T>[]): void;
  /**
   * Replaces all data from columns (typed arrays or number arrays), without an object per point: the fastest
   * way to load large datasets or computed results. Same validation as `setData`.
   */
  setColumns(columns: SeriesColumnsInput): void;
  /**
   * Realtime update: appends a newer point, replaces the point with the same time,
   * or inserts a historical correction.
   */
  update(point: SeriesData<T>): void;
  /** Copy of all data as objects (allocates one object per point; prefer `columns()` for large series). */
  data(): SeriesData<T>[];
  /**
   * Copy of all data as typed-array columns: one memory copy per field instead of one object per point,
   * so reading 1M points takes milliseconds. Safe to keep and modify; the chart is not affected.
   */
  columns(): SeriesColumns;
  /** Point at an exact time, if present. */
  dataAt(time: number): SeriesData<T> | undefined;
  /** Most recent point. */
  lastPoint(): SeriesData<T> | undefined;
  length(): number;
  applyOptions(options: SeriesOptionsInput<T>): void;
  options(): Readonly<SeriesOptions<T>>;
  /**
   * A second layer of options on top of `applyOptions`, replaced as a whole: what is set here wins, and
   * `null` (or `{}`) takes the layer off so the options set with `applyOptions` and the theme's colours come
   * back. Meant for a user's style choices (`@market-chart/ui` uses it), so the application's own options
   * stay untouched underneath. Setting the same overrides again does not redraw.
   */
  setStyleOverrides(overrides: SeriesOptionsInput<T> | null): void;
  /** The current style overrides (empty when none). */
  styleOverrides(): Readonly<SeriesOptionsInput<T>>;
  /**
   * Custom price formatter for this series (axis labels, crosshair). Kept out of `options` so options
   * stay serialisable. Pass null to go back to `priceFormat`.
   */
  setPriceFormatter(formatter: PriceFormatterFn | null): void;
  /** Adds a horizontal line at `price` on this series' scale (levels, alerts, entries). */
  createPriceLine(options: Partial<PriceLineOptions> & { price: number }): PriceLineApi;
  priceLines(): readonly PriceLineApi[];
  priceScale(): PriceScaleApi;
  /** Price → y (CSS px relative to the series' pane), or null if the scale is empty. */
  priceToCoordinate(price: number): number | null;
  coordinateToPrice(y: number): number | null;
}

export interface PriceScaleApi {
  readonly id: string;
  readonly pane: number;
  applyOptions(options: DeepPartial<PriceScaleOptions>): void;
  options(): Readonly<PriceScaleOptions>;
  /** Axis width in CSS px (0 for overlay scales). */
  width(): number;
}

export interface TimeScaleApi {
  applyOptions(options: DeepPartial<TimeScaleOptions>): void;
  options(): Readonly<TimeScaleOptions>;
  fitContent(): void;
  scrollToRealtime(): void;
  /** Restores default bar spacing and right offset. */
  reset(): void;
  /** Scrolls so `time` is centred. */
  scrollToTime(time: number): void;
  getVisibleLogicalRange(): LogicalRange | null;
  setVisibleLogicalRange(range: LogicalRange): void;
  getVisibleRange(): TimeRange | null;
  setVisibleRange(range: TimeRange): void;
  barSpacing(): number;
  rightOffset(): number;
  /** Time → x (CSS px). Interpolates/extrapolates between bars. Null without data. */
  timeToCoordinate(time: number): number | null;
  coordinateToTime(x: number): number | null;
  /** Fractional bar index at x (bar i is centred at logical i). */
  coordinateToLogical(x: number): number;
  logicalToCoordinate(logical: number): number;
  /**
   * Trading session for `sessionBreaks` and `closedShading` (see `createTradingSession`); null removes it.
   * `@market-chart/ui` passes its session (in the user's chosen time zone) here.
   */
  setSession(session: TradingSession | null): void;
  session(): TradingSession | null;
  /** Slot length of the calendar axis in ms, or null when it is off. */
  calendarStep(): number | null;
  /** Fractional bar index of a time (interpolated between bars, extrapolated beyond the data). Null without data. */
  timeToLogical(time: number): number | null;
  /** Inverse of `timeToLogical`. */
  logicalToTime(logical: number): number | null;
  width(): number;
}

export interface PaneApi {
  readonly index: number;
  /** Relative height weight (default 1). */
  stretchFactor(): number;
  setStretchFactor(factor: number): void;
  /** Height in CSS px from the last layout. */
  height(): number;
}

export interface CrosshairMoveEvent {
  /** Hovered bar time, or null when the crosshair is hidden. */
  readonly time: number | null;
  readonly logicalIndex: number | null;
  /** Pointer position in CSS px relative to the chart. */
  readonly point: Point | null;
  readonly pane: number | null;
  /** Price under the pointer on the pane's right scale. */
  readonly price: number | null;
  /** Data of each series at the hovered time. */
  readonly seriesData: ReadonlyMap<SeriesApi, SeriesData<SeriesType>>;
  /**
   * `pointer` for user input, `api` when set with `setCrosshairPosition`. Synchronisation code should only
   * forward `pointer` events to avoid feedback loops between charts.
   */
  readonly source: 'pointer' | 'api';
}

export interface VisibleRangeChangeEvent {
  readonly logical: LogicalRange;
  readonly time: TimeRange | null;
}

/** What `SeriesApi.update()` did with the point: a new last point, an overwrite, or a historical insertion. */
export type DataUpdateKind = 'appended' | 'replaced' | 'inserted';

export interface DataChangedEvent {
  readonly series: SeriesApi;
  /** `set`: `setData` / `setColumns` replaced everything; `update`: one point via `update()`. */
  readonly kind: 'set' | 'update';
  /**
   * For `kind: 'update'`: which point changed. `replaced` may be an older point (a historical correction),
   * not only the forming bar — compare `time` with the series' last time. Absent for `set`.
   */
  readonly update?: { readonly kind: DataUpdateKind; readonly time: number };
}

/** Series drawn under a context-menu point. */
export interface ContextMenuSeriesHit {
  readonly series: SeriesApi;
  /** Data point at the menu's time. */
  readonly point: SeriesData<SeriesType>;
  /** Vertical distance in CSS px from the drawn value (0 inside a candle or bar body/wick range). */
  readonly distance: number;
}

/**
 * A context-menu request (right-click, touch long-press with `interaction.touchContextMenu`, or the keyboard
 * ContextMenu key / Shift+F10). It describes what is under the point; UI packages decide what to show.
 * Call `preventDefault()` to suppress the browser's own menu (any listener does so implicitly).
 */
export interface ContextMenuEvent extends ChartPointerEvent {
  readonly clientX: number;
  readonly clientY: number;
  readonly source: 'mouse' | 'touch' | 'keyboard';
  /** Price axis side when `region` is `priceAxis`. */
  readonly side: 'left' | 'right' | null;
  /**
   * Id of the price scale on that side (`'right'` or `'left'`) when `region` is `priceAxis`: the same as
   * `side` unless `layout.priceScaleSide` swaps the scales. Always set by the chart; optional so events built by hand
   * (in tests) stay valid.
   */
  readonly priceScaleId?: string | null;
  /** Bar time and logical index under the point (null outside the data / axes without time). */
  readonly time: number | null;
  readonly logical: number | null;
  /** Price at the point on the pane's primary scale (or on the hit axis). */
  readonly price: number | null;
  /** Series whose value is drawn within a few px of the point, nearest first. */
  readonly series: readonly ContextMenuSeriesHit[];
  /** Suppresses default handling (UI layers use it to mark the menu as taken). */
  preventDefault(): void;
  readonly defaultPrevented: boolean;
}

export interface ChartEventMap {
  ready: { readonly chart: ChartApi };
  /** A context menu was requested (see `ContextMenuEvent`). */
  contextMenu: ContextMenuEvent;
  /** `setLocale` / `localization.locale` changed. */
  localeChange: { readonly locale: string };
  /** `setDirection` / `localization.direction` changed. */
  directionChange: { readonly direction: 'ltr' | 'rtl' };
  resize: Size;
  crosshairMove: CrosshairMoveEvent;
  click: CrosshairMoveEvent;
  visibleRangeChange: VisibleRangeChangeEvent;
  priceScaleChange: { readonly pane: number; readonly priceScaleId: string };
  /** A pane separator was dragged. Heights are CSS px per pane. */
  paneResize: { readonly heights: readonly number[] };
  seriesAdded: { readonly series: SeriesApi };
  seriesRemoved: { readonly seriesId: string };
  dataChanged: DataChangedEvent;
  optionsChanged: { readonly options: Readonly<ChartOptions> };
  themeChanged: { readonly theme: ChartTheme };
  pluginInstalled: { readonly id: string };
  pluginRemoved: { readonly id: string };
  /** Errors caught in listeners, plugins or layers. */
  error: { readonly error: unknown; readonly source: string };
  destroy: { readonly chart: ChartApi };
}

export type ChartEventName = keyof ChartEventMap;

export interface ChartApi {
  readonly id: string;
  addSeries<T extends SeriesType>(type: T, options?: SeriesOptionsInput<T>): SeriesApi<T>;
  /** Adds a plugin-defined chart type rendered by `view.paint`. */
  addCustomSeries(
    view: CustomSeriesView,
    options?: SeriesOptionsInput<'custom'>,
  ): SeriesApi<'custom'>;
  removeSeries(series: SeriesApi): void;
  /** Every series, in the order they were added. */
  series(): readonly SeriesApi[];
  /** The series of a pane in draw order: the first is drawn first (at the back), the last on top. */
  paneSeries(pane: number): readonly SeriesApi[];
  /**
   * Moves a series to place `index` of its pane's draw order (0: at the back; clamped to the pane), for
   * "bring forward" and "send back". `series()` keeps the order the series were added in.
   */
  moveSeries(series: SeriesApi, index: number): void;
  applyOptions(options: ChartOptionsInput): void;
  /** The options in effect: the application's, with any style overrides on top. */
  options(): Readonly<ChartOptions>;
  setTheme(theme: ThemeInput): void;
  /** The theme in effect, with any colour overrides on top. */
  theme(): ChartTheme;
  /**
   * Puts the user's look on top of the application's options: canvas colours, grid, crosshair lines, text
   * size, pane separators, a gradient background, a border, a watermark and margins (`ChartStyleOverrides`).
   * `applyOptions` and `setTheme` keep working underneath, and `null` takes the overrides away again. Only
   * those settings are accepted (anything else throws, and the chart stays as it was); setting the same
   * overrides again does nothing.
   */
  setStyleOverrides(overrides: ChartStyleOverrides | null): void;
  styleOverrides(): Readonly<ChartStyleOverrides>;
  /**
   * Locale for axis dates and (with `localization.localizeNumbers`) numbers. Re-labels the axes without
   * recreating the chart; UI translations live in `@market-chart/i18n`.
   */
  setLocale(locale: string): void;
  getLocale(): string;
  /** Direction of canvas text and of the chart element (`dir` attribute). */
  setDirection(direction: 'ltr' | 'rtl'): void;
  getDirection(): 'ltr' | 'rtl';
  setFormatters(formatters: ChartFormatters): void;
  timeScale(): TimeScaleApi;
  /** Price scale `id` (default `'right'`) of pane `pane` (default 0). Overlay scales are created on demand. */
  priceScale(id?: string, pane?: number): PriceScaleApi;
  panes(): readonly PaneApi[];
  /** Shows all data. Shortcut for `timeScale().fitContent()`. */
  fitContent(): void;
  /** Sets an explicit size (CSS px). Disables `autoSize`. */
  resize(width: number, height: number): void;
  size(): Size;
  on<K extends ChartEventName>(
    event: K,
    listener: (payload: ChartEventMap[K]) => void,
  ): Unsubscribe;
  off<K extends ChartEventName>(event: K, listener: (payload: ChartEventMap[K]) => void): void;
  /** Installs a plugin. Throws if the id is taken or a dependency is missing. */
  use(plugin: ChartPlugin): void;
  removePlugin(id: string): void;
  hasPlugin(id: string): boolean;
  /**
   * Shows the crosshair at the bar nearest to `time` in `pane` (default 0). With a `price`, the horizontal
   * line is drawn at that price on the pane's main scale; without one only the vertical line is shown.
   * Emits `crosshairMove` with `source: 'api'`. Intended for synchronising several charts.
   */
  setCrosshairPosition(time: number, price?: number | null, pane?: number): void;
  /** Hides the crosshair. */
  clearCrosshair(): void;
  /**
   * Locks the vertical crosshair line at the bar nearest to `time`: it stays there while the pointer moves
   * (the horizontal line still follows the pointer) and after it leaves. `null` unlocks it.
   * `crosshairMove` events then give the locked bar's time and data.
   */
  lockCrosshairTime(time: number | null): void;
  /** The time the vertical crosshair line is locked at, or null. */
  lockedCrosshairTime(): number | null;
  /** Renders pending changes synchronously. */
  render(): void;
  /** Composites all layers into a new canvas. */
  takeScreenshot(): HTMLCanvasElement;
  /** The element that hosts the chart's canvases. */
  element(): HTMLElement;
  readonly destroyed: boolean;
  destroy(): void;
}
