import { CALENDAR_SYSTEMS } from '@market-chart/core';
import type { CalendarSystem, SessionTimeZoneChoice } from '@market-chart/core';
import { EventEmitter } from '@market-chart/core';
import type { Unsubscribe } from '@market-chart/core';
import {
  PersistenceError,
  StorageConflictError,
  createMemoryStorage,
  parseJson,
} from '@market-chart/persistence';
import type { StateProvider, StorageAdapter } from '@market-chart/persistence';
import {
  DEFAULT_SERIES_STYLE,
  cleanRecentColors,
  mergeSeriesStyle,
  validateSeriesStyle,
} from './style-preferences.js';
import { cleanCanvasStyle, cleanColorPresets } from './canvas-preferences.js';
import type { CanvasStyle, ColorPreset } from './canvas-preferences.js';
import { cleanLegendMode, cleanLegendStyle } from './legend-preferences.js';
import type { LegendMode, LegendStyle } from './legend-preferences.js';
import { cleanScaleSettings } from './scale-preferences.js';
import type { ScaleSettings } from './scale-preferences.js';
import type { SeriesStylePatch, SeriesStylePreferences } from './style-preferences.js';
import type { HeaderSection } from './types.js';
import { safeText } from './util.js';

export const UI_PREFERENCES_VERSION = 5;

/** A user's placement of one action (only what differs from the action's defaults). */
export interface ActionPlacement {
  readonly visible?: boolean;
  readonly location?: 'header' | 'sidebar';
  readonly section?: HeaderSection;
  readonly group?: string;
  readonly order?: number;
}

export type Density = 'compact' | 'comfortable';
export type SidebarPosition = 'start' | 'end';
export type SidebarMode = 'expanded' | 'collapsed' | 'floating' | 'hidden';

/** Values the chart legend can show. */
export type LegendField =
  | 'date'
  | 'time'
  | 'timestamp'
  | 'open'
  | 'high'
  | 'low'
  | 'close'
  | 'change'
  | 'volume'
  | 'indicators';

export const LEGEND_FIELDS: readonly LegendField[] = [
  'date',
  'time',
  'timestamp',
  'open',
  'high',
  'low',
  'close',
  'change',
  'volume',
  'indicators',
];

export interface LegendPreferences {
  readonly visible: boolean;
  readonly fields: Readonly<Record<LegendField, boolean>>;
  /** Values all the time, or only while the crosshair is on a bar (version 5; default `'always'`). */
  readonly mode: LegendMode;
  /** The user's legend colours (version 5); keys not set keep the interface's look. */
  readonly style: LegendStyle;
}

/** Price markers drawn on the chart through the engine's price-line API. */
export type MarkerField =
  'highLow' | 'previousClose' | 'lastPriceLine' | 'lastValueLabel' | 'indicatorLabels';

export const MARKER_FIELDS: readonly MarkerField[] = [
  'highLow',
  'previousClose',
  'lastPriceLine',
  'lastValueLabel',
  'indicatorLabels',
];

/**
 * `highLow`: lines and axis labels at the highest high and lowest low of the visible bars. `previousClose`: a
 * line at the previous bar's close. The other three switch the main series' last-price line and axis label and
 * the indicators' axis labels.
 */
export type MarkerPreferences = Readonly<Record<MarkerField, boolean>>;

const DEFAULT_MARKERS: MarkerPreferences = {
  highLow: false,
  previousClose: false,
  lastPriceLine: true,
  lastValueLabel: true,
  indicatorLabels: true,
};

/** How users pick a symbol (see the `symbolSearch()` feature). */
export type SymbolSelectorMode = 'dropdown' | 'modal' | 'both' | 'custom' | 'none';

export const SYMBOL_SELECTOR_MODES: readonly SymbolSelectorMode[] = [
  'dropdown',
  'modal',
  'both',
  'custom',
  'none',
];

export interface SymbolPreferences {
  /** null: the application's default mode. */
  readonly mode: SymbolSelectorMode | null;
  readonly favorites: readonly string[];
  /** Most recent first. */
  readonly recent: readonly string[];
}

/** Price actions and order entry (`priceActions()` and `orderTicket()` features). */
export interface TradePreferences {
  /** Ask before an order is sent. Only honoured when the application allows skipping confirmation. */
  readonly confirmOrders: boolean;
  /** The "+" button next to the crosshair price label. */
  readonly axisButton: boolean;
}

