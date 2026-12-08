import type { DrawingToolDefinition } from '../types.js';
import { annotationTools } from './annotations.js';
import { chartPatternTools } from './chart-patterns.js';
import { fibonacciTools } from './fibonacci.js';
import { figureTools, path } from './figures.js';
import { freehandTools } from './freehand.js';
import { gannTools } from './gann.js';
import { disjointChannel, flatTopBottom, lineTools } from './lines.js';
import { markTools } from './marks.js';
import { anchoredTools } from './anchored.js';
import { measureTools } from './measure.js';
import { projectionTools } from './projection.js';
import { patternTools } from './patterns.js';
import { shapeTools } from './shapes.js';

export * from './annotations.js';
export * from './chart-patterns.js';
export * from './fibonacci.js';
export * from './figures.js';
export * from './freehand.js';
export * from './gann.js';
export * from './lines.js';
export * from './marks.js';
export * from './anchored.js';
export * from './measure.js';
export * from './projection.js';
export * from './patterns.js';
export * from './shapes.js';
export * from './volume-profile.js';
export { formatDuration } from './common.js';

/** All built-in tools in toolbar order. */
export const builtInTools: readonly DrawingToolDefinition[] = [
  ...lineTools,
  path,
  ...shapeTools,
  flatTopBottom,
  disjointChannel,
  ...figureTools,
  ...freehandTools,
  ...annotationTools,
  ...markTools,
  ...measureTools,
  ...projectionTools,
  ...anchoredTools,
  ...fibonacciTools,
  ...gannTools,
  ...patternTools,
  ...chartPatternTools,
] as readonly DrawingToolDefinition[];
