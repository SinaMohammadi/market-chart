import type { CalendarSystem } from '../time/calendar.js';
import type { DateFormat, HourCycle } from '../time/time-format.js';
import type { PriceScaleOptions, ScaleMargins } from '../scales/price-scale.js';
import { defaultPriceScaleOptions } from '../scales/price-scale.js';
import type { TimeScaleOptions } from '../scales/time-scale.js';
import { defaultTimeScaleOptions } from '../scales/time-scale.js';
import type { ChartTheme, ThemeInput } from '../theme/themes.js';
import type { TimeZone } from '../time/zoned-clock.js';
import type { DeepPartial } from '../utils/merge.js';

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export interface GridLineOptions {
  visible: boolean;
  /** `null` uses the theme colour. */
  color: string | null;
  style: LineStyle;
}

export interface CrosshairLineOptions {
  visible: boolean;
  labelVisible: boolean;
  /** `null` uses the theme colour. */
  color: string | null;
  width: number;
  style: LineStyle;
}

/** `normal`: follows the pointer. `magnet`: snaps horizontally to the hovered bar's close. */
export type CrosshairMode = 'normal' | 'magnet' | 'hidden';

/** A background running from one colour at the top to another at the bottom. */
export interface BackgroundGradient {
  readonly top: string;
  readonly bottom: string;
}

/** A line around the whole chart (axes included). */
export interface ChartBorderOptions {
  visible: boolean;
  /** Null: the theme's `borderColor`. */
  color: string | null;
  /** CSS px, 1 to 10. */
  width: number;
}

/** Large faint text behind the first pane's series, such as the symbol and interval. */
export interface WatermarkOptions {
  visible: boolean;
  /** One line per line break (`\n`), at most three; each line is cleaned with `safeText`. */
  text: string;
  /** Null: the theme's text colour, faint. */
  color: string | null;
  /** CSS px, 8 to 200. */
  fontSize: number;
  horzAlign: 'start' | 'center' | 'end';
  vertAlign: 'top' | 'center' | 'bottom';
}

export interface KineticScrollOptions {
  /** Keep scrolling after a mouse drag is released with momentum. */
  mouse: boolean;
  /** Keep scrolling after a touch swipe is released with momentum. */
  touch: boolean;
}

export interface InteractionOptions {
  /** Drag the pane to scroll. */
  dragScroll: boolean;
  /** Mouse wheel / trackpad zoom. */
  wheelZoom: boolean;
  /** Horizontal wheel / shift+wheel scroll. */
  wheelScroll: boolean;
  /** Two-finger pinch zoom on touch devices. */
  pinchZoom: boolean;
  /** Drag the price/time axes to scale them. */
  axisDragScale: boolean;
  /** Double-click an axis to reset it. */
  axisDoubleClickReset: boolean;
  kineticScroll: KineticScrollOptions;
  /** Long-press on touch devices shows a crosshair that follows the finger; a tap hides it. */
  touchCrosshair: boolean;
  /**
   * A touch long-press emits `contextMenu` (instead of showing the crosshair). Enable it when a context menu
   * UI is attached; right-click and the keyboard ContextMenu key always emit it.
   */
  touchContextMenu: boolean;
  /** Arrow keys, +/−, Home/End and Escape when the chart has focus. */
  keyboard: boolean;
  /** Drag the separator between panes to resize them. */
  paneResize: boolean;
}

/** Where the main price scale is drawn (see `layout.priceScaleSide`). */
export type PriceScaleSide = 'right' | 'left' | 'both';

export interface ChartOptions {
  theme: ThemeInput;
  /** Follow the container size with a ResizeObserver. When false, `width`/`height` are used. */
  autoSize: boolean;
  width: number;
  height: number;
  layout: {
    fontFamily: string;
    fontSize: number;
    /** A vertical gradient drawn instead of the theme's background; null (default) for one colour. */
    backgroundGradient: BackgroundGradient | null;
    /** A line around the chart; off by default. */
    border: ChartBorderOptions;
    /**
     * Side of the main price scale (id `'right'`). `'left'` swaps the two price scales: the `'right'` scale
     * and its labels are drawn at the left edge and the `'left'` scale at the right edge. `'both'` draws the
     * main scale and its labels at both edges (a pane with series on the `'left'` scale keeps that scale on the
     * left). Default `'right'`.
     */
    priceScaleSide: PriceScaleSide;
  };
  watermark: WatermarkOptions;
  grid: {
    vertLines: GridLineOptions;
    horzLines: GridLineOptions;
  };
  crosshair: {
    mode: CrosshairMode;
    vertLine: CrosshairLineOptions;
    horzLine: CrosshairLineOptions;
  };
  timeScale: TimeScaleOptions;
  /** Options for every pane's right price scale. Overlay scales are configured per id. */
  rightPriceScale: PriceScaleOptions;
  /**
   * Options for every pane's left price scale (id `'left'`). The left axis column is shown only while
   * at least one series uses `priceScaleId: 'left'` and `visible` is true.
   */
  leftPriceScale: PriceScaleOptions;
  localization: {
    /** BCP 47 locale for dates and, with `localizeNumbers`, numbers on the axes. */
    locale: string;
    timeZone: TimeZone;
    /**
     * Text direction of canvas text (titles, drawing text) and of the chart element. The time axis always
     * runs from past (left) to future (right), as on financial platforms in RTL languages.
     */
    direction: 'ltr' | 'rtl';
    /** Use the locale's digits and decimal/group separators for prices and dates (e.g. Persian digits). */
    localizeNumbers: boolean;
    /**
     * Calendar of the time axis and crosshair dates: `gregory` (default, also for languages whose own default
     * differs), `persian` (Solar Hijri), `islamic-umalqura` or `islamic-civil` (Hijri). Year and month ticks
     * follow the calendar's boundaries.
     */
    calendar: CalendarSystem;
    /** Clock of the time axis and crosshair: `'h23'` (default, 00:00–23:59) or `'h12'` (with AM/PM). */
    hourCycle: HourCycle;
    /**
     * Date in the crosshair label: `'default'` (weekday, day, month and year in the locale's words),
     * `'text'` (the same without the weekday), `'ymd'` (2024-01-31), `'dmy'` (31/01/2024) or `'mdy'`
     * (01/31/2024). Numbers and months follow `calendar`.
     */
    dateFormat: DateFormat;
  };
  interaction: InteractionOptions;
  panes: {
    separatorHeight: number;
    /** Minimum pane height in CSS px when resizing by drag. */
    minHeight: number;
  };
  /** Accessible name of the interactive surface. */
  ariaLabel: string;
}

