import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  DependencyList,
  EffectCallback,
  ForwardedRef,
  ReactElement,
  Ref,
} from 'react';
import { I18nContext } from '@market-chart/react';
import type { I18n } from '@market-chart/i18n';
import { OutperformanceBars } from '../outperformance-bars.js';
import type {
  OutperformanceBar,
  OutperformanceBarsData,
  OutperformanceBarsOptions,
} from '../outperformance-bars.js';
import { OutperformanceHistory, OutperformanceScale } from '../outperformance-views.js';
import type {
  OutperformanceHistoryOptions,
  OutperformanceScaleOptions,
} from '../outperformance-views.js';
import type {
  CorrelationInput,
  CorrelationOptions,
  CorrelationResult,
  PriceSeries,
} from '../correlation.js';
import { CorrelationMatrix } from '../correlation-matrix.js';
import type { CorrelationCell, CorrelationMatrixOptions } from '../correlation-matrix.js';
import type { DepthBook } from '../depth.js';
import { DepthChart } from '../depth-chart.js';
import type { DepthChartOptions, DepthTarget } from '../depth-chart.js';
import { DominanceDonut } from '../dominance-donut.js';
import type {
  DominanceDonutData,
  DominanceDonutOptions,
  DominanceDonutSlice,
} from '../dominance-donut.js';
import { DominanceHistory } from '../dominance-history.js';
import type {
  DominanceHistoryData,
  DominanceHistoryItem,
  DominanceHistoryOptions,
} from '../dominance-history.js';
import { HeatMapGrid } from '../heat-map-grid.js';
import type { HeatMapGridOptions, HeatMapItem, HeatMapNode } from '../heat-map-grid.js';
import { MarketIndexChart, TotalMarketChart } from '../market-history.js';
import type {
  MarketHistoryData,
  MarketHistoryItem,
  MarketHistoryOptions,
} from '../market-history.js';
import { MarketMap } from '../market-map.js';
import type { MarketMapItem, MarketMapNode, MarketMapOptions } from '../market-map.js';
import { MarketRsiGauge } from '../market-rsi-gauge.js';
import type { MarketRsiGaugeOptions } from '../market-rsi-gauge.js';
import { MarketRsiScatter } from '../market-rsi-scatter.js';
import type {
  MarketRsiDot,
  MarketRsiScatterData,
  MarketRsiScatterOptions,
} from '../market-rsi-scatter.js';
import { SentimentGauge } from '../sentiment-gauge.js';
import type {
  SentimentGaugeData,
  SentimentGaugeOptions,
  SentimentReading,
} from '../sentiment-gauge.js';
import { SentimentHistory } from '../sentiment-history.js';
import type { SentimentHistoryItem, SentimentHistoryOptions } from '../sentiment-history.js';
import type { SentimentPoint } from '../sentiment.js';
import type { TimePeriod } from '../time-plot.js';
import { Sparkline as SparklineView } from '../sparkline.js';
import type { SparklineHover, SparklineOptions } from '../sparkline.js';
import type { SparklineData } from '../sparkline-geometry.js';

/**
 * `useLayoutEffect` on the client, `useEffect` on the server (no SSR warning). Checked when the hook runs, not
 * at import time, so importing touches no browser global; the branch is fixed per environment.
 */
function useClientLayoutEffect(effect: EffectCallback, deps?: DependencyList): void {
  (typeof document !== 'undefined' ? useLayoutEffect : useEffect)(effect, deps);
}

function shallowEqual(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
}

/** What `useView` needs of a view (method syntax, so every view's typed `on` and `applyOptions` fit). */
interface ViewLike {
  applyOptions(patch: never): void;
  destroy(): void;
  on(event: never, listener: never): () => void;
}

/** `on` without the per-view event typing, for forwarding events by name. */
type AnyOn = (event: string, listener: (payload: unknown) => void) => () => void;

