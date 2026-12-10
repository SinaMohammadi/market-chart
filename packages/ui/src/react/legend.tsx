import { useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { SeriesApi } from '@market-chart/core';
import type { IndicatorHandle } from '@market-chart/indicators';
import type { ChartUi } from '../chart-ui.js';
import { objectTarget } from '../menu.js';
import type { ContextTargetKind } from '../types.js';
import type { LegendItem } from '../legend.js';
import { Icon } from './icon.js';
import { usePreferences, useUiVersion } from './hooks.js';

/** The first output series of an indicator, for its menu (draw order, pane). */
const firstSeries = (indicator: IndicatorHandle): { series?: SeriesApi } => {
  const series = [...indicator.series().values()][0];
  return series ? { series } : {};
};

export interface ChartLegendProps {
  readonly ui: ChartUi | null;
  readonly className?: string;
}

/** Re-renders once per animation frame at most while the crosshair moves or data streams in. */
function useLegendTime(ui: ChartUi | null): { time: number | null; tick: number } {
  const [state, setState] = useState<{ time: number | null; tick: number }>({
    time: null,
    tick: 0,
  });
  useEffect(() => {
    if (!ui) return;
    let frame: number | null = null;
    let time: number | null = null;
    const raf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: () => void) => setTimeout(cb, 16) as unknown as number;
    const caf =
      typeof cancelAnimationFrame === 'function'
        ? cancelAnimationFrame
        : (id: number) => clearTimeout(id);
    const flush = (): void => {
      if (frame !== null) return;
      frame = raf(() => {
        frame = null;
        setState((s) => ({ time, tick: s.tick + 1 }));
      });
    };
    const offs = [
      ui.chart.on('crosshairMove', (e) => {
        time = e.time;
        flush();
      }),
      ui.chart.on('dataChanged', flush),
    ];
    return () => {
      offs.forEach((off) => off());
      if (frame !== null) caf(frame);
    };
  }, [ui]);
  return state;
}

/** The legend colours the user chose, as the CSS variables the stylesheet reads (only those set). */
const LEGEND_VARS = {
  upColor: '--mc-ui-legend-up',
  downColor: '--mc-ui-legend-down',
  textColor: '--mc-ui-legend-fg',
  labelColor: '--mc-ui-legend-key',
  background: '--mc-ui-legend-bg',
} as const;

function Value({
  item,
  trend = true,
  lineColor = true,
}: {
  item: LegendItem;
  /** Colour the value by the bar's direction. */
  trend?: boolean;
  /** Use the item's own colour (an indicator line's). */
  lineColor?: boolean;
}) {
  const color = lineColor ? item.color : undefined;
  return (
    <span className="mc-ui-legend-value" data-key={item.key}>
      {item.label ? <span className="mc-ui-legend-key">{item.label}</span> : null}
      <span
        className="mc-ui-legend-num"
        data-trend={trend ? item.trend : undefined}
        style={color ? { color } : undefined}
      >
        {item.text}
      </span>
    </span>
  );
}

/**
 * Legend over the chart: the hovered bar's (or last bar's) date, time, timestamp, open, high, low, close,
 * change and volume, and a row per indicator with its values and buttons to hide it, open its settings or
 * remove it. What it shows, its colours and whether values show only on hover are user preferences
 * (Settings → Legend).
 */