export type ChartOptionsInput = DeepPartial<ChartOptions>;

export const defaultChartOptions: ChartOptions = {
  theme: 'dark',
  autoSize: true,
  width: 0,
  height: 0,
  layout: {
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
    fontSize: 12,
    backgroundGradient: null,
    border: { visible: false, color: null, width: 1 },
    priceScaleSide: 'right',
  },
  watermark: {
    visible: false,
    text: '',
    color: null,
    fontSize: 48,
    horzAlign: 'center',
    vertAlign: 'center',
  },
  grid: {
    vertLines: { visible: true, color: null, style: 'solid' },
    horzLines: { visible: true, color: null, style: 'solid' },
  },
  crosshair: {
    mode: 'normal',
    vertLine: { visible: true, labelVisible: true, color: null, width: 1, style: 'dashed' },
    horzLine: { visible: true, labelVisible: true, color: null, width: 1, style: 'dashed' },
  },
  timeScale: defaultTimeScaleOptions,
  rightPriceScale: defaultPriceScaleOptions,
  leftPriceScale: defaultPriceScaleOptions,
  localization: {
    locale: 'en-US',
    timeZone: 'UTC',
    direction: 'ltr',
    localizeNumbers: false,
    calendar: 'gregory',
    hourCycle: 'h23',
    dateFormat: 'default',
  },
  interaction: {
    dragScroll: true,
    wheelZoom: true,
    wheelScroll: true,
    pinchZoom: true,
    axisDragScale: true,
    axisDoubleClickReset: true,
    kineticScroll: { mouse: false, touch: true },
    touchCrosshair: true,
    touchContextMenu: false,
    keyboard: true,
    paneResize: true,
  },
  panes: {
    separatorHeight: 1,
    minHeight: 30,
  },
  ariaLabel: 'Financial chart',
};

/**
 * Non-serialisable hooks (functions). Kept apart from `ChartOptions` so persisted or imported
 * configuration can never carry executable code.
 */
export interface ChartFormatters {
  /** Formats the crosshair time label. Receives UTC ms. */
  time?: (time: number) => string;
}

/** Theme colours of the canvas (not of series) that style overrides may set. */
export const CANVAS_THEME_KEYS = [
  'background',
  'textColor',
  'gridColor',
  'borderColor',
  'crosshairColor',
  'crosshairLabelBackground',
  'crosshairLabelText',
  'paneSeparatorColor',
] as const;
export type CanvasThemeKey = (typeof CANVAS_THEME_KEYS)[number];

/**
 * The look and display settings of the chart on top of the application's options
 * (`ChartApi.setStyleOverrides`): canvas colours, grid, crosshair lines, text size, pane separators,
 * background, border, watermark, margins, the side of the price scale, the time zone, clock and date format,
 * the calendar axis, session breaks and closed-time shading. Anything left out keeps the application's option
 * or follows the theme.
 */
export interface ChartStyleOverrides {
  readonly theme?: Partial<Pick<ChartTheme, CanvasThemeKey>>;
  readonly layout?: {
    readonly fontSize?: number;
    readonly backgroundGradient?: BackgroundGradient | null;
    readonly border?: Partial<ChartBorderOptions>;
    readonly priceScaleSide?: PriceScaleSide;
  };
  readonly grid?: {
    readonly vertLines?: Partial<GridLineOptions>;
    readonly horzLines?: Partial<GridLineOptions>;
  };
  readonly crosshair?: {
    readonly vertLine?: Partial<CrosshairLineOptions>;
    readonly horzLine?: Partial<CrosshairLineOptions>;
  };
  readonly panes?: { readonly separatorHeight?: number };
  readonly watermark?: Partial<WatermarkOptions>;
  readonly rightPriceScale?: {
    readonly scaleMargins?: Partial<ScaleMargins>;
    readonly visible?: boolean;
  };
  readonly leftPriceScale?: {
    readonly scaleMargins?: Partial<ScaleMargins>;
    readonly visible?: boolean;
  };
  readonly timeScale?: {
    readonly rightOffset?: number;
    readonly calendar?: boolean;
    readonly sessionBreaks?: boolean;
    readonly closedShading?: boolean;
  };
  readonly localization?: {
    readonly timeZone?: TimeZone;
    readonly hourCycle?: HourCycle;
    readonly dateFormat?: DateFormat;
  };
}
