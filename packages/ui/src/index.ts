/**
 * `@market-chart/ui` — the chart interface layer: one action registry shared by context menus, the header and
 * the sidebar; target-aware context menus; configurable toolbars; user preferences saved through
 * `@market-chart/persistence`; translations from `@market-chart/i18n`. Headless and framework independent;
 * React components are in `@market-chart/ui/react`. Nothing touches the DOM at import time.
 */
export { ChartUi, createChartUi } from './chart-ui.js';
export type { ChartUiEvents, ChartUiOptions, ChartUiSettings } from './chart-ui.js';
export {
  BUILT_IN_SETTINGS_SECTIONS,
  CONTEXT_MENU_TARGETS,
  MAX_SETTINGS_UNDO,
  SettingsModel,
  SettingsSession,
  contextMenuGroups,
  shortcutRows,
} from './settings.js';
export type {
  BuiltInSettingsSection,
  ContextMenuGroup,
  SettingsHost,
  SettingsOptions,
  SettingsSessionEvents,
} from './settings.js';
export { ActionRegistry, UiError } from './registry.js';
export type { ActionRegistryEvents } from './registry.js';
export {
  CATEGORY_ORDER,
  ContextMenuController,
  buildEntries,
  foldText,
  objectTarget,
  resolveTarget,
  searchEntries,
  sortActions,
} from './menu.js';
export type {
  ContextMenuEvents,
  ContextMenuState,
  MenuEntry,
  MenuItemEntry,
  MenuSeparatorEntry,
} from './menu.js';
export { placeMenu, placeSubmenu } from './position.js';
export type { Placement, Rect, Size } from './position.js';
export {
  groupItems,
  headerLayout,
  placeActions,
  reorderPlacements,
  sidebarLayout,
} from './layout.js';
export type { HeaderLayout, ToolbarGroup, ToolbarItem, ToolbarLocation } from './layout.js';
export { legendData } from './legend.js';
export type { LegendComparisonRow, LegendData, LegendIndicatorRow, LegendItem } from './legend.js';
export { PriceMarkers, previousPoint } from './markers.js';
export type { MarkerValues } from './markers.js';
export {
  LEGEND_FIELDS,
  MARKER_FIELDS,
  MAX_DRAWING_TOOL_PREFERENCES_SIZE,
  MAX_EXTENSION_PREFERENCES_SIZE,
  MAX_FAVORITE_SYMBOLS,
  MAX_MENU_ENTRIES,
  MAX_MENU_TARGETS,
  MAX_PREFERENCE_ENTRIES,
  MAX_UI_PREFERENCES_SIZE,
  MAX_RECENT_SYMBOLS,
  SYMBOL_SELECTOR_MODES,
  UI_PREFERENCES_VERSION,
  UiPreferencesStore,
  defaultUiPreferences,
  isStoredSymbol,
  mergePreferences,
  uiPreferencesProvider,
  validateUiPreferences,
} from './preferences.js';
export type {
  ActionPlacement,
  Density,
  LegendField,
  LegendPreferences,
  MarkerField,
  MarkerPreferences,
  PreferencesStatus,
  SidebarMode,
  SidebarPosition,
  SymbolPreferences,
  SymbolSelectorMode,
  TradePreferences,
  UiPreferences,
  UiPreferencesEvents,
  UiPreferencesPatch,
  UiPreferencesStoreOptions,
} from './preferences.js';
export { builtInActions, toolAction } from './builtins/index.js';
export { toolIcon } from './builtins/helpers.js';
export {
  MAX_ICON_PATH_LENGTH,
  iconNames,
  iconPath,
  isDirectionalIcon,
  registerIcon,
} from './icons.js';
export {
  copyText,
  csvCell,
  csvRow,
  downloadFile,
  formatShortcut,
  matchShortcut,
  parseLocalNumber,
  parseShortcut,
  safeFileName,
  safeText,
  seriesCsv,
  shortcutKeyOf,
  timeframeLabel,
} from './util.js';
export type { KeyLike } from './util.js';
export type {
  ActionContext,
  ActionKind,
  ActionLocation,
  CapabilityName,
  ChartUiCapabilities,
  CompareCapability,
  ComparedSymbol,
  SessionCapability,
  ReservedArea,
  Choice,
  ContextTarget,
  ContextTargetKind,
  HeaderSection,
  OrderSide,
  OrderSubmitResult,
  OrderTicketSubmission,
  PriceContext,
  PriceObjectTarget,
  SubmenuItem,
  SymbolItem,
  SymbolSearchRequest,
  SymbolSource,
  TicketField,
  TicketValues,
  TradingCapability,
  UiAction,
  UiActionDefinition,
} from './types.js';
export { SectionList } from './extensions.js';
export {
  MIN_TEXT_CONTRAST,
  contrastRatio,
  formatColorValue,
  isColor,
  parseColorValue,
} from './colors.js';
export type { ColorValue } from './colors.js';
export {
  LINE_STYLES,
  MAX_LINE_WIDTH,
  MAX_RECENT_COLORS,
  MAX_SERIES_STYLE_TYPES,
  MIN_LINE_WIDTH,
  PRICE_SOURCES,
  priceFromBar,
  validateSeriesStyle,
} from './style-preferences.js';
export type {
  LastPriceStyle,
  PriceSource,
  SeriesStyle,
  SeriesStyleKey,
  SeriesStylePatch,
  SeriesStylePreferences,
  StyleLineStyle,
} from './style-preferences.js';
export { STYLE_KEYS, STYLE_KIND_BY_TYPE } from './series-style.js';
export type { StyleKind } from './series-style.js';
export {
  BUILT_IN_PRESET_IDS,
  CANVAS_LIMITS,
  CANVAS_STYLE_KEYS,
  MAX_COLOR_PRESETS,
  MAX_PRESET_JSON,
  MAX_PRESET_NAME,
  MAX_WATERMARK_TEXT,
  WATERMARK_MODES,
  cleanCanvasStyle,
  cleanColorPresets,
} from './canvas-preferences.js';
export type {
  CanvasStyle,
  CanvasStyleKey,
  ColorPreset,
  WatermarkMode,
} from './canvas-preferences.js';
export { COLOR_PRESET_FILE_TYPE, canvasOverrides } from './canvas-style.js';
export type { ColorPresetEntry, ColorPresetImport, ColorPresetsApi } from './canvas-style.js';
export {
  PRICE_SCALE_MODES,
  SCALE_POSITIONS,
  SCALE_SETTING_KEYS,
  TIME_ZONE_CHOICES,
  cleanScaleSettings,
  isStoredTimeZone,
} from './scale-preferences.js';
export type {
  ClockChoice,
  ScalePosition,
  ScaleSettingKey,
  ScaleSettings,
} from './scale-preferences.js';
export { scaleOverrides } from './scale-style.js';
export {
  LEGEND_COLOR_KEYS,
  LEGEND_MODES,
  cleanLegendMode,
  cleanLegendStyle,
} from './legend-preferences.js';
export type { LegendMode, LegendStyle, LegendStyleKey } from './legend-preferences.js';
export { timeZoneName } from './scale-settings.js';
export type {
  ChartUiFeature,
  ColorSettingsField,
  NumberSettingsField,
  ContextMenuInterceptor,
  KeyHandler,
  ObjectTreeItem,
  ObjectTreeItemAction,
  ObjectTreeSection,
  ResolvedSettingsField,
  ResolvedSettingsSection,
  SettingsField,
  SettingsFieldCommon,
  SettingsListField,
  SettingsListName,
  SettingsScope,
  SettingsSection,
  TargetResolver,
} from './extensions.js';
// Optional features: import only what you install (each is tree-shaken away otherwise).
export {
  ALL_SYMBOLS,
  FAVORITE_SYMBOLS,
  RECENT_SYMBOLS,
  SymbolSearch,
  filterSymbols,
  normalizeSymbolItem,
  symbolRank,
  symbolSearch,
  symbolSourceOf,
} from './symbols.js';
export type {
  SymbolSearchEvents,
  SymbolSearchOptions,
  SymbolSearchState,
  SymbolSearchStatus,
} from './symbols.js';
export {
  PRICE_TARGETS,
  PriceActions,
  builtInPriceActions,
  priceActions,
  tickSizeOf,
} from './price-actions.js';
/** Re-exported from the engine. */
export { roundToTick } from '@market-chart/core';
export type { PriceActionsEvents, PriceActionsOptions, PriceButtonState } from './price-actions.js';
export {
  OrderTicket,
  defaultTicketFields,
  orderTicket,
  parseTicketNumber,
  validateTicket,
} from './order-ticket.js';
export type { OrderTicketEvents, OrderTicketState, OrderTicketStatus } from './order-ticket.js';
export {
  ALERT_CONDITIONS,
  AlertsManager,
  alertsManager,
  createLocalAlerts,
  sanitizeAlert,
} from './alerts.js';
export type {
  AlertCondition,
  AlertFilter,
  AlertPatch,
  AlertStatus,
  AlertsCapability,
  ChartAlert,
  LocalAlerts,
  LocalAlertsOptions,
} from './alerts.js';