interface CommonProps {
  /** CSS size of the view (default width 100 %, height 360 px); the canvas follows it. */
  readonly width?: number | string;
  readonly height?: number | string;
  readonly className?: string;
  readonly style?: CSSProperties;
  /** Translations (default: the nearest `<ChartProvider>`'s, unless `locale` is given). */
  readonly i18n?: I18n;
}

/**
 * Creates a view in a div on mount, passes changed options with `applyOptions`, forwards events to the latest
 * handlers and destroys it on unmount. Renders an empty div on the server.
 */
function useView<V extends ViewLike>(
  create: (container: HTMLElement) => V,
  options: Readonly<Record<string, unknown>>,
  handlers: Readonly<Record<string, ((payload: never) => void) | undefined>>,
  ref: ForwardedRef<V | null>,
): { container: Ref<HTMLDivElement>; view: V | null } {
  const container = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<V | null>(null);
  const applied = useRef(options);
  const latest = useRef(handlers);
  latest.current = handlers;
  const createRef = useRef(create);
  createRef.current = create;
  useImperativeHandle<V | null, V | null>(ref, () => view, [view]);

  useClientLayoutEffect(() => {
    if (!container.current) return;
    const created = createRef.current(container.current);
    applied.current = options;
    const on = (created.on as unknown as AnyOn).bind(created);
    const offs = ['select', 'hover', 'focus', 'drill', 'period'].map((event) =>
      on(event, (payload) => latest.current[event]?.(payload as never)),
    );
    setView(created);
    return () => {
      offs.forEach((off) => off());
      created.destroy();
      setView(null);
    };
    // The view is created once; later option changes go through `applyOptions`.
  }, []);

  useEffect(() => {
    if (!view || shallowEqual(applied.current, options)) return;
    const before = applied.current;
    applied.current = options;
    // Only what changed: the user may have changed the rest in the view (e.g. its period).
    const changed = Object.entries(options).filter(
      ([key, value]) => !Object.is(before[key], value),
    );
    view.applyOptions(Object.fromEntries(changed) as never);
  });
  return { container, view };
}

function boxStyle(props: CommonProps, height: number | string = 360): CSSProperties {
  return { width: props.width ?? '100%', height: props.height ?? height, ...props.style };
}

function viewOptions<P extends CommonProps>(
  props: P,
  omit: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props))
    if (
      !omit.includes(key) &&
      !['width', 'height', 'className', 'style'].includes(key) &&
      !key.startsWith('on')
    )
      out[key] = value;
  return out;
}

// ───────────────────────────── market map ─────────────────────────────

export interface MarketMapProps
  extends CommonProps, Omit<MarketMapOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: readonly MarketMapItem[];
  readonly onSelect?: (node: MarketMapNode) => void;
  readonly onHover?: (node: MarketMapNode | null) => void;
  readonly onDrill?: (group: string | null) => void;
}

/** Market map (treemap) of `data`; see `createMarketMap`. */
export const MarketMapView = forwardRef<MarketMap | null, MarketMapProps>(
  function MarketMapView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new MarketMap(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: MarketMapNode }) => props.onSelect?.(p.item),
        hover: (p: { item: MarketMapNode | null }) => props.onHover?.(p.item),
        drill: (p: { group: string | null }) => props.onDrill?.(p.group),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props)} />;
  },
);

// ───────────────────────────── heat map grid ─────────────────────────────

export interface HeatMapGridProps
  extends CommonProps, Omit<HeatMapGridOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: readonly HeatMapItem[];
  readonly onSelect?: (node: HeatMapNode) => void;
  readonly onHover?: (node: HeatMapNode | null) => void;
  readonly onDrill?: (group: string | null) => void;
}

/** Heat map grid of `data`; see `createHeatMapGrid`. */
export const HeatMapGridView = forwardRef<HeatMapGrid | null, HeatMapGridProps>(
  function HeatMapGridView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new HeatMapGrid(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: HeatMapNode }) => props.onSelect?.(p.item),
        hover: (p: { item: HeatMapNode | null }) => props.onHover?.(p.item),
        drill: (p: { group: string | null }) => props.onDrill?.(p.group),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 240)} />;
  },
);