/** Most favourites and recent symbols kept. */
export const MAX_FAVORITE_SYMBOLS = 200;
export const MAX_RECENT_SYMBOLS = 50;
/** Largest stored size of one extension's preferences (JSON characters). */
export const MAX_EXTENSION_PREFERENCES_SIZE = 16_384;
/** Largest stored size of the drawing-tool preferences (JSON characters). */
export const MAX_DRAWING_TOOL_PREFERENCES_SIZE = 524_288;

const DEFAULT_SYMBOLS: SymbolPreferences = { mode: null, favorites: [], recent: [] };
const DEFAULT_TRADE: TradePreferences = { confirmOrders: true, axisButton: true };

const DEFAULT_LEGEND: LegendPreferences = {
  visible: true,
  mode: 'always',
  style: {},
  fields: {
    date: true,
    time: true,
    timestamp: false,
    open: true,
    high: true,
    low: true,
    close: true,
    change: true,
    volume: true,
    indicators: true,
  },
};

/** Interface preferences: language, direction, toolbars, action placement, context menu, shortcuts. */
/** What the user changed in the context menus. */
export interface ContextMenuPreferences {
  /** Actions hidden from every context menu. */
  readonly hidden: readonly string[];
  /** Actions hidden from one target's menu only, by target kind. */
  readonly hiddenIn: Readonly<Record<string, readonly string[]>>;
  /** The order the user chose for a target's menu (action ids); targets not listed keep the default. */
  readonly order: Readonly<Record<string, readonly string[]>>;
}

export interface UiPreferences {
  readonly version: number;
  readonly revision: number;
  readonly savedAt: number;
  /** Language code, or null for the application default. */
  readonly locale: string | null;
  readonly direction: 'auto' | 'ltr' | 'rtl';
  readonly numerals: 'native' | 'latn';
  /** Locale digits on the chart axes. */
  readonly localDigits: boolean;
  /**
   * Time zone of trading sessions (when days start for VWAP, pivots and profiles): the exchange's, the
   * chart's, this computer's or the application's (see `ChartUiOptions.applicationTimeZone`).
   */
  readonly sessionTimeZone: SessionTimeZoneChoice;
  /** Calendar of the time axis and dates: Gregorian, Solar Hijri or Hijri (`localization.calendar`). */
  readonly calendar: CalendarSystem;
  readonly theme: string | null;
  readonly density: Density;
  readonly header: { readonly visible: boolean };
  /** `start`/`end` of the reading direction: left/right in LTR, right/left in RTL. */
  readonly sidebar: { readonly position: SidebarPosition; readonly mode: SidebarMode };
  readonly actions: Readonly<Record<string, ActionPlacement>>;
  readonly contextMenu: ContextMenuPreferences;
  /** Custom shortcuts (`null` removes the default one). */
  readonly shortcuts: Readonly<Record<string, string | null>>;
  /** Legend over the chart: hovered bar's date, time, timestamp, OHLC, change, volume and indicator values. */
  readonly legend: LegendPreferences;
  readonly markers: MarkerPreferences;
  /** Symbol selector mode, favourite and recent symbols (version 3). */
  readonly symbols: SymbolPreferences;
  /** Price actions and order confirmation (version 3). */
  readonly trade: TradePreferences;
  /**
   * Preferences of other packages by namespace (e.g. `trading` for `@market-chart/trading`). Each namespace is
   * plain JSON, validated by the package that owns it and bounded in size (version 3).
   */
  readonly extensions: Readonly<Record<string, unknown>>;
  /**
   * Favourite drawing tools, default styles and style templates (`DrawingManager.toolPreferences()`), or
   * null before any were saved. Plain JSON, validated by the drawing manager that loads it (version 4).
   */
  readonly drawingTools: unknown;
  /**
   * The user's style of the main series per chart type, its last-price line and label, and the price source
   * of line-like charts (version 5). Keys not set keep the application's own series options.
   */
  readonly seriesStyle: SeriesStylePreferences;
  /** Colours picked lately, newest first (offered by every colour field; version 5). */
  readonly recentColors: readonly string[];
  /**
   * The user's look of the chart canvas: background, grid, crosshair, text, separators, border, watermark and
   * margins (version 5). Keys not set keep the application's options and the theme's colours.
   */
  readonly canvas: CanvasStyle;
  /** Saved colour presets (a theme and a canvas style each), this chart's own (version 5). */
  readonly colorPresets: readonly ColorPreset[];
  /**
   * The price scale and time axis: scale mode, direction and side, crosshair labels, time zone, clock, date
   * format, closed time, session breaks and shading (version 5). Keys not set keep the application's options.
   */
  readonly scales: ScaleSettings;
  /**
   * Whether the user changed these settings. A store with a `parent` (the defaults for new charts) shows the
   * parent's values while this is false (version 5; older stored preferences count as the user's own).
   */
  readonly ownSettings: boolean;
}

