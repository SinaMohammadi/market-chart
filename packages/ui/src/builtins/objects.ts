import type { ChartApi, SeriesApi } from '@market-chart/core';
import type { ActionContext, SubmenuItem, UiActionDefinition } from '../types.js';
import { LEGEND_FIELDS } from '../preferences.js';
import { LEGEND_MODES } from '../legend-preferences.js';
import { mainSeries } from './helpers.js';

/** Targets with a time under the pointer, where the vertical cursor line can be locked. */
const TIMED = ['chart', 'pane', 'candlestick', 'series', 'indicator', 'timeAxis'] as const;
const SERIES = ['candlestick', 'series'] as const;

// ───────────────────────────── draw order ─────────────────────────────

/** Where a block of series (one series, or an indicator's outputs) sits among the other series of its pane. */
function blockPlace(chart: ChartApi, own: readonly SeriesApi[]) {
  const pane = own[0]?.options().pane ?? 0;
  const all = chart.paneSeries(pane);
  const others = all.filter((s) => !own.includes(s));
  const first = all.findIndex((s) => own.includes(s));
  // Number of other series drawn before the block.
  const before = all.slice(0, Math.max(0, first)).filter((s) => !own.includes(s)).length;
  return { others, before };
}

/** Whether the block can move one step forward (`1`, drawn later) or back (`-1`). */
export function canShiftSeries(chart: ChartApi, own: readonly SeriesApi[], delta: 1 | -1): boolean {
  if (!own.length) return false;
  const { others, before } = blockPlace(chart, own);
  const to = before + delta;
  return to >= 0 && to <= others.length;
}

/** Moves the block one step past the next other series, keeping its own series in their order. */
export function shiftSeries(chart: ChartApi, own: readonly SeriesApi[], delta: 1 | -1): void {
  if (!canShiftSeries(chart, own, delta)) return;
  const pane = own[0]!.options().pane;
  const { others, before } = blockPlace(chart, own);
  const block = chart.paneSeries(pane).filter((s) => own.includes(s));
  const to = before + delta;
  const next = [...others.slice(0, to), ...block, ...others.slice(to)];
  next.forEach((series, index) => chart.moveSeries(series, index));
}

/** Menu of panes to move to: each existing pane (the current one checked) and a new pane below. */
export function paneChoices(
  ctx: ActionContext,
  current: number,
  move: (pane: number) => void,
  options: { readonly newPane: boolean; readonly onlyWithSeries?: boolean } = { newPane: true },
): SubmenuItem[] {
  const items: SubmenuItem[] = ctx.chart
    .panes()
    .filter((pane) => !options.onlyWithSeries || ctx.chart.paneSeries(pane.index).length > 0)
    .map((pane) => ({
      id: `pane-${pane.index}`,
      label: pane.index === 0 ? 'indicator.mainPane' : 'indicator.paneN',
      labelValues: { index: pane.index + 1 },
      radio: true,
      checked: pane.index === current,
      disabled: pane.index === current,
      run: () => move(pane.index),
    }));
  if (options.newPane)
    items.push({
      id: 'new',
      label: 'indicator.newPane',
      separatorBefore: true,
      run: () => move(ctx.chart.panes().length),
    });
  return items;
}

// ───────────────────────────── cursor line ─────────────────────────────

export function crosshairActions(): UiActionDefinition[] {
  return [
    {
      id: 'crosshair.lockTime',
      label: (ctx) =>
        ctx.t(
          ctx.chart.lockedCrosshairTime() !== null ? 'crosshair.unlockTime' : 'crosshair.lockTime',
        ),
      description: 'crosshair.lockToggle',
      icon: 'tool-vline',
      category: 'view',
      targets: TIMED,
      locations: ['contextMenu'],
      order: 30,
      isVisible: (ctx) =>
        ctx.chart.lockedCrosshairTime() !== null ||
        (ctx.target?.time !== null && ctx.target?.time !== undefined),
      isActive: (ctx) => ctx.chart.lockedCrosshairTime() !== null,
      run: (ctx) =>
        ctx.chart.lockCrosshairTime(
          ctx.chart.lockedCrosshairTime() !== null ? null : (ctx.target?.time ?? null),
        ),
    },
  ];
}

// ───────────────────────────── series ─────────────────────────────

