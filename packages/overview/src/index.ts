/**
 * `@market-chart/overview` — views of many symbols at once and of the whole market: market map
 * (treemap), heat map grid, correlation matrix, order-book depth chart, sentiment, outperformance index, market dominance and total market views, and sparklines. They
 * share the charts' canvas surfaces, themes, translations (right to left, local digits) and accessibility
 * conventions.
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
export type { DateOptions, LocaleOptions, OverviewTexts } from './locale.js';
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
export {
  DEFAULT_SENTIMENT_BOUNDS,
  SENTIMENT_BANDS,
  sentimentBand,
  sentimentComparisons,
} from './sentiment.js';
export type {
  SentimentBand,
  SentimentBounds,
  SentimentComparison,
  SentimentPoint,
  SentimentRange,
} from './sentiment.js';
export { sentimentIndex } from './sentiment-index.js';
export type {
  SentimentComponent,
  SentimentIndexOptions,
  SentimentIndexPoint,
  SentimentScore,
} from './sentiment-index.js';
export {
  DEFAULT_OUTPERFORMANCE_BOUNDS,
  outperformanceZone,
  outperformanceIndex,
  outperformanceReturns,
} from './outperformance.js';
export type {
  OutperformanceZone,
  OutperformanceBounds,
  OutperformanceOptions,
  OutperformancePoint,
  OutperformanceReturn,
  OutperformanceReturns,
  OutperformanceAsset,
} from './outperformance.js';
export { SentimentGauge, createSentimentGauge } from './sentiment-gauge.js';
export type {
  SentimentGaugeData,
  SentimentGaugeEvents,
  SentimentGaugeOptions,
  SentimentReading,
} from './sentiment-gauge.js';
export type { SentimentScaleBand, SentimentStyle } from './sentiment-style.js';
export { SentimentHistory, createSentimentHistory } from './sentiment-history.js';
export type {
  SentimentHistoryData,
  SentimentHistoryEvents,
  SentimentHistoryItem,
  SentimentHistoryOptions,
} from './sentiment-history.js';
export {
  OutperformanceHistory,
  OutperformanceScale,
  DEFAULT_OUTPERFORMANCE_COLORS,
  outperformanceBands,
  createOutperformanceHistory,
  createOutperformanceScale,
} from './outperformance-views.js';
export type {
  OutperformanceColors,
  OutperformanceHistoryOptions,
  OutperformanceScaleOptions,
  OutperformanceStyle,
} from './outperformance-views.js';
export { OutperformanceBars, createOutperformanceBars } from './outperformance-bars.js';
export type {
  OutperformanceBar,
  OutperformanceBarsData,
  OutperformanceBarsEvents,
  OutperformanceBarsOptions,
} from './outperformance-bars.js';
export { dominanceSnapshot, marketDominance } from './dominance.js';
export type {
  DominanceAsset,
  DominanceOptions,
  DominancePoint,
  DominanceSlice,
  DominanceSnapshot,
  MarketDominance,
} from './dominance.js';
export type { DominanceStyle } from './dominance-style.js';
export { DominanceHistory, createDominanceHistory } from './dominance-history.js';
export type {
  DominanceHistoryData,
  DominanceHistoryEvents,
  DominanceHistoryItem,
  DominanceHistoryOptions,
} from './dominance-history.js';
export { DominanceDonut, createDominanceDonut } from './dominance-donut.js';
export type {
  DominanceDonutData,
  DominanceDonutEvents,
  DominanceDonutOptions,
  DominanceDonutSlice,
} from './dominance-donut.js';
export { indexOf, totalMarket } from './market-index.js';
export type {
  IndexAsset,
  IndexMember,
  IndexOptions,
  IndexRebalance,
  IndexRebalancing,
  MarketIndexResult,
  TotalMarketAsset,
  TotalMarketPoint,
} from './market-index.js';
export {
  MarketIndexChart,
  TotalMarketChart,
  createMarketIndex,
  createTotalMarket,
} from './market-history.js';
export type {
  MarketHistoryData,
  MarketHistoryEvents,
  MarketHistoryItem,
  MarketHistoryOptions,
  MarketHistoryPoint,
  MarketRebalance,
} from './market-history.js';
export { DEFAULT_RSI_BOUNDS, marketRsi, rsiZone } from './market-rsi.js';
export type {
  MarketRsi,
  MarketRsiAsset,
  MarketRsiOptions,
  MarketRsiPoint,
  MarketRsiValue,
  RsiBounds,
  RsiZone,
} from './market-rsi.js';
export {
  DEFAULT_RSI_COLORS,
  MarketRsiGauge,
  createMarketRsiGauge,
  marketRsiBands,
} from './market-rsi-gauge.js';
export type { MarketRsiGaugeOptions, MarketRsiStyle, RsiColors } from './market-rsi-gauge.js';
export { MarketRsiScatter, createMarketRsiScatter } from './market-rsi-scatter.js';
export type {
  MarketRsiDot,
  MarketRsiScatterAsset,
  MarketRsiScatterData,
  MarketRsiScatterEvents,
  MarketRsiScatterOptions,
} from './market-rsi-scatter.js';
export { TimePlotView } from './time-plot.js';
export type { PlotLegendItem, TimePeriod, TimePlotEvents, TimePlotOptions } from './time-plot.js';
export { Sparkline, createSparkline, drawSparkline } from './sparkline.js';
export type {
  SparklineEvents,
  SparklineHover,
  SparklineMarker,
  SparklineOptions,
  SparklineResult,
  SparklineStyle,
} from './sparkline.js';