export type UiPreferencesPatch = Partial<
  Omit<
    UiPreferences,
    | 'version'
    | 'revision'
    | 'savedAt'
    | 'header'
    | 'sidebar'
    | 'contextMenu'
    | 'legend'
    | 'markers'
    | 'symbols'
    | 'trade'
    | 'extensions'
    | 'seriesStyle'
  >
> & {
  readonly header?: Partial<UiPreferences['header']>;
  readonly sidebar?: Partial<UiPreferences['sidebar']>;
  readonly contextMenu?: Partial<UiPreferences['contextMenu']>;
  readonly legend?: {
    readonly visible?: boolean;
    readonly fields?: Partial<Record<LegendField, boolean>>;
    readonly mode?: LegendMode;
    /** Replaces the whole legend style; bad values are dropped. */
    readonly style?: LegendStyle;
  };
  readonly markers?: Partial<MarkerPreferences>;
  readonly symbols?: Partial<SymbolPreferences>;
  readonly trade?: Partial<TradePreferences>;
  /** Merged by namespace; an `undefined` value removes that namespace. */
  readonly extensions?: Readonly<Record<string, unknown>>;
  /** Merged by part; colours and other values are checked, and bad ones dropped. */
  readonly seriesStyle?: SeriesStylePatch;
  /** Replaces the whole canvas style; colours and other values are checked, and bad ones dropped. */
  readonly canvas?: CanvasStyle;
  /** Replaces the saved presets; bad ones are dropped. */
  readonly colorPresets?: readonly ColorPreset[];
  /** Replaces the whole scale settings; bad values are dropped. */
  readonly scales?: ScaleSettings;
};

export function defaultUiPreferences(overrides: UiPreferencesPatch = {}): UiPreferences {
  return mergePreferences(
    {
      version: UI_PREFERENCES_VERSION,
      revision: 0,
      savedAt: 0,
      locale: null,
      direction: 'auto',
      numerals: 'native',
      localDigits: false,
      sessionTimeZone: 'exchange',
      calendar: 'gregory',
      theme: null,
      density: 'comfortable',
      header: { visible: true },
      sidebar: { position: 'start', mode: 'expanded' },
      actions: {},
      contextMenu: { hidden: [], hiddenIn: {}, order: {} },
      shortcuts: {},
      legend: DEFAULT_LEGEND,
      markers: DEFAULT_MARKERS,
      symbols: DEFAULT_SYMBOLS,
      trade: DEFAULT_TRADE,
      extensions: {},
      drawingTools: null,
      seriesStyle: DEFAULT_SERIES_STYLE,
      recentColors: [],
      canvas: {},
      colorPresets: [],
      scales: {},
      ownSettings: false,
    },
    overrides,
  );
}

export function mergePreferences(base: UiPreferences, patch: UiPreferencesPatch): UiPreferences {
  return {
    ...base,
    ...patch,
    header: { ...base.header, ...patch.header },
    sidebar: { ...base.sidebar, ...patch.sidebar },
    contextMenu: { ...base.contextMenu, ...patch.contextMenu },
    actions: patch.actions ?? base.actions,
    shortcuts: patch.shortcuts ?? base.shortcuts,
    legend: {
      visible: patch.legend?.visible ?? base.legend.visible,
      fields: { ...base.legend.fields, ...patch.legend?.fields },
      mode: patch.legend?.mode ? cleanLegendMode(patch.legend.mode) : base.legend.mode,
      style: patch.legend?.style ? cleanLegendStyle(patch.legend.style) : base.legend.style,
    },
    markers: { ...base.markers, ...patch.markers },
    symbols: { ...base.symbols, ...patch.symbols },
    trade: { ...base.trade, ...patch.trade },
    extensions: mergeExtensions(base.extensions, patch.extensions),
    seriesStyle: mergeSeriesStyle(base.seriesStyle, patch.seriesStyle),
    recentColors: patch.recentColors ? cleanRecentColors(patch.recentColors) : base.recentColors,
    canvas: patch.canvas ? cleanCanvasStyle(patch.canvas) : base.canvas,
    colorPresets: patch.colorPresets ? cleanColorPresets(patch.colorPresets) : base.colorPresets,
    scales: patch.scales ? cleanScaleSettings(patch.scales) : base.scales,
  } as UiPreferences;
}

function mergeExtensions(
  base: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>> | undefined,
): Readonly<Record<string, unknown>> {
  if (!patch) return base;
  const merged: Record<string, unknown> = { ...base, ...patch };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}