export function seriesActions(): UiActionDefinition[] {
  const series = (ctx: ActionContext): SeriesApi | undefined => ctx.target?.series;
  const locked = (ctx: ActionContext) => ctx.ui.locks.isLocked(series(ctx));
  /** Series the application shows for a compared symbol: removed through the comparison instead. */
  const compared = (ctx: ActionContext, s: SeriesApi | undefined) =>
    !!s && !!ctx.capabilities.compare?.list?.().some((c) => c.series === s);
  const base = {
    targets: SERIES,
    locations: ['contextMenu'] as const,
    category: 'series',
    isVisible: (ctx: ActionContext) => !!series(ctx),
  };
  return [
    {
      ...base,
      id: 'series.visibility',
      label: (ctx) =>
        ctx.t(series(ctx)?.options().visible === false ? 'object.show' : 'object.hide'),
      description: 'object.visibility',
      icon: 'eye-off',
      order: 10,
      isEnabled: (ctx) => !locked(ctx),
      run: (ctx) => {
        const s = series(ctx)!;
        s.applyOptions({ visible: s.options().visible === false });
      },
    },
    {
      ...base,
      id: 'series.duplicate',
      label: 'object.duplicate',
      icon: 'duplicate',
      order: 20,
      // A custom series needs the application's view to be drawn again.
      isVisible: (ctx) => !!series(ctx) && series(ctx)!.type !== 'custom',
      run: (ctx) => {
        const s = series(ctx)!;
        // A copy of the current data and options: later updates go to the original only.
        const copy = ctx.chart.addSeries(s.type as 'line', { ...s.options() } as never);
        copy.setData(s.data() as never);
      },
    },
    {
      ...base,
      id: 'series.moveToPane',
      label: 'object.moveToPane',
      icon: 'move',
      order: 30,
      isEnabled: (ctx) => !locked(ctx),
      submenu: (ctx) => {
        const s = series(ctx)!;
        return paneChoices(ctx, s.options().pane, (pane) => s.applyOptions({ pane }));
      },
    },
    {
      ...base,
      id: 'series.bringForward',
      label: 'object.bringForward',
      icon: 'front',
      order: 40,
      isEnabled: (ctx) => !locked(ctx) && canShiftSeries(ctx.chart, [series(ctx)!], 1),
      run: (ctx) => shiftSeries(ctx.chart, [series(ctx)!], 1),
    },
    {
      ...base,
      id: 'series.sendBackward',
      label: 'object.sendBackward',
      icon: 'back',
      order: 50,
      isEnabled: (ctx) => !locked(ctx) && canShiftSeries(ctx.chart, [series(ctx)!], -1),
      run: (ctx) => shiftSeries(ctx.chart, [series(ctx)!], -1),
    },
    {
      ...base,
      id: 'series.lock',
      label: (ctx) => ctx.t(locked(ctx) ? 'object.unlock' : 'object.lock'),
      description: 'object.lockToggle',
      icon: 'lock',
      order: 60,
      isActive: (ctx) => locked(ctx),
      run: (ctx) => ctx.ui.locks.setLocked(series(ctx)!, !locked(ctx)),
    },
    {
      ...base,
      id: 'series.delete',
      label: 'object.delete',
      icon: 'trash',
      category: 'series-danger',
      // The main series belongs to the application, and compared symbols are removed from their legend row.
      isVisible: (ctx) => {
        const s = series(ctx);
        return !!s && s !== mainSeries(ctx) && !compared(ctx, s);
      },
      isEnabled: (ctx) => !locked(ctx),
      confirm: 'series.deleteConfirm',
      run: (ctx) => ctx.chart.removeSeries(series(ctx)!),
    },
  ];
}

// ───────────────────────────── panes ─────────────────────────────

/** Stretch factors before a pane was maximised, per chart. */
const maximised = new WeakMap<ChartApi, { pane: number; factors: number[] }>();

export function paneActions(): UiActionDefinition[] {
  return [
    {
      id: 'pane.maximize',
      label: 'pane.maximize',
      icon: 'fullscreen',
      category: 'pane',
      targets: ['chart', 'pane'],
      locations: ['contextMenu'],
      order: 5,
      isVisible: ({ chart }) => chart.panes().length > 1,
      isActive: (ctx) => maximised.get(ctx.chart)?.pane === (ctx.target?.pane ?? 0),
      run: (ctx) => {
        const { chart } = ctx;
        const pane = ctx.target?.pane ?? 0;
        const saved = maximised.get(chart);
        const panes = chart.panes();
        if (saved) {
          panes.forEach((p, i) => p.setStretchFactor(saved.factors[i] ?? 1));
          maximised.delete(chart);
          if (saved.pane === pane) return;
        }
        const factors = panes.map((p) => p.stretchFactor());
        maximised.set(chart, { pane, factors });
        // The others keep their smallest height (`panes.minHeight`).
        panes.forEach((p) => p.setStretchFactor(p.index === pane ? 1 : 0.01));
      },
    },
  ];
}

// ───────────────────────────── legend ─────────────────────────────

export function legendActions(): UiActionDefinition[] {
  return [
    {
      id: 'legend.mode',
      label: 'legend.mode',
      icon: 'eye',
      category: 'legend',
      targets: ['legend'],
      locations: ['contextMenu'],
      order: 10,
      options: () => LEGEND_MODES.map((value) => ({ value, label: `legend.mode.${value}` })),
      value: ({ ui }) => ui.preferences.get().legend.mode,
      select: ({ ui }, value) => {
        ui.preferences.update({ legend: { mode: value as (typeof LEGEND_MODES)[number] } });
      },
    },
    {
      id: 'legend.values',
      label: 'settings.legendValuesSection',
      icon: 'list',
      category: 'legend',
      targets: ['legend'],
      locations: ['contextMenu'],
      order: 20,
      submenu: ({ ui }) => {
        const fields = ui.preferences.get().legend.fields;
        return LEGEND_FIELDS.map((field) => ({
          id: field,
          label: `legend.field.${field}`,
          checked: fields[field],
          run: () => {
            ui.preferences.update((p) => ({
              legend: { fields: { [field]: !p.legend.fields[field] } },
            }));
          },
        }));
      },
    },
  ];
}

/** Settings section for "Settings…" in a target's menu (undefined: the first section). */
export function settingsSectionOf(ctx: ActionContext): string | undefined {
  const target = ctx.target;
  if (!target) return undefined;
  switch (target.kind) {
    case 'chart':
    case 'pane':
      return 'canvas';
    case 'legend':
      return 'legend';
    case 'candlestick':
    case 'series':
      return target.series && target.series === mainSeries(ctx) ? 'series' : undefined;
    default:
      return undefined;
  }
}
