/**
 * `@market-chart/overview` — views of many symbols at once, and other views without a time axis: market map
 * (treemap), heat map grid, correlation matrix, order-book depth chart and sparklines. They share the charts'
 * canvas surfaces, themes, translations (right to left, local digits) and accessibility conventions.
 * Computations are pure functions; nothing touches the DOM at import time. React components are in
 * `@market-chart/overview/react`.
 */
export { OverviewError } from './errors.js';
export {
  changeColorScale,
  correlationColorScale,
  createColorScale,
  neutralColor,
} from './color-scale.js';
export type { ColorScale, ColorScaleOptions } from './color-scale.js';
export { gridLayout, insetRect, mirrorRect, squarify } from './layout.js';
export type { GridLayout, GridLayoutOptions, LayoutRect } from './layout.js';
export { clusterOrder, correlationMatrix, pearson, returnsOf } from './correlation.js';
export type {
  CorrelationInput,
  CorrelationOptions,
  CorrelationResult,
  PriceSeries,
  ReturnKind,
} from './correlation.js';
export { depthLevels } from './depth.js';
export type { DepthBook, DepthData, DepthLevel, DepthOptions } from './depth.js';
export { historyOf, sparklinePoints } from './sparkline-geometry.js';
export type {
  SparklineBox,
  SparklineData,
  SparklineGeometry,
  SparklineItem,
} from './sparkline-geometry.js';
export {
  overviewMessages,
  overviewMessagesAr,
  overviewMessagesEn,
  overviewMessagesFa,
} from './messages.js';
export type { OverviewMessageKey } from './messages.js';
export { installOverviewMessages } from './locale.js';
export type { LocaleOptions } from './locale.js';
export { CanvasView, withAlpha } from './view.js';
export type {
  OverviewEvents,
  OverviewViewOptions,
  ViewCard,
  ViewCardRow,
  ViewLegend,
  ViewTable,
  ViewTarget,
  ViewTone,
} from './view.js';
export { MarketMap, breadthOf, createMarketMap } from './market-map.js';
export type {
  Breadth,
  MarketMapEvents,
  MarketMapGroup,
  MarketMapItem,
  MarketMapNode,
  MarketMapOptions,
  MarketMapTile,
} from './market-map.js';
export { HeatMapGrid, createHeatMapGrid } from './heat-map-grid.js';
export type {
  HeatMapGridEvents,
  HeatMapGridOptions,
  HeatMapGroup,
  HeatMapItem,
  HeatMapNode,
  HeatMapTile,
} from './heat-map-grid.js';
export {
  CorrelationMatrix,
  correlationStrength,
  createCorrelationMatrix,
} from './correlation-matrix.js';
export type {
  CorrelationCell,
  CorrelationMatrixEvents,
  CorrelationMatrixOptions,
} from './correlation-matrix.js';
export { DepthChart, createDepthChart } from './depth-chart.js';
export type { DepthChartEvents, DepthChartOptions, DepthTarget } from './depth-chart.js';
export { Sparkline, createSparkline, drawSparkline } from './sparkline.js';
export type {
  SparklineEvents,
  SparklineHover,
  SparklineMarker,
  SparklineOptions,
  SparklineResult,
  SparklineStyle,
} from './sparkline.js';