const ID = /^[A-Za-z0-9_.:-]{1,120}$/;
/** Most action placements, shortcuts and hidden menu entries kept from stored preferences. */
export const MAX_PREFERENCE_ENTRIES = 500;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** At most this many targets with their own hidden entries or order. */
export const MAX_MENU_TARGETS = 32;
/** At most this many entries per target. */
export const MAX_MENU_ENTRIES = 200;
const TARGET_KIND = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

/** Ids per context-menu target (`chart`, `priceAxis`, `legend`…), each list cleaned on its own. */
function cleanTargetLists(input: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [kind, list] of Object.entries(input as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_MENU_TARGETS) break;
    if (!TARGET_KIND.test(kind) || !Array.isArray(list)) continue;
    const ids = [
      ...new Set(list.filter((id): id is string => typeof id === 'string' && ID.test(id))),
    ].slice(0, MAX_MENU_ENTRIES);
    if (ids.length) out[kind] = ids;
  }
  return out;
}

/**
 * Most characters in a preferences file: an import or stored copy that is longer is refused before it is read.
 * Preferences with every list full stay well below it, so an export always imports again.
 */
export const MAX_UI_PREFERENCES_SIZE = 4 * 1024 * 1024;
const MAX_JSON_DEPTH = 32;
const MAX_JSON_STRING = 200_000;
const MAX_JSON_ITEMS = 200_000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DROP: unique symbol = Symbol('drop');

/**
 * Plain JSON out of untrusted data, value by value: a string or list that is too long, a value nested too deeply
 * and a number that is not finite are dropped on their own, so one bad value never costs the whole file. Values
 * no JSON file can hold (functions, class instances) are a programming error and still throw.
 */
function cleanJson(value: unknown, path: string, depth: number): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (depth > MAX_JSON_DEPTH) return DROP;
  if (typeof value === 'number') return Number.isFinite(value) ? value : DROP;
  if (typeof value === 'string') return value.length > MAX_JSON_STRING ? DROP : value;
  if (Array.isArray(value)) {
    if (value.length > MAX_JSON_ITEMS) return DROP;
    const out: unknown[] = [];
    for (const [i, item] of value.entries()) {
      const clean = cleanJson(item, `${path}[${i}]`, depth + 1);
      if (clean !== DROP && clean !== undefined) out.push(clean);
    }
    return out;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null)
      throw new PersistenceError(`${path} must be a plain object`);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.has(key)) continue;
      const clean = cleanJson((value as Record<string, unknown>)[key], `${path}.${key}`, depth + 1);
      if (clean !== DROP && clean !== undefined) out[key] = clean;
    }
    return out;
  }
  if (value === undefined) return undefined;
  throw new PersistenceError(`${path} has unsupported type ${typeof value}`);
}

/** Version N → N + 1 steps; version 0 is how preferences looked before versioning (flat `hidden` list). */
const MIGRATIONS: Record<number, (input: Record<string, unknown>) => Record<string, unknown>> = {
  0: (p) => ({
    ...p,
    version: 1,
    contextMenu: { hidden: Array.isArray(p['hiddenMenuActions']) ? p['hiddenMenuActions'] : [] },
  }),
  // Version 2 added the legend and price markers; older preferences get the defaults.
  1: (p) => ({ ...p, version: 2, legend: DEFAULT_LEGEND, markers: DEFAULT_MARKERS }),
  // Version 3 added symbol, trade and extension preferences; older preferences get the defaults.
  2: (p) => ({ ...p, version: 3, symbols: DEFAULT_SYMBOLS, trade: DEFAULT_TRADE, extensions: {} }),
  // Version 4 added the drawing-tool preferences; older preferences have none.
  3: (p) => ({ ...p, version: 4, drawingTools: null }),
  // Version 5 marks whether the settings are the user's own; before parents existed, stored ones always were.
  4: (p) => ({ ...p, version: 5, ownSettings: true }),
};

/**
 * Validates untrusted preferences (storage, imports, workspaces): plain data only (via the persistence
 * package's sanitiser), migrated to the current version, unknown or invalid entries dropped, defaults filled in.
 */
