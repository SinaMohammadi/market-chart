import { safeText } from '@market-chart/core';
import type { ChartApi, OhlcBar, PaneLayerDrawContext, SeriesApi } from '@market-chart/core';
import { computeMarketStructure } from './market-structure.js';
import type {
  MarketStructure,
  MarketStructureOptions,
  StructureDirection,
} from './market-structure.js';

let counter = 0;

export interface MarketStructureLayerOptions extends MarketStructureOptions {
  /** What to draw (all by default). */
  readonly breaks?: boolean;
  readonly orderBlocks?: boolean;
  readonly fairValueGaps?: boolean;
  readonly liquidity?: boolean;
  /** Also draw zones and levels that have closed, up to where they closed (default false). */
  readonly showClosed?: boolean;
  /**
   * At most this many active order blocks, fair value gaps and liquidity levels each (the most recent ones),
   * so a trend's many unfilled gaps do not cover the chart (default 5).
   */
  readonly maxZones?: number;
  /** Analyse only the latest bars (default 2000), so very long histories stay cheap. */
  readonly lookback?: number;
  readonly bullishColor?: string;
  readonly bearishColor?: string;
  readonly fvgBullishColor?: string;
  readonly fvgBearishColor?: string;
  readonly liquidityColor?: string;
  /** Label texts (translate them for your language); defaults BOS, CHoCH, EQH, EQL. */
  readonly labels?: {
    readonly bos?: string;
    readonly choch?: string;
    readonly eqh?: string;
    readonly eql?: string;
  };
}

export interface MarketStructureHandle {
  update(options: Partial<MarketStructureLayerOptions>): void;
  /** The structure computed for the current data. */
  result(): MarketStructure;
  remove(): void;
}

const EMPTY: MarketStructure = {
  swings: [],
  breaks: [],
  orderBlocks: [],
  fairValueGaps: [],
  liquidity: [],
};

/**
 * Draws market structure on the series' pane: order blocks and fair value gaps as zones that extend until they
 * close, BOS / CHoCH lines from the broken swing to the breaking bar, and equal highs / lows until swept.
 * Recomputes when the series' data or the options change (see `computeMarketStructure` for the rules).
 */
