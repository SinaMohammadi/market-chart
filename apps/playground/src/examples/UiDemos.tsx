import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { CandlestickSeries, Chart, ChartProvider } from '@market-chart/react';
import { createTradingSession } from '@market-chart/core';
import type { ChartApi, OhlcBar, SeriesApi } from '@market-chart/core';
import { addHollowCandleSeries, heikinAshi } from '@market-chart/charts';
import { createLocalStorage } from '@market-chart/persistence';
import {
  UiPreferencesStore,
  copyText,
  priceFromBar,
  validateUiPreferences,
} from '@market-chart/ui';
import type {
  ChartUiCapabilities,
  MenuItemEntry,
  PriceSource,
  UiPreferences,
} from '@market-chart/ui';
import type { ToolbarComponentProps } from '@market-chart/ui/react';
import { ChartInterface, Icon, useContextMenu, usePreferences } from '@market-chart/ui/react';
import { syntheticBars } from '../data';
import { HOUR } from '@market-chart/testing';
import { useDemoChart } from './ui-common';

const bars = syntheticBars('ETHUSDT', 500);
/** The same SIMULATED bars moved so the last one opens in the hour the page loaded (for the countdown). */
const LIVE_BARS = (() => {
  const shift = Math.floor(Date.now() / HOUR) * HOUR - bars.at(-1)!.time;
  return bars.map((b) => ({ ...b, time: b.time + shift }));
})();

function useSeedStudies(demo: ReturnType<typeof useDemoChart>, seed = true) {
  // Seed an indicator and a drawing so every context-menu target is there to try.
  useEffect(() => {
    const { chart, indicators, drawings } = demo;
    if (!seed || !chart || !indicators || !drawings || indicators.list().length) return;
    const series = chart.series()[0];
    if (!series) return;
    indicators.add('sma', series, { params: { length: 30 } });
    indicators.add('rsi', series);
    const a = bars[bars.length - 80]!;
    const b = bars[bars.length - 20]!;
    drawings.add({
      type: 'trend-line',
      seriesId: series.id,
      points: [
        { time: a.time, price: a.low },
        { time: b.time, price: b.high },
      ],
    });
  }, [demo.chart, demo.indicators, demo.drawings]); // eslint-disable-line react-hooks/exhaustive-deps
}

function DemoInterface({
  demo,
  height = 520,
  style,
  ownSeries = false,
}: {
  demo: ReturnType<typeof useDemoChart>;
  height?: number;
  style?: CSSProperties;
  /** The page adds and replaces the main series itself (chart-type switching). */
  ownSeries?: boolean;
}) {
  // Studies would be left on a replaced series: none where the page switches the series itself.
  useSeedStudies(demo, !ownSeries);
  return (
    <ChartInterface ui={demo.ui} height={height} style={style}>
      <Chart ref={demo.setChart} height="100%">
        {ownSeries ? null : <CandlestickSeries data={bars} />}
      </Chart>
    </ChartInterface>
  );
}

const CHART_TYPES = [
  'candlestick',
  'heikinAshi',
  'hollowCandles',
  'bar',
  'line',
  'area',
  'baseline',
  'histogram',
] as const;

/**
 * A chart-type switcher the way an application writes one: it owns the main series, replaces it when the type
 * changes, and draws line-like types from the price source the user picks in the settings.
 */
function useChartTypes() {
  const state = useRef({
    chart: null as ChartApi | null,
    series: null as SeriesApi | null,
    type: 'candlestick' as string,
    source: 'close' as PriceSource,
  });
  const build = () => {
    const st = state.current;
    const chart = st.chart;
    if (!chart || chart.destroyed) return;
    if (st.series && chart.series().includes(st.series)) chart.removeSeries(st.series);
    const values = LIVE_BARS.map((b) => ({ time: b.time, value: priceFromBar(b, st.source) }));
    switch (st.type) {
      case 'heikinAshi':
        st.series = chart.addSeries('candlestick');
        st.series.setData(heikinAshi(LIVE_BARS));
        break;
      case 'hollowCandles':
        st.series = addHollowCandleSeries(chart);
        st.series.setData(LIVE_BARS as never);
        break;
      case 'bar':
        st.series = chart.addSeries('bar');
        st.series.setData(LIVE_BARS);
        break;
      case 'line':
      case 'area':
      case 'histogram':
        st.series = chart.addSeries(st.type);
        st.series.setData(values);
        break;
      case 'baseline':
        st.series = chart.addSeries('baseline', { baseValue: LIVE_BARS[0]!.close });
        st.series.setData(values);
        break;
      default:
        st.series = chart.addSeries('candlestick');
        st.series.setData(LIVE_BARS);
    }
  };
  const capability = useMemo<NonNullable<ChartUiCapabilities['chartType']>>(
    () => ({
      value: () => state.current.type,
      options: CHART_TYPES,
      set: (type) => {
        state.current.type = type;
        build();
      },
      setPriceSource: (source) => {
        state.current.source = source;
        if (['line', 'area', 'baseline', 'histogram'].includes(state.current.type)) build();
      },
    }),
    [],
  );
  const attach = (chart: ChartApi | null) => {
    if (state.current.chart === chart) return;
    state.current.chart = chart;
    state.current.series = null;
    build();
  };
  return { capability, attach };
}