export function validateUiPreferences(input: unknown): UiPreferences {
  let p = cleanJson(input, '$', 0) as Record<string, unknown>;
  if (!p || typeof p !== 'object' || Array.isArray(p))
    throw new PersistenceError('preferences must be an object');
  let version = typeof p['version'] === 'number' ? p['version'] : 0;
  if (!Number.isInteger(version) || version < 0)
    throw new PersistenceError('preferences have an invalid version');
  if (version > UI_PREFERENCES_VERSION) {
    throw new PersistenceError(
      `preferences version ${version} is newer than supported (${UI_PREFERENCES_VERSION})`,
    );
  }
  while (version < UI_PREFERENCES_VERSION) {
    p = MIGRATIONS[version]!(p);
    version = p['version'] as number;
  }
  const d = defaultUiPreferences();
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const header = obj(p['header']);
  const sidebar = obj(p['sidebar']);
  const actions: Record<string, ActionPlacement> = {};
  // Bounded: a tampered store must not create thousands of entries the UI then walks on every render.
  for (const [id, raw] of Object.entries(obj(p['actions'])).slice(0, MAX_PREFERENCE_ENTRIES)) {
    if (!ID.test(id)) continue;
    const a = obj(raw);
    const placement: { -readonly [K in keyof ActionPlacement]: ActionPlacement[K] } = {};
    if (typeof a['visible'] === 'boolean') placement.visible = a['visible'];
    if (a['location'] === 'header' || a['location'] === 'sidebar')
      placement.location = a['location'];
    if (a['section'] === 'left' || a['section'] === 'center' || a['section'] === 'right')
      placement.section = a['section'];
    if (typeof a['group'] === 'string' && ID.test(a['group'])) placement.group = a['group'];
    if (typeof a['order'] === 'number' && Number.isFinite(a['order'])) placement.order = a['order'];
    actions[id] = placement;
  }
  const shortcuts: Record<string, string | null> = {};
  for (const [id, value] of Object.entries(obj(p['shortcuts'])).slice(0, MAX_PREFERENCE_ENTRIES)) {
    if (ID.test(id) && (value === null || (typeof value === 'string' && value.length <= 40)))
      shortcuts[id] = value as string | null;
  }
  const hidden = Array.isArray(obj(p['contextMenu'])['hidden'])
    ? (obj(p['contextMenu'])['hidden'] as unknown[]).filter(
        (id): id is string => typeof id === 'string' && ID.test(id),
      )
    : [];
  const legend = obj(p['legend']);
  const legendFields = obj(legend['fields']);
  const fields = { ...d.legend.fields };
  for (const field of LEGEND_FIELDS)
    if (typeof legendFields[field] === 'boolean') fields[field] = legendFields[field];
  const markersIn = obj(p['markers']);
  const markers = { ...d.markers };
  for (const field of MARKER_FIELDS)
    if (typeof markersIn[field] === 'boolean') markers[field] = markersIn[field];
  const symbolsIn = obj(p['symbols']);
  const symbolList = (v: unknown, max: number): string[] =>
    Array.isArray(v) ? [...new Set(v.filter(isStoredSymbol))].slice(0, max) : [];
  const tradeIn = obj(p['trade']);
  const extensions: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj(p['extensions'])).slice(0, 50)) {
    if (!ID.test(key) || value === undefined) continue;
    // Plain JSON already (sanitised above); bounded so one package cannot bloat everyone's preferences.
    if (JSON.stringify(value).length <= MAX_EXTENSION_PREFERENCES_SIZE) extensions[key] = value;
  }
  const toolsIn = p['drawingTools'];
  const drawingTools =
    toolsIn &&
    typeof toolsIn === 'object' &&
    !Array.isArray(toolsIn) &&
    JSON.stringify(toolsIn).length <= MAX_DRAWING_TOOL_PREFERENCES_SIZE
      ? toolsIn
      : null;
  const revision = p['revision'];
  return {
    version: UI_PREFERENCES_VERSION,
    revision:
      typeof revision === 'number' && Number.isInteger(revision) && revision >= 0 ? revision : 0,
    savedAt: typeof p['savedAt'] === 'number' ? p['savedAt'] : 0,
    locale:
      typeof p['locale'] === 'string' &&
      p['locale'].length <= 35 &&
      /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(p['locale'])
        ? p['locale']
        : null,
    direction: oneOf(p['direction'], ['auto', 'ltr', 'rtl'] as const, d.direction),
    numerals: oneOf(p['numerals'], ['native', 'latn'] as const, d.numerals),
    localDigits: typeof p['localDigits'] === 'boolean' ? p['localDigits'] : d.localDigits,
    calendar: oneOf(p['calendar'], CALENDAR_SYSTEMS, d.calendar),
    sessionTimeZone: oneOf(
      p['sessionTimeZone'],
      ['exchange', 'chart', 'local', 'application'] as const,
      d.sessionTimeZone,
    ),
    theme: typeof p['theme'] === 'string' && p['theme'].length <= 40 ? p['theme'] : null,
    density: oneOf(p['density'], ['compact', 'comfortable'] as const, d.density),
    header: { visible: typeof header['visible'] === 'boolean' ? header['visible'] : true },
    sidebar: {
      position: oneOf(sidebar['position'], ['start', 'end'] as const, d.sidebar.position),
      mode: oneOf(
        sidebar['mode'],
        ['expanded', 'collapsed', 'floating', 'hidden'] as const,
        d.sidebar.mode,
      ),
    },
    actions,
    contextMenu: {
      hidden: [...new Set(hidden)].slice(0, MAX_PREFERENCE_ENTRIES),
      hiddenIn: cleanTargetLists(obj(p['contextMenu'])['hiddenIn']),
      order: cleanTargetLists(obj(p['contextMenu'])['order']),
    },
    shortcuts,
    legend: {
      visible: typeof legend['visible'] === 'boolean' ? legend['visible'] : d.legend.visible,
      fields,
      mode: cleanLegendMode(legend['mode']),
      style: cleanLegendStyle(legend['style']),
    },
    markers,
    symbols: {
      mode: SYMBOL_SELECTOR_MODES.includes(symbolsIn['mode'] as SymbolSelectorMode)
        ? (symbolsIn['mode'] as SymbolSelectorMode)
        : null,
      favorites: symbolList(symbolsIn['favorites'], MAX_FAVORITE_SYMBOLS),
      recent: symbolList(symbolsIn['recent'], MAX_RECENT_SYMBOLS),
    },
    trade: {
      confirmOrders:
        typeof tradeIn['confirmOrders'] === 'boolean'
          ? tradeIn['confirmOrders']
          : d.trade.confirmOrders,
      axisButton:
        typeof tradeIn['axisButton'] === 'boolean' ? tradeIn['axisButton'] : d.trade.axisButton,
    },
    extensions,
    drawingTools,
    seriesStyle: validateSeriesStyle(p['seriesStyle']),
    recentColors: cleanRecentColors(p['recentColors']),
    canvas: cleanCanvasStyle(p['canvas']),
    colorPresets: cleanColorPresets(p['colorPresets']),
    scales: cleanScaleSettings(p['scales']),
    ownSettings: p['ownSettings'] === true,
  };
}