export function addMarketStructure(
  chart: ChartApi,
  series: SeriesApi,
  initial: MarketStructureLayerOptions = {},
): MarketStructureHandle {
  let options = initial;
  const id = `market-chart/market-structure/${++counter}`;
  let cached: MarketStructure | null = null;
  // Validate the options now, so a mistake shows at the call rather than in a frame.
  computeMarketStructure([], options);
  const offData = chart.on('dataChanged', (e) => {
    if (e.series === series) cached = null;
  });

  const structure = (): MarketStructure => {
    if (cached) return cached;
    const all = series.data().filter((p): p is OhlcBar => typeof (p as OhlcBar).open === 'number');
    const lookback = Math.max(10, options.lookback ?? 2000);
    try {
      cached = computeMarketStructure(all.slice(-lookback), options);
    } catch (error) {
      console.error('[market-chart/charts] market structure', error);
      cached = EMPTY;
    }
    return cached;
  };

  /** The latest `maxZones` active items, and closed ones when `showClosed` is on, in time order. */
  const recent = <T extends { readonly to: number | null }>(items: readonly T[]): T[] => {
    const limit = Math.max(0, Math.floor(options.maxZones ?? 5));
    const active = items.filter((z) => z.to === null);
    const keep = new Set(limit === 0 ? [] : active.slice(-limit));
    return items.filter((z) => (z.to === null ? keep.has(z) : options.showClosed === true));
  };

  const colors = () => ({
    bullish: options.bullishColor ?? '#26a69a',
    bearish: options.bearishColor ?? '#ef5350',
    fvgBullish: options.fvgBullishColor ?? 'rgba(41, 98, 255, 0.16)',
    fvgBearish: options.fvgBearishColor ?? 'rgba(255, 152, 0, 0.16)',
    liquidity: options.liquidityColor ?? '#b2b5be',
  });

  /** Left and right x of something that starts at `from` and ends at `to` (null: the right edge). */
  const span = (c: PaneLayerDrawContext, from: number, to: number | null) => {
    const x0 = c.timeToX(from);
    const x1 = to === null ? c.width : c.timeToX(to);
    return x0 === null || x1 === null || x1 < 0 || x0 > c.width ? null : { x0, x1 };
  };

  const drawZones = (c: PaneLayerDrawContext): void => {
    const s = structure();
    const scaleId = series.options().priceScaleId;
    const pr = c.pixelRatio;
    const ctx = c.ctx;
    const col = colors();
    const zones = [
      ...(options.orderBlocks === false
        ? []
        : recent(s.orderBlocks).map((z) => ({
            z,
            fill: tint(z.direction, col),
            stroke: edge(z.direction, col),
          }))),
      ...(options.fairValueGaps === false
        ? []
        : recent(s.fairValueGaps).map((z) => ({
            z,
            fill: z.direction === 'bullish' ? col.fvgBullish : col.fvgBearish,
            stroke: null,
          }))),
    ];
    for (const { z, fill, stroke } of zones) {
      if (z.to !== null && !options.showClosed) continue;
      const x = span(c, z.from, z.to);
      const yTop = c.priceToY(z.top, scaleId);
      const yBottom = c.priceToY(z.bottom, scaleId);
      if (!x || yTop === null || yBottom === null) continue;
      const left = Math.round(x.x0 * pr);
      const top = Math.round(yTop * pr);
      const width = Math.max(1, Math.round(x.x1 * pr) - left);
      const height = Math.max(1, Math.round(yBottom * pr) - top);
      ctx.globalAlpha = z.to === null ? 1 : 0.45;
      ctx.fillStyle = fill;
      ctx.fillRect(left, top, width, height);
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, Math.round(pr));
        ctx.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);
      }
    }
    ctx.globalAlpha = 1;
  };

  const drawLines = (c: PaneLayerDrawContext): void => {
    const s = structure();
    const scaleId = series.options().priceScaleId;
    const pr = c.pixelRatio;
    const ctx = c.ctx;
    const col = colors();
    const labels = options.labels ?? {};
    const font = chart.options().layout.fontFamily;
    ctx.font = `${Math.round(10 * pr)}px ${font}`;
    ctx.textAlign = 'center';
    const line = (
      x0: number,
      x1: number,
      y: number,
      color: string,
      dash: readonly number[],
      text: string,
      above: boolean,
    ): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.round(pr));
      ctx.setLineDash(dash.map((d) => d * pr));
      ctx.beginPath();
      const py = Math.round(y * pr) + 0.5;
      ctx.moveTo(x0 * pr, py);
      ctx.lineTo(x1 * pr, py);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.textBaseline = above ? 'bottom' : 'top';
      // Application text drawn as plain text, without control or bidi characters.
      ctx.fillText(safeText(text), ((x0 + x1) / 2) * pr, py + (above ? -2 : 2) * pr);
    };
    if (options.breaks !== false) {
      for (const br of s.breaks) {
        const x = span(c, br.from, br.time);
        const y = c.priceToY(br.price, scaleId);
        if (!x || y === null) continue;
        const color = br.direction === 'bullish' ? col.bullish : col.bearish;
        const text = br.kind === 'bos' ? (labels.bos ?? 'BOS') : (labels.choch ?? 'CHoCH');
        // A bullish break's label sits above its line, a bearish one below.
        line(
          x.x0,
          x.x1,
          y,
          color,
          br.kind === 'bos' ? [4, 3] : [],
          text,
          br.direction === 'bullish',
        );
      }
    }
    if (options.liquidity !== false) {
      for (const level of recent(s.liquidity)) {
        if (level.to !== null && !options.showClosed) continue;
        const x = span(c, level.from, level.to);
        const y = c.priceToY(level.price, scaleId);
        if (!x || y === null) continue;
        const text = level.side === 'high' ? (labels.eqh ?? 'EQH') : (labels.eql ?? 'EQL');
        line(x.x0, x.x1, y, col.liquidity, [1, 3], text, level.side === 'high');
      }
    }
  };

  chart.use({
    id,
    version: '1.0.0',
    install(ctx) {
      ctx.addPaneLayer({
        get pane() {
          return series.options().pane;
        },
        zOrder: 'below',
        draw: drawZones,
      });
      ctx.addPaneLayer({
        get pane() {
          return series.options().pane;
        },
        zOrder: 'above',
        draw: drawLines,
      });
    },
  });

  return {
    update(patch) {
      const next = { ...options, ...patch };
      computeMarketStructure([], next);
      options = next;
      cached = null;
      chart.render();
    },
    result: structure,
    remove() {
      offData();
      if (!chart.destroyed && chart.hasPlugin(id)) chart.removePlugin(id);
    },
  };
}

function tint(direction: StructureDirection, col: { bullish: string; bearish: string }): string {
  return withAlpha(direction === 'bullish' ? col.bullish : col.bearish, 0.14);
}

function edge(direction: StructureDirection, col: { bullish: string; bearish: string }): string {
  return withAlpha(direction === 'bullish' ? col.bullish : col.bearish, 0.6);
}

/** `#rrggbb` with an alpha; other colour formats are used as given. */
function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return color;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${alpha})`;
}
