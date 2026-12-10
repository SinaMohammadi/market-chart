import type {
  ChartStyleOverrides,
  PriceScaleApi,
  PriceScaleMode,
  Unsubscribe,
} from '@market-chart/core';
import { mainSeries } from './builtins/helpers.js';
import type { ChartUi } from './chart-ui.js';
import type { ScaleSettings } from './scale-preferences.js';

/**
 * The chart overrides of the scale settings: side of the price scale, crosshair labels, time zone (with
 * `'exchange'` read as `exchangeZone`), clock, date format, closed time, session breaks and shading. Mode and
 * direction of the price scale belong to one scale and are set by `MainScaleStyler`. Empty for `{}`.
 */
export function scaleOverrides(
  settings: ScaleSettings,
  exchangeZone: string | null,
): ChartStyleOverrides {
  const layout: Record<string, unknown> = {};
  const horzLine: Record<string, unknown> = {};
  const vertLine: Record<string, unknown> = {};
  const localization: Record<string, unknown> = {};
  const timeScale: Record<string, unknown> = {};
  const rightPriceScale: Record<string, unknown> = {};
  const leftPriceScale: Record<string, unknown> = {};
  if (settings.scalePosition === 'none') {
    rightPriceScale['visible'] = false;
    leftPriceScale['visible'] = false;
  } else if (settings.scalePosition) layout['priceScaleSide'] = settings.scalePosition;
  if (settings.crosshairPriceLabel !== undefined)
    horzLine['labelVisible'] = settings.crosshairPriceLabel;
  if (settings.crosshairTimeLabel !== undefined)
    vertLine['labelVisible'] = settings.crosshairTimeLabel;
  const zone = settings.timeZone === 'exchange' ? exchangeZone : settings.timeZone;
  if (zone) localization['timeZone'] = zone;
  if (settings.clock) localization['hourCycle'] = settings.clock === '12' ? 'h12' : 'h23';
  if (settings.dateFormat) localization['dateFormat'] = settings.dateFormat;
  if (settings.closedTime !== undefined) timeScale['calendar'] = settings.closedTime;
  if (settings.sessionBreaks !== undefined) timeScale['sessionBreaks'] = settings.sessionBreaks;
  if (settings.closedShading !== undefined) timeScale['closedShading'] = settings.closedShading;
  const crosshair: Record<string, unknown> = {};
  if (Object.keys(horzLine).length) crosshair['horzLine'] = horzLine;
  if (Object.keys(vertLine).length) crosshair['vertLine'] = vertLine;
  const out: Record<string, unknown> = {};
  const groups = { layout, crosshair, localization, timeScale, rightPriceScale, leftPriceScale };
  for (const [key, value] of Object.entries(groups))
    if (Object.keys(value).length) out[key] = value;
  return out as ChartStyleOverrides;
}

/** The zone of the symbol's trading session (`capabilities.session`), or null. */
export function exchangeTimeZone(ui: ChartUi): string | null {
  try {
    return ui.capabilities.session?.value()?.timeZone ?? null;
  } catch {
    return null;
  }
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Overrides of `b` on top of those of `a`, merged group by group (for the canvas and scale settings). */
export function mergeOverrides(
  a: ChartStyleOverrides,
  b: ChartStyleOverrides,
): ChartStyleOverrides {
  const merge = (x: unknown, y: unknown): unknown => {
    if (!isPlain(x) || !isPlain(y)) return y === undefined ? x : y;
    const out: Record<string, unknown> = { ...x };
    for (const [key, value] of Object.entries(y)) out[key] = merge(x[key], value);
    return out;
  };
  return merge(a, b) as ChartStyleOverrides;
}

/** The price scale of the main series (the right scale of the first pane without one). */
export function mainPriceScale(ui: ChartUi): PriceScaleApi {
  const series = mainSeries(ui.context());
  return series ? series.priceScale() : ui.chart.priceScale('right', 0);
}

/** True when `scale` (id and pane) is the main series' price scale. */
export function isMainPriceScale(ui: ChartUi, id: string, pane: number): boolean {
  const main = mainPriceScale(ui);
  return main.id === id && main.pane === pane;
}

interface ScaleState {
  readonly mode: PriceScaleMode;
  readonly invertScale: boolean;
  readonly autoScale: boolean;
}

const SCALE_KEYS = ['mode', 'invertScale', 'autoScale'] as const;

/**
 * Sets the mode, direction and auto scaling of the main series' price scale from the preferences. The
 * application's own values are read before the first change and put back when the user's are removed. A value
 * is applied only when the user's choice changes, so other settings never undo a scale the user dragged. With
 * default preferences it touches nothing.
 */
export class MainScaleStyler {
  private readonly offs: Unsubscribe[] = [];
  /** The scale and the application's values, once a user value was applied. */
  private own: { readonly scale: PriceScaleApi; readonly state: ScaleState } | null = null;
  /** The user's values applied last. */
  private applied: Partial<ScaleState> = {};
  private destroyed = false;

  constructor(
    private readonly ui: ChartUi,
    private readonly report: (error: unknown, where: string) => void,
  ) {
    const update = (): void => this.update();
    this.offs.push(
      ui.preferences.on('change', update),
      ui.chart.on('seriesAdded', update),
      ui.chart.on('seriesRemoved', update),
    );
    this.update();
  }

  update(): void {
    if (this.destroyed || this.ui.chart.destroyed) return;
    const prefs = this.ui.preferences.get().scales;
    const wanted: Partial<ScaleState> = {
      mode: prefs.priceScaleMode,
      invertScale: prefs.invertScale,
      autoScale: prefs.autoScale,
    };
    const any = SCALE_KEYS.some((key) => wanted[key] !== undefined);
    if (!any && !this.own) return;
    try {
      const scale = mainPriceScale(this.ui);
      // The main series moved to another scale: the old one gets the application's values back.
      if (this.own && (this.own.scale.id !== scale.id || this.own.scale.pane !== scale.pane)) {
        this.set(this.own.scale, this.own.state, SCALE_KEYS);
        this.own = null;
        this.applied = {};
      }
      if (!this.own) {
        if (!any) return;
        const current = scale.options();
        this.own = {
          scale,
          state: {
            mode: current.mode,
            invertScale: current.invertScale,
            autoScale: current.autoScale,
          },
        };
      }
      const own = this.own.state;
      const target: ScaleState = {
        mode: wanted.mode ?? own.mode,
        invertScale: wanted.invertScale ?? own.invertScale,
        autoScale: wanted.autoScale ?? own.autoScale,
      };
      this.set(
        scale,
        target,
        SCALE_KEYS.filter((key) => wanted[key] !== this.applied[key]),
      );
      this.applied = wanted;
      if (!any) {
        this.own = null;
        this.applied = {};
      }
    } catch (error) {
      this.report(error, 'priceScale');
    }
  }

  private set(scale: PriceScaleApi, state: ScaleState, keys: readonly (keyof ScaleState)[]): void {
    const current = scale.options();
    const patch: Record<string, unknown> = {};
    for (const key of keys) if (current[key] !== state[key]) patch[key] = state[key];
    if (Object.keys(patch).length) scale.applyOptions(patch);
  }

  destroy(): void {
    this.destroyed = true;
    for (const off of this.offs.splice(0)) off();
  }
}
