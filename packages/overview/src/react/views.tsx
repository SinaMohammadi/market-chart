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
import type { CorrelationInput, CorrelationOptions, CorrelationResult } from '../correlation.js';
import { CorrelationMatrix } from '../correlation-matrix.js';
import type { CorrelationCell, CorrelationMatrixOptions } from '../correlation-matrix.js';
import type { DepthBook } from '../depth.js';
import { DepthChart } from '../depth-chart.js';
import type { DepthChartOptions, DepthTarget } from '../depth-chart.js';
import { HeatMapGrid } from '../heat-map-grid.js';
import type { HeatMapGridOptions, HeatMapItem, HeatMapNode } from '../heat-map-grid.js';
import { MarketMap } from '../market-map.js';
import type { MarketMapItem, MarketMapNode, MarketMapOptions } from '../market-map.js';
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
    const offs = ['select', 'hover', 'focus', 'drill'].map((event) =>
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
    applied.current = options;
    view.applyOptions(options as never);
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
