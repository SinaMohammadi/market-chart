/**
 * `@market-chart/drawing-tools` — interactive drawings for `@market-chart/core`.
 */
export type {
  Anchor,
  Drawing,
  DrawingBar,
  DrawingDataAccess,
  DrawingStyle,
  DrawingStyleField,
  DrawingToolCategory,
  DrawingToolDefinition,
  DrawingView,
  DrawState,
  LevelStyle,
  Point,
} from './types.js';
export {
  DEFAULT_STYLE_FIELDS,
  DrawingError,
  MAX_TOOL_POINTS,
  defineTool,
  pointRange,
} from './types.js';
export { defaultDrawingTexts, resolveDrawingTexts, userText } from './texts.js';
export type { DrawingTexts } from './texts.js';
export { linkDrawings } from './link.js';
export type { LinkDrawingsOptions } from './link.js';
export {
  ALIGN_EDGES,
  DRAWING_TOOL_PREFERENCES_VERSION,
  DrawingManager,
  ERASER_TOOL,
  MAX_FAVORITE_TOOLS,
  MAX_LOADED_DRAWINGS,
  MAX_STYLE_TEMPLATES,
  MAX_TEMPLATE_NAME,
  MAX_TEMPLATES_PER_TOOL,
  RULER_TOOL,
  getDrawingManager,
} from './manager.js';
export type {
  AlignEdge,
  DrawingInput,
  DrawingManagerEvents,
  DrawingManagerOptions,
  DrawingPatch,
  DrawingToolPreferences,
  Measurement,
  MagnetMode,
  StyleTemplate,
} from './manager.js';
export {
  MAX_DRAWING_SYMBOLS,
  MAX_SYMBOL_LENGTH,
  SYMBOL_DRAWINGS_VERSION,
  SymbolDrawings,
  createSymbolDrawings,
} from './symbol-drawings.js';
export type {
  SymbolDrawingsEvents,
  SymbolDrawingsOptions,
  SymbolDrawingsSnapshot,
} from './symbol-drawings.js';
export { DrawingToolRegistry, createDefaultToolRegistry } from './registry.js';
export { DRAWINGS_SCHEMA_VERSION, migrateSnapshot, validateDrawing } from './serialization.js';
export type { DrawingsSnapshot } from './serialization.js';
export { DrawingHistory } from './history.js';
export type { DrawingChange } from './history.js';
export { baseStyle, resolveStyle, sanitizeStyle } from './style.js';
export * as geometry from './geometry.js';
export * as render from './render.js';
export { builtInTools } from './tools/index.js';
export * as tools from './tools/index.js';
export { linearRegression } from './tools/patterns.js';