export function ChartLegend({ ui, className }: ChartLegendProps) {
  useUiVersion(ui);
  const preferences = usePreferences(ui);
  const { time } = useLegendTime(ui);
  const [collapsed, setCollapsed] = useState(false);
  if (!ui || !preferences?.legend.visible) return null;
  const t = ui.i18n.t.bind(ui.i18n);
  const data = ui.legend(time);
  if (!data.series) return null;
  const rtl = ui.direction === 'rtl';
  // The plot itself is not mirrored: keep clear of the price axis on the side the legend starts from.
  const offset =
    (rtl ? ui.chart.priceScale('right').width() : ui.chart.priceScale('left').width()) + 8;
  const indicatorSettings = ui.capabilities.indicatorSettings;
  const { mode, style } = preferences.legend;
  // Colours are checked when stored (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`), so they cannot add CSS.
  const vars: Record<string, string> = {};
  for (const [key, name] of Object.entries(LEGEND_VARS)) {
    const value = style[key as keyof typeof LEGEND_VARS];
    if (value) vars[name] = value;
  }
  const trend = style.trendColors !== false;
  const lineColor = style.indicatorColors !== false;
  // In the hover mode the values show only while the crosshair is on a bar; names and buttons stay.
  const values = mode !== 'hover' || data.hovered;
  /**
   * Right-click (or a long press, the Menu key or Shift+F10 on a focused button) on a row opens that row's
   * menu: the legend's for the main row, the indicator's or the compared series' for theirs.
   */
  const menuOn =
    (kind: ContextTargetKind, extra: { series?: SeriesApi; indicator?: IndicatorHandle } = {}) =>
    (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      // The keyboard opens a context menu at 0, 0 (or at the element): open it at the row instead.
      const keyboard = event.clientX === 0 && event.clientY === 0;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = keyboard ? rect.left + 8 : event.clientX;
      const y = keyboard ? rect.bottom : event.clientY;
      const touch = (event.nativeEvent as PointerEvent).pointerType === 'touch';
      const source = keyboard ? 'keyboard' : touch ? 'touch' : 'mouse';
      ui.contextMenu.open({
        x,
        y,
        source,
        target: objectTarget(kind, {
          x,
          y,
          source,
          pane: extra.series?.options().pane ?? 0,
          ...extra,
        }),
      });
    };
  return (
    <div
      className={`mc-ui-legend${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={t('legend.label')}
      data-hovered={data.hovered}
      data-mode={mode === 'hover' ? 'hover' : undefined}
      style={{ ...(rtl ? { right: offset } : { left: offset }), ...vars }}
    >
      <div
        className="mc-ui-legend-row mc-ui-legend-main"
        onContextMenu={menuOn('legend', { series: data.series })}
      >
        <span className="mc-ui-legend-title">{data.title}</span>
        {values
          ? data.timeItems.map((item) => <Value key={item.key} item={item} trend={trend} />)
          : null}
        {values
          ? data.items.map((item) => <Value key={item.key} item={item} trend={trend} />)
          : null}
        <span className="mc-ui-legend-actions">
          {ui.capabilities.openSettings ? (
            <button
              type="button"
              className="mc-ui-btn mc-ui-legend-btn"
              aria-label={t('legend.settings')}
              title={t('legend.settings')}
              onClick={() => ui.openSettings('legend')}
            >
              <Icon name="settings" size={14} />
            </button>
          ) : null}
          <button
            type="button"
            className="mc-ui-btn mc-ui-legend-btn"
            aria-label={t('indicator.hide')}
            title={t('indicator.hide')}
            onClick={() => ui.preferences.update({ legend: { visible: false } })}
          >
            <Icon name="eye-off" size={14} />
          </button>
        </span>
      </div>
      {data.comparisons.map((row) => (
        <div
          key={row.symbol}
          className="mc-ui-legend-row mc-ui-legend-compare"
          onContextMenu={menuOn('series', { series: row.series })}
        >
          <span
            className="mc-ui-legend-swatch"
            aria-hidden="true"
            style={row.color ? { background: row.color } : undefined}
          />
          <span className="mc-ui-legend-name">{row.title}</span>
          {values && row.text ? (
            <span className="mc-ui-legend-value" data-key="compare">
              <span
                className="mc-ui-legend-num"
                style={lineColor && row.color ? { color: row.color } : undefined}
              >
                {row.text}
              </span>
            </span>
          ) : null}
          {ui.capabilities.compare?.remove ? (
            <span className="mc-ui-legend-actions">
              <button
                type="button"
                className="mc-ui-btn mc-ui-legend-btn"
                aria-label={`${t('legend.removeComparison')}: ${row.title}`}
                title={t('legend.removeComparison')}
                onClick={() => ui.capabilities.compare?.remove?.(row.symbol)}
              >
                <Icon name="close" size={14} />
              </button>
            </span>
          ) : null}
        </div>
      ))}
      {data.indicators.length ? (
        <>
          {collapsed
            ? null
            : data.indicators.map((row) => (
                <div
                  key={row.indicator.id}
                  className="mc-ui-legend-row"
                  data-hidden={!row.visible || undefined}
                  onContextMenu={menuOn('indicator', {
                    indicator: row.indicator,
                    ...firstSeries(row.indicator),
                  })}
                >
                  <span className="mc-ui-legend-name">{row.label}</span>
                  {(values ? row.items : []).map((item) => (
                    <Value key={item.key} item={item} lineColor={lineColor} />
                  ))}
                  <span className="mc-ui-legend-actions">
                    <button
                      type="button"
                      className="mc-ui-btn mc-ui-legend-btn"
                      aria-pressed={!row.visible}
                      aria-label={`${t(row.visible ? 'indicator.hide' : 'indicator.show')}: ${row.label}`}
                      onClick={() => row.indicator.setVisible(!row.visible)}
                    >
                      <Icon name={row.visible ? 'eye' : 'eye-off'} size={14} />
                    </button>
                    {indicatorSettings ? (
                      <button
                        type="button"
                        className="mc-ui-btn mc-ui-legend-btn"
                        aria-label={`${t('indicator.settings')} ${row.label}`}
                        onClick={() => indicatorSettings(row.indicator, 'inputs')}
                      >
                        <Icon name="settings" size={14} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="mc-ui-btn mc-ui-legend-btn"
                      aria-label={`${t('indicator.remove')}: ${row.label}`}
                      onClick={() => row.indicator.remove()}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </span>
                </div>
              ))}
          <button
            type="button"
            className="mc-ui-btn mc-ui-legend-btn mc-ui-legend-toggle"
            aria-expanded={!collapsed}
            aria-label={`${t('header.indicators')} (${data.indicators.length})`}
            onClick={() => setCollapsed((c) => !c)}
          >
            <Icon name={collapsed ? 'expand' : 'collapse'} size={14} />
            <span className="mc-ui-legend-count">{data.indicators.length}</span>
          </button>
        </>
      ) : null}
    </div>
  );
}