// ───────────────────────────── correlation matrix ─────────────────────────────

export interface CorrelationMatrixProps
  extends CommonProps, Omit<CorrelationMatrixOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  /** A computed matrix, or `series` to correlate. */
  readonly matrix?: CorrelationResult;
  readonly series?: readonly CorrelationInput[];
  readonly correlation?: CorrelationOptions;
  readonly onSelect?: (cell: CorrelationCell) => void;
  readonly onHover?: (cell: CorrelationCell | null) => void;
}

/** Correlation matrix of `matrix` or of `series`; see `createCorrelationMatrix`. */
export const CorrelationMatrixView = forwardRef<CorrelationMatrix | null, CorrelationMatrixProps>(
  function CorrelationMatrixView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['matrix', 'series', 'correlation']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new CorrelationMatrix(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: CorrelationCell }) => props.onSelect?.(p.item),
        hover: (p: { item: CorrelationCell | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => {
      if (!view) return;
      if (props.matrix) view.setMatrix(props.matrix);
      else if (props.series) view.setSeries(props.series, props.correlation);
    }, [view, props.matrix, props.series, props.correlation]);
    return <div ref={container} className={props.className} style={boxStyle(props)} />;
  },
);

// ───────────────────────────── depth chart ─────────────────────────────

export interface DepthChartProps
  extends CommonProps, Omit<DepthChartOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly book: DepthBook;
  readonly onSelect?: (level: DepthTarget) => void;
  readonly onHover?: (level: DepthTarget | null) => void;
}

/** Order-book depth chart of `book`; see `createDepthChart`. */
export const DepthChartView = forwardRef<DepthChart | null, DepthChartProps>(
  function DepthChartView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['book']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new DepthChart(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: DepthTarget }) => props.onSelect?.(p.item),
        hover: (p: { item: DepthTarget | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => view?.setBook(props.book), [view, props.book]);
    return <div ref={container} className={props.className} style={boxStyle(props, 280)} />;
  },
);

// ───────────────────────────── sentiment gauge ─────────────────────────────

export interface SentimentGaugeProps
  extends CommonProps, Omit<SentimentGaugeOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: SentimentGaugeData;
  readonly onSelect?: (reading: SentimentReading) => void;
  readonly onHover?: (reading: SentimentReading | null) => void;
}

/** Sentiment gauge of `data`; see `createSentimentGauge`. */
export const SentimentGaugeView = forwardRef<SentimentGauge | null, SentimentGaugeProps>(
  function SentimentGaugeView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new SentimentGauge(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: SentimentReading }) => props.onSelect?.(p.item),
        hover: (p: { item: SentimentReading | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 260)} />;
  },
);

// ───────────────────────────── sentiment history ─────────────────────────────

export interface SentimentHistoryProps
  extends CommonProps, Omit<SentimentHistoryOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly points: readonly SentimentPoint[];
  /** A price drawn on a second scale. */
  readonly price?: PriceSeries;
  readonly onSelect?: (item: SentimentHistoryItem) => void;
  readonly onHover?: (item: SentimentHistoryItem | null) => void;
  /** A period button was pressed. */
  readonly onPeriodChange?: (period: TimePeriod) => void;
}

/** Sentiment history of `points`; see `createSentimentHistory`. */
export const SentimentHistoryView = forwardRef<SentimentHistory | null, SentimentHistoryProps>(
  function SentimentHistoryView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const { points, price } = props;
    const options = {
      ...viewOptions(props, ['points', 'price']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new SentimentHistory(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: SentimentHistoryItem }) => props.onSelect?.(p.item),
        hover: (p: { item: SentimentHistoryItem | null }) => props.onHover?.(p.item),
        period: (p: { period: TimePeriod }) => props.onPeriodChange?.(p.period),
      },
      ref,
    );
    useEffect(() => view?.setData({ points, price }), [view, points, price]);
    return <div ref={container} className={props.className} style={boxStyle(props, 320)} />;
  },
);