/** Demo 2: a complete interface in Persian, mirrored for RTL (header, sidebar, menus, dialogs, canvas text). */
export function RtlExample() {
  return (
    <ChartProvider locale="fa">
      <RtlInner />
    </ChartProvider>
  );
}

function RtlInner() {
  const demo = useDemoChart({
    extra: {
      timeframe: {
        value: () => '1h',
        options: ['5m', '15m', '1h', '4h', '1D'],
        set: () => undefined,
      },
    },
  });
  useEffect(() => {
    demo.ui?.preferences.update({ localDigits: true });
  }, [demo.ui]);
  return (
    <>
      <p className="desc" dir="rtl" lang="fa">
        نوار ابزار، نوار کناری (در سمت راست)، منوی راست‌کلیک، زیرمنوها و پنجره تنظیمات همگی
        راست‌به‌چپ هستند؛ محور زمان همچنان از گذشته به آینده است و ارقام محورها فارسی‌اند. روی
        نمودار، شمع‌ها، خط روند، اندیکاتور یا محورها راست‌کلیک کنید.
      </p>
      <DemoInterface demo={demo} />
    </>
  );
}

/** Demos 4 and 5: target-aware context menus, custom actions (dynamic, submenus, plugin-owned), custom renderer. */
export function ContextMenuExample() {
  const demo = useDemoChart();
  const [custom, setCustom] = useState(false);
  const [pluginOn, setPluginOn] = useState(true);
  const ui = demo.ui;
  useEffect(() => {
    if (!ui) return;
    const offs = [
      ui.contextMenu.register({
        id: 'custom.copy-close',
        label: 'Copy close (custom action)',
        icon: 'copy',
        targets: ['candlestick'],
        category: 'point',
        order: 5,
        shortcut: 'Alt+C',
        run: async (ctx) => {
          await copyText(String((ctx.target!.point as OhlcBar).close), ctx.capabilities);
          ctx.ui.notify(`Copied ${(ctx.target!.point as OhlcBar).close}`);
        },
      }),
      ui.contextMenu.register({
        id: 'custom.bar-stats',
        label: 'Bar statistics',
        icon: 'info',
        targets: ['candlestick'],
        category: 'point',
        order: 6,
        // Dynamic items computed from the clicked bar.
        submenu: (ctx) => {
          const b = ctx.target!.point as OhlcBar;
          const range = ((b.high - b.low) / b.low) * 100;
          const body = (Math.abs(b.close - b.open) / Math.max(b.high - b.low, 1e-9)) * 100;
          return [
            { id: 'range', label: `Range ${range.toFixed(2)} %`, info: true },
            { id: 'body', label: `Body ${body.toFixed(0)} % of range`, info: true },
            { id: 'dir', label: b.close >= b.open ? 'Up bar' : 'Down bar', info: true },
          ];
        },
      }),
      ui.contextMenu.register({
        id: 'custom.only-up-bars',
        label: 'Only on up bars (visibility condition)',
        targets: ['candlestick'],
        category: 'point',
        order: 7,
        isVisible: (ctx) =>
          (ctx.target!.point as OhlcBar).close > (ctx.target!.point as OhlcBar).open,
        run: (ctx) => ctx.ui.notify('This bar closed up'),
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [ui]);
  useEffect(() => {
    if (!ui || !pluginOn) return;
    // A plugin's actions share an owner and disappear together.
    ui.registry.registerAll(
      [
        {
          id: 'plugin.mark-level',
          label: 'Mark level (plugin)',
          icon: 'tool-hline',
          targets: ['chart', 'candlestick', 'priceAxis'],
          category: 'add',
          confirm: 'Add a price line here?',
          run: (ctx) => {
            const series = ctx.chart.series()[0];
            if (series && ctx.target?.price != null)
              series.createPriceLine({
                price: ctx.target.price,
                title: 'plugin',
                color: '#f5a623',
              });
          },
        },
      ],
      { owner: 'demo-plugin' },
    );
    return () => {
      ui.actions.unregisterOwner('demo-plugin');
    };
  }, [ui, pluginOn]);
  return (
    <>
      <div className="toolbar">
        <button aria-pressed={custom} onClick={() => setCustom((c) => !c)}>
          Custom menu renderer (headless hook)
        </button>
        <button aria-pressed={pluginOn} onClick={() => setPluginOn((p) => !p)}>
          Demo plugin installed
        </button>
        <span className="desc" style={{ margin: 0 }}>
          Right-click (or long-press, or Shift+F10) on a candle, the trend line, its handles when
          selected, the SMA/RSI, the price or time axis, or the RSI pane.
        </span>
      </div>
      <ChartInterface ui={ui} height={520} contextMenu={!custom}>
        <Chart ref={demo.setChart} height="100%">
          <CandlestickSeries data={bars} />
        </Chart>
      </ChartInterface>
      {custom ? <CustomMenu demo={demo} /> : null}
      <Seed demo={demo} />
    </>
  );
}

function Seed({ demo }: { demo: ReturnType<typeof useDemoChart> }) {
  useSeedStudies(demo);
  return null;
}

/** A completely different look built on `useContextMenu`: same actions, keyboard handling and ARIA. */
function CustomMenu({ demo }: { demo: ReturnType<typeof useDemoChart> }) {
  const menu = useContextMenu(demo.ui);
  if (!menu) return null;
  const level = menu.levels[menu.levels.length - 1]!;
  return (
    <div
      style={{
        position: 'fixed',
        left: menu.state.x,
        top: menu.state.y,
        zIndex: 10000,
        background: '#fff8e1',
        color: '#3e2723',
        border: '2px solid #f5a623',
        borderRadius: 12,
        padding: 8,
        minWidth: 220,
        fontFamily: 'Georgia, serif',
      }}
      {...menu.getMenuProps(menu.levels.length - 1)}
      ref={(el) => el?.focus()}
    >
      {menu.levels.length > 1 ? (
        <button
          style={{ marginBottom: 6 }}
          onClick={() => menu.state && demo.ui?.menu.handleKey('ArrowLeft')}
        >
          ← back
        </button>
      ) : null}
      {level.entries.map((entry, i) =>
        entry.type === 'separator' ? (
          <hr key={entry.key} />
        ) : (
          <div
            key={entry.key}
            {...menu.getItemProps(level.level, i)}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              background: level.active === i ? '#ffe0b2' : undefined,
              opacity: (entry as MenuItemEntry).disabled ? 0.4 : 1,
              cursor: 'pointer',
            }}
          >
            {(entry as MenuItemEntry).checked ? '✓ ' : ''}
            {(entry as MenuItemEntry).label}
            {(entry as MenuItemEntry).children ? ' ›' : ''}
          </div>
        ),
      )}
      {menu.state.confirm ? (
        <div>
          {menu.state.confirm.message} <button onClick={() => menu.confirm(true)}>yes</button>{' '}
          <button onClick={() => menu.confirm(false)}>no</button>
        </div>
      ) : null}
    </div>
  );
}

/** A custom header component: last price, updated live. */
function LastPrice({ ui }: ToolbarComponentProps) {
  const series = ui.chart.series()[0];
  const last = series?.lastPoint() as OhlcBar | undefined;
  return (
    <span
      className="badge"
      style={{ fontVariantNumeric: 'tabular-nums' }}
      data-toolbar-item=""
      tabIndex={-1}
    >
      {last
        ? ui.i18n.formatNumber(last.close, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '—'}
    </span>
  );
}

/** Demos 6 and 7: header sections, custom actions and components, sidebar position/mode, density. */
export function ToolbarsExample() {
  const demo = useDemoChart({
    extra: {
      symbol: {
        value: () => 'ETHUSDT',
        options: () => [
          { value: 'ETHUSDT', label: 'ETHUSDT (synthetic)' },
          { value: 'BTCUSDT', label: 'BTCUSDT (synthetic)' },
        ],
        set: () => undefined,
      },
    },
  });
  const ui = demo.ui;
  const prefs = usePreferences(ui);
  useEffect(() => {
    if (!ui) return;
    const offs = [
      ui.actions.register({
        id: 'demo.last-price',
        label: 'Last price',
        locations: ['header'],
        section: 'center',
        component: LastPrice,
        run: () => undefined,
      }),
      ui.actions.register({
        id: 'demo.flip-theme',
        label: 'Flip theme (custom action)',
        icon: 'theme',
        locations: ['header', 'sidebar'],
        section: 'right',
        group: 'custom',
        shortcut: 'Alt+T',
        isActive: (ctx) => ctx.chart.theme().name === 'light',
        run: (ctx) => {
          ctx.ui.preferences.update({
            theme: ctx.chart.theme().name === 'light' ? 'dark' : 'light',
          });
        },
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [ui]);
  return (
    <>
      <div className="toolbar">
        {(['expanded', 'collapsed', 'floating', 'hidden'] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={prefs?.sidebar.mode === mode}
            onClick={() => ui?.preferences.update({ sidebar: { mode } })}
          >
            {mode}
          </button>
        ))}
        <button
          aria-pressed={prefs?.sidebar.position === 'end'}
          onClick={() =>
            ui?.preferences.update({
              sidebar: { position: prefs?.sidebar.position === 'end' ? 'start' : 'end' },
            })
          }
        >
          sidebar at the end
        </button>
        <button
          aria-pressed={prefs?.density === 'compact'}
          onClick={() =>
            ui?.preferences.update({
              density: prefs?.density === 'compact' ? 'comfortable' : 'compact',
            })
          }
        >
          compact
        </button>
        <button
          aria-pressed={prefs?.header.visible === false}
          onClick={() =>
            ui?.preferences.update({ header: { visible: !(prefs?.header.visible ?? true) } })
          }
        >
          hide header
        </button>
        <span className="desc" style={{ margin: 0 }}>
          Narrow the window to see actions move into “More actions”. Alt+T runs the custom action.
        </span>
      </div>
      <DemoInterface demo={demo} />
    </>
  );
}

/** SIMULATED trading hours (weekdays 09:30 to 16:00 in New York). */
const DEMO_SESSION = createTradingSession({
  hours: '0930-1600:12345',
  timeZone: 'America/New_York',
});

/**
 * Demo 8: user settings and action management, saved to localStorage, with export/import. The defaults for
 * new charts are a second store (the parent), so the dialog offers both scopes.
 */
export function UiSettingsExample() {
  const preferences = useMemo(() => {
    const storage = createLocalStorage<UiPreferences>({
      prefix: 'market-chart:playground:',
      validate: validateUiPreferences,
    });
    const parent = new UiPreferencesStore({
      storage,
      id: 'ui-settings-demo-defaults',
      defaults: { sidebar: { mode: 'collapsed' } },
    });
    return new UiPreferencesStore({ storage, id: 'ui-settings-demo', parent });
  }, []);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // The defaults first: a chart with nothing stored starts from them.
    void preferences
      .parent!.load()
      .then(() => preferences.load())
      .then(() => setLoaded(true));
  }, [preferences]);
  const types = useChartTypes();
  const extra = useMemo(
    () => ({
      chartType: types.capability,
      // SIMULATED symbol and interval, for the watermark that shows them.
      symbol: { value: () => 'SIM-USD', set: () => undefined },
      timeframe: { value: () => '1h', options: ['1h'], set: () => undefined },
      // SIMULATED trading hours, for the exchange time zone and the session switches of "Scales and time".
      session: { value: () => DEMO_SESSION },
    }),
    [types.capability],
  );
  const demo = useDemoChart({ preferences, extra });
  useEffect(() => types.attach(demo.chart), [demo.chart]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefs = usePreferences(demo.ui);
  return (
    <>
      <div className="toolbar">
        {(
          [
            'general',
            'series',
            'appearance',
            'canvas',
            'scales',
            'header',
            'sidebar',
            'contextMenu',
            'language',
            'shortcuts',
          ] as const
        ).map((c) => (
          <button key={c} onClick={() => demo.ui?.openSettings(c)}>
            <Icon name="settings" size={14} /> {c}
          </button>
        ))}
        <span className="badge">{loaded ? preferences.status : 'loading'}</span>
      </div>
      <div
        className="grid2"
        style={{ gridTemplateColumns: '2fr minmax(240px, 1fr)', alignItems: 'start' }}
      >
        <DemoInterface demo={demo} height={500} ownSeries />
        <pre
          className="tile"
          style={{ margin: 0, maxHeight: 500, overflow: 'auto', fontSize: 11 }}
          aria-label="Stored preferences"
        >
          {prefs ? preferences.exportJson() : ''}
        </pre>
      </div>
      <p className="desc">
        Changes show on the chart at once and are saved to localStorage when you press OK (Cancel
        brings everything back; reload the page to see saved ones restored). The dialog can edit
        this chart or the defaults for new charts. Undo, redo, Reset this section, Restore defaults,
        Export and Import are in the dialog footer. Switch the chart type in the header: each type
        keeps its own style in the Symbol section, and line-like types draw the chosen price source.
        The Chart area section sets the background, grid, crosshair, text, separators, border,
        watermark and margins, and keeps colour presets you can save, rename, delete, export and
        import.
      </p>
    </>
  );
}