/** A symbol as stored in preferences: 1–64 characters, no control or bidi-control characters. */
export function isStoredSymbol(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    safeText(value, 64) === value
  );
}

/**
 * Preferences that belong to one chart rather than to how it looks: they are never taken from the parent store,
 * and changing them does not stop a chart from following its parent.
 */
export const OWN_KEYS = ['symbols', 'drawingTools', 'recentColors', 'colorPresets'] as const;

/** This chart's own data (symbols, drawing tools, recent colours, colour presets) out of a set of preferences. */
export function ownPart(p: UiPreferences): Pick<UiPreferences, (typeof OWN_KEYS)[number]> {
  return {
    symbols: p.symbols,
    drawingTools: p.drawingTools,
    recentColors: p.recentColors,
    colorPresets: p.colorPresets,
  };
}

/** The preferences without the save counters, `ownSettings` and the chart's own data. */
export function lookPart(p: UiPreferences): Record<string, unknown> {
  const {
    revision: _r,
    savedAt: _s,
    symbols: _y,
    drawingTools: _d,
    recentColors: _c,
    colorPresets: _p,
    ownSettings: _o,
    ...rest
  } = p;
  return rest;
}

/** The preferences without the save counters and the chart's own data (what a parent provides). */
function settingsPart(p: UiPreferences): string {
  return JSON.stringify(lookPart(p));
}

export type PreferencesStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface UiPreferencesStoreOptions {
  /** Any persistence adapter (memory, localStorage, IndexedDB, REST…). Default: memory. */
  readonly storage?: StorageAdapter<UiPreferences>;
  readonly id?: string;
  /** Application defaults (e.g. sidebar on the right, compact density). */
  readonly defaults?: UiPreferencesPatch;
  readonly autoSave?: boolean;
  readonly debounceMs?: number;
  readonly now?: () => number;
  /**
   * The user's defaults for new charts (another store, e.g. saved under a different id). This store starts
   * from its values, follows them until it has values of its own (loaded, changed or imported), and "restore
   * defaults" returns to them. Without a parent the defaults are the application's (`defaults`).
   */
  readonly parent?: UiPreferencesStore;
}

export interface UiPreferencesEvents {
  change: { readonly preferences: UiPreferences };
  status: { readonly status: PreferencesStatus };
  error: { readonly error: unknown };
}