// ───────────────────────────── outperformance ─────────────────────────────

export interface OutperformanceScaleProps
  extends CommonProps, Omit<OutperformanceScaleOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: SentimentGaugeData;
  readonly onSelect?: (reading: SentimentReading) => void;
  readonly onHover?: (reading: SentimentReading | null) => void;
}

/** Outperformance scale of `data`; see `createOutperformanceScale`. */
export const OutperformanceScaleView = forwardRef<
  OutperformanceScale | null,
  OutperformanceScaleProps
>(function OutperformanceScaleView(props, ref): ReactElement {
  const i18n = useContext(I18nContext) ?? undefined;
  const options = {
    ...viewOptions(props, ['data']),
    i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
  };
  const { container, view } = useView(
    (el) => new OutperformanceScale(el, { ...options, autoSize: true }),
    options,
    {
      select: (p: { item: SentimentReading }) => props.onSelect?.(p.item),
      hover: (p: { item: SentimentReading | null }) => props.onHover?.(p.item),
    },
    ref,
  );
  useEffect(() => view?.setData(props.data), [view, props.data]);
  return <div ref={container} className={props.className} style={boxStyle(props, 180)} />;
});

export interface OutperformanceBarsProps
  extends CommonProps, Omit<OutperformanceBarsOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: OutperformanceBarsData;
  readonly onSelect?: (bar: OutperformanceBar) => void;
  readonly onHover?: (bar: OutperformanceBar | null) => void;
}

/** Changes against the benchmark; see `createOutperformanceBars`. */
export const OutperformanceBarsView = forwardRef<
  OutperformanceBars | null,
  OutperformanceBarsProps
>(function OutperformanceBarsView(props, ref): ReactElement {
  const i18n = useContext(I18nContext) ?? undefined;
  const options = {
    ...viewOptions(props, ['data']),
    i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
  };
  const { container, view } = useView(
    (el) => new OutperformanceBars(el, { ...options, autoSize: true }),
    options,
    {
      select: (p: { item: OutperformanceBar }) => props.onSelect?.(p.item),
      hover: (p: { item: OutperformanceBar | null }) => props.onHover?.(p.item),
    },
    ref,
  );
  useEffect(() => view?.setData(props.data), [view, props.data]);
  return <div ref={container} className={props.className} style={boxStyle(props, 300)} />;
});

export interface OutperformanceHistoryProps
  extends
    CommonProps,
    Omit<OutperformanceHistoryOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly points: readonly SentimentPoint[];
  /** A price drawn on a second scale. */
  readonly price?: PriceSeries;
  readonly onSelect?: (item: SentimentHistoryItem) => void;
  readonly onHover?: (item: SentimentHistoryItem | null) => void;
  /** A period button was pressed. */
  readonly onPeriodChange?: (period: TimePeriod) => void;
}

/** Outperformance history of `points`; see `createOutperformanceHistory`. */
export const OutperformanceHistoryView = forwardRef<
  OutperformanceHistory | null,
  OutperformanceHistoryProps
>(function OutperformanceHistoryView(props, ref): ReactElement {
  const i18n = useContext(I18nContext) ?? undefined;
  const { points, price } = props;
  const options = {
    ...viewOptions(props, ['points', 'price']),
    i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
  };
  const { container, view } = useView(
    (el) => new OutperformanceHistory(el, { ...options, autoSize: true }),
    options,
    {
      select: (p: { item: SentimentHistoryItem }) => props.onSelect?.(p.item),
      hover: (p: { item: SentimentHistoryItem | null }) => props.onHover?.(p.item),
      period: (p: { period: TimePeriod }) => props.onPeriodChange?.(p.period),
    },
    ref,
  );
  useEffect(() => view?.setData({ points, price }), [view, points, price]);
  return <div ref={container} className={props.className} style={boxStyle(props, 320)} />;
});

// ───────────────────────────── dominance ─────────────────────────────

export interface DominanceHistoryProps
  extends CommonProps, Omit<DominanceHistoryOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: DominanceHistoryData;
  readonly onSelect?: (item: DominanceHistoryItem) => void;
  readonly onHover?: (item: DominanceHistoryItem | null) => void;
  /** A period button was pressed. */
  readonly onPeriodChange?: (period: TimePeriod) => void;
}

/** Shares of the market over time; see `createDominanceHistory`. */
export const DominanceHistoryView = forwardRef<DominanceHistory | null, DominanceHistoryProps>(
  function DominanceHistoryView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new DominanceHistory(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: DominanceHistoryItem }) => props.onSelect?.(p.item),
        hover: (p: { item: DominanceHistoryItem | null }) => props.onHover?.(p.item),
        period: (p: { period: TimePeriod }) => props.onPeriodChange?.(p.period),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 320)} />;
  },
);

export interface DominanceDonutProps
  extends CommonProps, Omit<DominanceDonutOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: DominanceDonutData;
  readonly onSelect?: (slice: DominanceDonutSlice) => void;
  readonly onHover?: (slice: DominanceDonutSlice | null) => void;
}

/** Shares of the market on one day; see `createDominanceDonut`. */
export const DominanceDonutView = forwardRef<DominanceDonut | null, DominanceDonutProps>(
  function DominanceDonutView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new DominanceDonut(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: DominanceDonutSlice }) => props.onSelect?.(p.item),
        hover: (p: { item: DominanceDonutSlice | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 260)} />;
  },
);

// ───────────────────────────── total market ─────────────────────────────

export interface MarketHistoryProps
  extends CommonProps, Omit<MarketHistoryOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: MarketHistoryData;
  readonly onSelect?: (item: MarketHistoryItem) => void;
  readonly onHover?: (item: MarketHistoryItem | null) => void;
  /** A period button was pressed. */
  readonly onPeriodChange?: (period: TimePeriod) => void;
}

function useMarketHistory<V extends TotalMarketChart | MarketIndexChart>(
  create: (el: HTMLElement, options: MarketHistoryOptions) => V,
  props: MarketHistoryProps,
  ref: ForwardedRef<V | null>,
) {
  const i18n = useContext(I18nContext) ?? undefined;
  const options = {
    ...viewOptions(props, ['data']),
    i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
  };
  return useView(
    (el) => create(el, { ...options, autoSize: true }),
    options,
    {
      select: (p: { item: MarketHistoryItem }) => props.onSelect?.(p.item),
      hover: (p: { item: MarketHistoryItem | null }) => props.onHover?.(p.item),
      period: (p: { period: TimePeriod }) => props.onPeriodChange?.(p.period),
    },
    ref,
  );
}

/** Total market cap with volume bars; see `createTotalMarket`. */
export const TotalMarketView = forwardRef<TotalMarketChart | null, MarketHistoryProps>(
  function TotalMarketView(props, ref): ReactElement {
    const { container, view } = useMarketHistory(
      (el, options) => new TotalMarketChart(el, options),
      props,
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 320)} />;
  },
);

/** A market index with its rebalancing days; see `createMarketIndex`. */
export const MarketIndexView = forwardRef<MarketIndexChart | null, MarketHistoryProps>(
  function MarketIndexView(props, ref): ReactElement {
    const { container, view } = useMarketHistory(
      (el, options) => new MarketIndexChart(el, options),
      props,
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 280)} />;
  },
);

// ───────────────────────────── market RSI ─────────────────────────────

export interface MarketRsiScatterProps
  extends CommonProps, Omit<MarketRsiScatterOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  /** E.g. the result of `marketRsi`. */
  readonly data: MarketRsiScatterData;
  readonly onSelect?: (dot: MarketRsiDot) => void;
  readonly onHover?: (dot: MarketRsiDot | null) => void;
}