/**
 * The user's interface preferences, saved through a persistence `StorageAdapter`. Changes are applied at once
 * and saved after a quiet period; imports and stored data are validated and migrated.
 */
export class UiPreferencesStore {
  readonly id: string;
  private readonly storage: StorageAdapter<UiPreferences>;
  private readonly defaults: UiPreferences;
  private readonly emitter = new EventEmitter<UiPreferencesEvents>();
  private readonly options: UiPreferencesStoreOptions;
  private current: UiPreferences;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private _status: PreferencesStatus = 'idle';
  private saving: Promise<void> | null = null;
  private holds = 0;
  private heldFrom = '';
  private heldStatus: PreferencesStatus = 'idle';
  private readonly offParent: Unsubscribe | null = null;
  /** The store of the user's defaults for new charts, if any (see `UiPreferencesStoreOptions.parent`). */
  readonly parent: UiPreferencesStore | null;

  constructor(options: UiPreferencesStoreOptions = {}) {
    this.options = options;
    this.id = options.id ?? 'ui-preferences';
    this.storage =
      options.storage ?? createMemoryStorage<UiPreferences>({ validate: validateUiPreferences });
    this.parent = options.parent ?? null;
    this.defaults = defaultUiPreferences(options.defaults);
    // Validated, so the values are in the same shape as every later change (an unchanged replace is a no-op).
    this.current = validateUiPreferences(this.getDefaults());
    if (this.parent) this.offParent = this.parent.on('change', () => this.syncFromParent());
  }

  get(): UiPreferences {
    return this.current;
  }

  get status(): PreferencesStatus {
    return this._status;
  }

  /** Whether this store shows its parent's values (it has a parent and no settings of its own). */
  get followsParent(): boolean {
    return this.parent !== null && !this.current.ownSettings;
  }

  /**
   * Drops this chart's own settings and follows the parent again ("use the defaults for new charts"). Its
   * symbols and drawing tools are kept. Does nothing without a parent.
   */
  followParent(): void {
    if (!this.parent) return;
    const before = JSON.stringify(this.current);
    this.current = { ...this.current, ownSettings: false };
    this.syncFromParent(true);
    if (JSON.stringify(this.current) !== before) this.markDirty();
  }

  /** While the user has not changed a setting: the parent's values, with this chart's own data kept. */
  private syncFromParent(force = false): void {
    if (this.current.ownSettings || !this.parent) return;
    const own = Object.fromEntries(OWN_KEYS.map((key) => [key, this.current[key]]));
    const next = validateUiPreferences({
      ...this.getDefaults(),
      ...own,
      revision: this.current.revision,
      savedAt: this.current.savedAt,
      ownSettings: false,
    });
    if (!force && JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    this.emitter.emit('change', { preferences: next });
  }

  /** What "restore defaults" returns to: the parent's current values, or the application defaults. */
  getDefaults(): UiPreferences {
    if (!this.parent) return this.defaults;
    return validateUiPreferences({
      ...this.parent.get(),
      revision: 0,
      savedAt: 0,
      ownSettings: false,
    });
  }

  /**
   * Keeps changes from being saved until the returned release is called (the settings dialog holds saves while
   * it is open, so Cancel writes nothing). On release a save is scheduled only when the values differ from those
   * when the hold began, or a save was already due. Holds nest.
   */
  holdSaves(): () => void {
    if (this.holds++ === 0) {
      this.heldFrom = JSON.stringify(this.current);
      this.heldStatus = this._status;
      this.cancelTimer();
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.holds > 0) return;
      if (JSON.stringify(this.current) !== this.heldFrom || this.heldStatus === 'dirty')
        this.markDirty();
      else this.setStatus(this.heldStatus);
    };
  }

  on<K extends keyof UiPreferencesEvents>(
    event: K,
    listener: (payload: UiPreferencesEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  /** Applies a change (validated), notifies listeners and schedules a save. */
  update(
    patch: UiPreferencesPatch | ((current: UiPreferences) => UiPreferencesPatch),
  ): UiPreferences {
    const next = typeof patch === 'function' ? patch(this.current) : patch;
    const merged = mergePreferences(this.current, next);
    // A changed setting makes the settings the user's own (symbols and drawing tools do not count).
    const own =
      next.ownSettings === undefined &&
      !merged.ownSettings &&
      settingsPart(validateUiPreferences(merged)) !== settingsPart(this.current);
    return this.replace(own ? { ...merged, ownSettings: true } : merged);
  }

  /**
   * Replaces all preferences (e.g. from a workspace, or the settings dialog's Cancel), keeping the stored
   * revision. `ownSettings` is taken as given.
   */
  replace(preferences: unknown): UiPreferences {
    const validated = validateUiPreferences({
      ...(preferences as object),
      revision: this.current.revision,
      savedAt: this.current.savedAt,
    });
    if (JSON.stringify(validated) === JSON.stringify(this.current)) return this.current;
    this.current = validated;
    this.emitter.emit('change', { preferences: validated });
    this.markDirty();
    return validated;
  }

  /**
   * Restores the defaults: the application's, or the parent's (and the chart follows its parent again unless
   * some fields are kept, e.g. the language).
   */
  reset(keep: readonly (keyof UiPreferencesPatch)[] = []): UiPreferences {
    const kept: Record<string, unknown> = {};
    for (const key of keep) kept[key] = this.current[key];
    if (keep.length) kept['ownSettings'] = true;
    return this.replace(mergePreferences(this.getDefaults(), kept as UiPreferencesPatch));
  }

  /** Loads stored preferences; resolves false when nothing is stored. Invalid data is reported, not applied. */
  async load(): Promise<boolean> {
    try {
      const stored = await this.storage.load(this.id);
      if (!stored) {
        // Nothing of its own yet: the defaults for new charts (loaded meanwhile) apply.
        this.syncFromParent();
        return false;
      }
      this.cancelTimer();
      this.current = validateUiPreferences(stored);
      // Following the defaults: take their latest values (they may have changed since this was saved).
      this.syncFromParent();
      this.emitter.emit('change', { preferences: this.current });
      this.setStatus('saved');
      return true;
    } catch (error) {
      this.setStatus('error');
      this.emitter.emit('error', { error });
      return false;
    }
  }

  async save(): Promise<void> {
    this.cancelTimer();
    if (this.saving) await this.saving;
    this.saving = this.doSave();
    try {
      await this.saving;
    } finally {
      this.saving = null;
    }
  }

  /** The preferences as JSON text: indented to be readable, or compact if indenting would pass the size limit. */
  exportJson(): string {
    const { revision: _r, savedAt: _s, ...rest } = this.current;
    const text = JSON.stringify(rest, null, 2);
    return text.length <= MAX_UI_PREFERENCES_SIZE ? text : JSON.stringify(rest);
  }

  /** Validates and applies exported preferences. Throws a `PersistenceError` with the reason when invalid. */
  importJson(text: string): UiPreferences {
    // Imported settings are the user's choice, even when exported from a chart that followed its parent.
    const parsed = parseJson(text, { maxBytes: MAX_UI_PREFERENCES_SIZE });
    return this.replace({ ...validateUiPreferences(parsed), ownSettings: true });
  }

  destroy(): void {
    this.cancelTimer();
    this.offParent?.();
    this.emitter.clear();
  }

  private async doSave(): Promise<void> {
    this.setStatus('saving');
    for (let attempt = 0; attempt < 3; attempt++) {
      const next: UiPreferences = {
        ...this.current,
        revision: this.current.revision + 1,
        savedAt: this.options.now?.() ?? Date.now(),
      };
      try {
        await this.storage.save(this.id, next);
        this.current = { ...this.current, revision: next.revision, savedAt: next.savedAt };
        this.setStatus('saved');
        return;
      } catch (error) {
        // Preferences are personal: the latest local change wins over another tab's older save.
        if (error instanceof StorageConflictError) {
          const remote = error.remote as UiPreferences | null;
          this.current = {
            ...this.current,
            revision: Math.max(remote?.revision ?? 0, this.current.revision),
          };
          continue;
        }
        this.setStatus('error');
        this.emitter.emit('error', { error });
        return;
      }
    }
    this.setStatus('error');
  }

  private markDirty(): void {
    this.setStatus('dirty');
    if (this.options.autoSave === false || this.holds > 0) return;
    this.cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, this.options.debounceMs ?? 400);
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private setStatus(status: PreferencesStatus): void {
    if (status === this._status) return;
    this._status = status;
    this.emitter.emit('status', { status });
  }
}

/**
 * Stores interface preferences inside a chart layout or workspace (`ChartPersistence` providers, workspace
 * `preferences`), for workspace-specific language, toolbars and menus.
 */
export function uiPreferencesProvider(store: UiPreferencesStore): StateProvider {
  return {
    capture: () => {
      const { revision: _r, savedAt: _s, ...rest } = store.get();
      return rest;
    },
    restore: (data) => {
      store.replace(validateUiPreferences(data));
    },
    subscribe: (onChange) => store.on('change', onChange),
  };
}