/** RSI of many assets as dots; see `createMarketRsiScatter`. */
export const MarketRsiScatterView = forwardRef<MarketRsiScatter | null, MarketRsiScatterProps>(
  function MarketRsiScatterView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new MarketRsiScatter(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: MarketRsiDot }) => props.onSelect?.(p.item),
        hover: (p: { item: MarketRsiDot | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props)} />;
  },
);

export interface MarketRsiGaugeProps
  extends CommonProps, Omit<MarketRsiGaugeOptions, 'width' | 'height' | 'autoSize' | 'i18n'> {
  readonly data: SentimentGaugeData;
  readonly onSelect?: (reading: SentimentReading) => void;
  readonly onHover?: (reading: SentimentReading | null) => void;
}

/** Gauge of the average RSI; see `createMarketRsiGauge`. */
export const MarketRsiGaugeView = forwardRef<MarketRsiGauge | null, MarketRsiGaugeProps>(
  function MarketRsiGaugeView(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const options = {
      ...viewOptions(props, ['data']),
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const { container, view } = useView(
      (el) => new MarketRsiGauge(el, { ...options, autoSize: true }),
      options,
      {
        select: (p: { item: SentimentReading }) => props.onSelect?.(p.item),
        hover: (p: { item: SentimentReading | null }) => props.onHover?.(p.item),
      },
      ref,
    );
    useEffect(() => view?.setData(props.data), [view, props.data]);
    return <div ref={container} className={props.className} style={boxStyle(props, 260)} />;
  },
);

// ───────────────────────────── sparkline ─────────────────────────────

export interface SparklineProps extends Omit<SparklineOptions, 'autoSize' | 'i18n' | 'data'> {
  readonly data: SparklineData;
  readonly i18n?: I18n;
  readonly className?: string;
  readonly style?: CSSProperties;
  /** The hovered (or keyboard-focused) point, null when the pointer leaves. */
  readonly onHover?: (point: SparklineHover | null) => void;
  /** A clicked point (or Enter on a focused one). */
  readonly onSelect?: (point: SparklineHover) => void;
}

/**
 * Small chart without axes for watchlists and tables (`width` × `height` CSS px, default 100 × 28): hover to
 * scrub with a crosshair and a tooltip. An image to screen readers, labelled with its trend, low and high;
 * with `focusable` it can be scrubbed from the keyboard.
 */
export const Sparkline = forwardRef<SparklineView | null, SparklineProps>(
  function Sparkline(props, ref): ReactElement {
    const i18n = useContext(I18nContext) ?? undefined;
    const { className, style, data, onHover, onSelect, ...rest } = props;
    const options: Record<string, unknown> = {
      ...rest,
      i18n: props.i18n ?? (props.locale === undefined ? i18n : undefined),
    };
    const container = useRef<HTMLSpanElement>(null);
    const [view, setView] = useState<SparklineView | null>(null);
    const applied = useRef(options);
    const handlers = useRef({ onHover, onSelect });
    handlers.current = { onHover, onSelect };
    useImperativeHandle<SparklineView | null, SparklineView | null>(ref, () => view, [view]);
    useClientLayoutEffect(() => {
      if (!container.current) return;
      const created = new SparklineView(container.current, { ...options, data });
      applied.current = options;
      const offs = [
        created.on('hover', ({ point }) => handlers.current.onHover?.(point)),
        created.on('select', ({ point }) => handlers.current.onSelect?.(point)),
      ];
      setView(created);
      return () => {
        offs.forEach((off) => off());
        created.destroy();
        setView(null);
      };
    }, []);
    useEffect(() => {
      if (!view || shallowEqual(applied.current, options)) return;
      applied.current = options;
      view.applyOptions(options);
    });
    useEffect(() => view?.setData(data), [view, data]);
    return (
      <span
        ref={container}
        className={className}
        style={{
          display: 'inline-block',
          width: props.width ?? 100,
          height: props.height ?? 28,
          ...style,
        }}
      />
    );
  },
);
