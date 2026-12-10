import type { PriceScaleMode } from '@market-chart/core';
import type { ActionContext, SubmenuItem, UiActionDefinition } from '../types.js';
import { copyText } from '../util.js';
import { formatPrice, formatTime } from './helpers.js';
import { isMainPriceScale } from '../scale-style.js';
import { canShiftSeries, paneChoices, shiftSeries } from './objects.js';

/** `ALIGN_EDGES` of drawing-tools (ui only imports its types). */
const ALIGN_EDGES = ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const;

const POINT = ['candlestick', 'series'] as const;
const DRAWING = ['drawing', 'drawingHandle'] as const;

/** Price under the pointer, or the point's close/value. */
function pointPrice(ctx: ActionContext): number | null {
  const target = ctx.target;
  if (!target) return null;
  if (target.price !== null && Number.isFinite(target.price)) return target.price;
  const p = target.point as { close?: number; value?: number } | undefined;
  return p?.close ?? p?.value ?? null;
}

export function pointActions(): UiActionDefinition[] {
  return [
    {
      id: 'point.viewOhlc',
      label: 'point.viewOhlc',
      icon: 'info',
      category: 'point',
      targets: POINT,
      locations: ['contextMenu'],
      order: 10,
      submenu: (ctx) => {
        const target = ctx.target!;
        const p = target.point as {
          time: number;
          open?: number;
          high?: number;
          low?: number;
          close?: number;
          value?: number;
          volume?: number;
        };
        const rows: SubmenuItem[] = [];
        const price = (v: number) => formatPrice(ctx, v, target.series);
        for (const key of ['open', 'high', 'low', 'close', 'value'] as const) {
          const v = p[key];
          if (typeof v === 'number')
            rows.push({
              id: key,
              label: `point.${key}`,
              labelValues: { value: price(v) },
              info: true,
            });
        }
        if (typeof p.volume === 'number')
          rows.push({
            id: 'volume',
            label: 'point.volume',
            labelValues: { value: ctx.i18n.formatNumber(p.volume) },
            info: true,
          });
        rows.push({
          id: 'time',
          label: 'point.time',
          labelValues: { value: formatTime(ctx, p.time) },
          info: true,
        });
        return rows;
      },
    },
    {
      id: 'point.copyPrice',
      label: 'point.copyPrice',
      labelValues: (ctx) => ({ value: formatPrice(ctx, pointPrice(ctx) ?? 0, ctx.target?.series) }),
      icon: 'copy',
      category: 'point',
      targets: [...POINT, 'chart', 'pane'],
      locations: ['contextMenu'],
      order: 20,
      isEnabled: (ctx) => pointPrice(ctx) !== null,
      run: async (ctx) => {
        // The plain number (not localized digits), so it pastes into spreadsheets and order forms.
        const format = ctx.target?.series?.options().priceFormat;
        const precision =
          format && format.type !== 'volume' && 'precision' in format ? (format.precision ?? 2) : 2;
        await copyText(pointPrice(ctx)!.toFixed(precision), ctx.capabilities);
        ctx.ui.notify(ctx.t('common.copied'));
      },
    },
    {
      id: 'point.copyTimestamp',
      label: 'point.copyTimestamp',
      icon: 'clock',
      category: 'point',
      targets: POINT,
      locations: ['contextMenu'],
      order: 30,
      isEnabled: (ctx) => ctx.target?.time !== null,
      run: async (ctx) => {
        await copyText(new Date(ctx.target!.time!).toISOString(), ctx.capabilities);
        ctx.ui.notify(ctx.t('common.copied'));
      },
    },
    {
      id: 'point.horizontalLine',
      label: 'point.horizontalLine',
      labelValues: (ctx) => ({ value: formatPrice(ctx, pointPrice(ctx) ?? 0, ctx.target?.series) }),
      icon: 'tool-hline',
      category: 'point',
      targets: [...POINT, 'chart', 'pane'],
      locations: ['contextMenu'],
      order: 40,
      requires: ['drawings'],
      isVisible: (ctx) => ctx.target?.price !== null && ctx.target?.time !== null,
      run: (ctx) => {
        const target = ctx.target!;
        const series =
          target.series ?? ctx.chart.series().find((s) => s.options().pane === (target.pane ?? 0));
        if (!series) return;
        ctx.capabilities.drawings!.add({
          type: 'horizontal-line',
          seriesId: series.id,
          points: [{ time: target.time!, price: target.price! }],
        });
      },
    },
    {
      id: 'point.createAlert',
      label: 'point.createAlert',
      labelValues: (ctx) => ({ value: formatPrice(ctx, pointPrice(ctx) ?? 0, ctx.target?.series) }),
      icon: 'bell',
      category: 'point',
      targets: [...POINT, 'chart', 'priceAxis'],
      locations: ['contextMenu'],
      order: 50,
      requires: ['alerts'],
      // With the price-actions feature, 'Create alert at…' is in the 'At this price' category instead.
      isVisible: (ctx) => !ctx.ui.priceActions,
      isEnabled: (ctx) => pointPrice(ctx) !== null,
      run: (ctx) =>
        ctx.capabilities.alerts!.create({
          price: pointPrice(ctx)!,
          time: ctx.target?.time ?? null,
          ...(ctx.target?.series ? { series: ctx.target.series } : {}),
        }),
    },
    {
      id: 'point.inspect',
      label: 'point.inspect',
      icon: 'search',
      category: 'point',
      targets: [...POINT, 'indicator'],
      locations: ['contextMenu'],
      order: 60,
      requires: ['inspect'],
      run: (ctx) => ctx.capabilities.inspect!(ctx.target!),
    },
  ];
}

export function drawingActions(): UiActionDefinition[] {
  const selected = (ctx: ActionContext): string[] => {
    const drawings = ctx.capabilities.drawings!;
    const selection = drawings.selection();
    const id = ctx.target?.drawing?.id;
    return id && !selection.includes(id) ? [id] : [...selection];
  };
  const current = (ctx: ActionContext) =>
    ctx.target?.drawing ? ctx.capabilities.drawings!.get(ctx.target.drawing.id) : undefined;
  const base = {
    targets: DRAWING,
    locations: ['contextMenu'] as const,
    requires: ['drawings'] as const,
  };
  return [
    {
      ...base,
      id: 'drawing.edit',
      label: 'drawing.edit',
      icon: 'edit',
      category: 'drawing',
      order: 10,
      requires: ['drawings', 'editDrawingText'],
      isVisible: (ctx) => {
        const d = current(ctx);
        return (
          !!d &&
          ctx.capabilities.drawings!.tools().find((t) => t.type === d.type)?.editableText === true
        );
      },
      run: (ctx) => ctx.capabilities.editDrawingText!(current(ctx)!),
    },
    {
      ...base,
      id: 'drawing.properties',
      label: 'drawing.properties',
      icon: 'sliders',
      category: 'drawing',
      order: 20,
      requires: ['drawings', 'drawingProperties'],
      run: (ctx) => ctx.capabilities.drawingProperties!(current(ctx)!),
    },
    {
      ...base,
      id: 'drawing.duplicate',
      label: 'drawing.duplicate',
      icon: 'duplicate',
      category: 'drawing',
      order: 30,
      shortcut: 'Mod+D',
      run: (ctx) => {
        const drawings = ctx.capabilities.drawings!;
        // Managers from drawing-tools before 0.6 duplicate through the clipboard.
        if (typeof drawings.duplicate === 'function') drawings.duplicate(selected(ctx));
        else {
          drawings.copy(selected(ctx));
          drawings.paste();
        }
      },
    },
    {
      ...base,
      id: 'drawing.copy',
      label: 'drawing.copy',
      icon: 'copy',
      category: 'drawing',
      order: 40,
      run: (ctx) => ctx.capabilities.drawings!.copy(selected(ctx)),
    },
    {
      id: 'drawing.paste',
      label: 'drawing.paste',
      icon: 'paste',
      category: 'add',
      targets: [...DRAWING, 'chart', 'pane', 'candlestick', 'series'],
      locations: ['contextMenu'],
      requires: ['drawings'],
      order: 50,
      isVisible: (ctx) => ctx.capabilities.drawings!.canPaste(),
      run: (ctx) => {
        ctx.capabilities.drawings!.paste();
      },
    },
    {
      ...base,
      id: 'drawing.favorite',
      label: (ctx) =>
        ctx.t(
          ctx.capabilities.drawings!.favoriteTools().includes(current(ctx)?.type ?? '')
            ? 'drawing.unfavorite'
            : 'drawing.favorite',
        ),
      description: 'drawing.favorite',
      icon: 'star',
      category: 'drawing',
      order: 60,
      isVisible: (ctx) =>
        !!current(ctx) && typeof ctx.capabilities.drawings!.favoriteTools === 'function',
      isActive: (ctx) =>
        ctx.capabilities.drawings!.favoriteTools().includes(current(ctx)?.type ?? ''),
      run: (ctx) => {
        const drawings = ctx.capabilities.drawings!;
        const type = current(ctx)!.type;
        drawings.setFavoriteTool(type, !drawings.favoriteTools().includes(type));
      },
    },
    {
      ...base,
      id: 'drawing.templates',
      label: 'drawing.templates',
      icon: 'palette',
      category: 'drawing',
      order: 70,
      isVisible: (ctx) =>
        !!current(ctx) && typeof ctx.capabilities.drawings!.styleTemplates === 'function',
      submenu: (ctx) => {
        const drawings = ctx.capabilities.drawings!;
        const drawing = current(ctx)!;
        // Templates are per tool: they go on the selected drawings of this drawing's tool.
        const sameTool = () =>
          selected(ctx).filter((id) => drawings.get(id)?.type === drawing.type);
        const items: SubmenuItem[] = drawings.styleTemplates(drawing.type).map((t, i) => ({
          id: `template-${i}`,
          label: t.name,
          run: () => drawings.setStyle(t.style, sameTool()),
        }));
        items.push(
          {
            id: 'set-default',
            label: 'template.setDefault',
            separatorBefore: items.length > 0,
            run: () => drawings.setToolStyle(drawing.type, drawing.style),
          },
          {
            id: 'reset-default',
            label: 'template.resetDefault',
            disabled: Object.keys(drawings.toolStyle(drawing.type)).length === 0,
            run: () => drawings.setToolStyle(drawing.type, null),
          },
        );
        return items;
      },
    },
    {
      ...base,
      id: 'drawing.align',
      label: 'drawing.align',
      icon: 'align',
      category: 'drawing-arrange',
      order: 45,
      isVisible: (ctx) =>
        selected(ctx).length > 1 && typeof ctx.capabilities.drawings!.align === 'function',
      submenu: (ctx) =>
        ALIGN_EDGES.map((edge) => ({
          id: edge,
          label: `align.${edge}`,
          run: () => ctx.capabilities.drawings!.align(edge, selected(ctx)),
        })),
    },
    {
      ...base,
      id: 'drawing.lock',
      label: (ctx) => ctx.t(current(ctx)?.locked ? 'drawing.unlock' : 'drawing.lock'),
      description: 'object.lockToggle',
      icon: 'lock',
      category: 'drawing-arrange',
      order: 10,
      isActive: (ctx) => current(ctx)?.locked === true,
      run: (ctx) => ctx.capabilities.drawings!.setLocked(!current(ctx)?.locked, selected(ctx)),
    },
    {
      ...base,
      id: 'drawing.visibility',
      label: (ctx) => ctx.t(current(ctx)?.visible === false ? 'drawing.show' : 'drawing.hide'),
      description: 'object.visibility',
      icon: 'eye-off',
      category: 'drawing-arrange',
      order: 20,
      run: (ctx) =>
        ctx.capabilities.drawings!.setVisible(current(ctx)?.visible === false, selected(ctx)),
    },
    {
      ...base,
      id: 'drawing.bringToFront',
      label: 'drawing.bringToFront',
      icon: 'front',
      category: 'drawing-arrange',
      order: 30,
      run: (ctx) => ctx.capabilities.drawings!.bringToFront(selected(ctx)),
    },
    {
      ...base,
      id: 'drawing.sendToBack',
      label: 'drawing.sendToBack',
      icon: 'back',
      category: 'drawing-arrange',
      order: 40,
      run: (ctx) => ctx.capabilities.drawings!.sendToBack(selected(ctx)),
    },
    {
      ...base,
      id: 'drawing.moveToPane',
      label: 'object.moveToPane',
      icon: 'move',
      category: 'drawing-arrange',
      order: 45,
      // Only panes with a series to attach the drawing to.
      isVisible: (ctx) => !!current(ctx) && ctx.chart.panes().length > 1,
      isEnabled: (ctx) => current(ctx)?.locked !== true,
      submenu: (ctx) => {
        const drawing = current(ctx)!;
        const on = ctx.chart.series().find((s) => s.id === drawing.seriesId);
        const pane = on?.options().pane ?? 0;
        return paneChoices(
          ctx,
          pane,
          (index) => {
            const series = ctx.chart.paneSeries(index)[0];
            if (series) ctx.capabilities.drawings!.update(drawing.id, { seriesId: series.id });
          },
          { newPane: false, onlyWithSeries: true },
        );
      },
    },
    {
      ...base,
      id: 'drawing.group',
      label: 'drawing.group',
      icon: 'group',
      category: 'drawing-arrange',
      order: 50,
      isVisible: (ctx) => selected(ctx).length > 1,
      run: (ctx) => {
        ctx.capabilities.drawings!.group(selected(ctx));
      },
    },
    {
      ...base,
      id: 'drawing.ungroup',
      label: 'drawing.ungroup',
      icon: 'ungroup',
      category: 'drawing-arrange',
      order: 60,
      isVisible: (ctx) => current(ctx)?.groupId != null,
      run: (ctx) => ctx.capabilities.drawings!.ungroup(selected(ctx)),
    },
    {
      ...base,
      id: 'drawing.delete',
      label: 'drawing.delete',
      icon: 'trash',
      category: 'drawing-danger',
      shortcut: 'Delete',
      confirm: (ctx) => {
        const count = selected(ctx).length;
        return count > 1 ? ctx.t('drawing.deleteConfirm', { count }) : null;
      },
      run: (ctx) => ctx.capabilities.drawings!.remove(selected(ctx)),
    },
  ];
}

export function indicatorActions(): UiActionDefinition[] {
  const indicator = (ctx: ActionContext) => ctx.target?.indicator;
  const locked = (ctx: ActionContext) => ctx.ui.locks.isLocked(indicator(ctx));
  /** The indicator's output series in this chart. */
  const outputs = (ctx: ActionContext) => [...(indicator(ctx)?.series().values() ?? [])];
  const base = {
    targets: ['indicator'] as const,
    locations: ['contextMenu'] as const,
    requires: ['indicators'] as const,
  };
  return [
    {
      ...base,
      id: 'indicator.settings',
      label: 'indicator.settings',
      icon: 'sliders',
      category: 'indicator',
      order: 10,
      requires: ['indicators', 'indicatorSettings'],
      run: (ctx) => ctx.capabilities.indicatorSettings!(indicator(ctx)!, 'inputs'),
    },
    {
      ...base,
      id: 'indicator.appearance',
      label: 'indicator.appearance',
      icon: 'palette',
      category: 'indicator',
      order: 20,
      requires: ['indicators', 'indicatorSettings'],
      run: (ctx) => ctx.capabilities.indicatorSettings!(indicator(ctx)!, 'style'),
    },
    {
      ...base,
      id: 'indicator.duplicate',
      label: 'indicator.duplicate',
      icon: 'duplicate',
      category: 'indicator',
      order: 30,
      run: (ctx) => {
        const i = indicator(ctx)!;
        ctx.capabilities.indicators!.add(i.type, i.source, {
          params: i.params(),
          style: i.style(),
          visible: i.visible(),
        });
      },
    },
    {
      ...base,
      id: 'indicator.visibility',
      label: (ctx) =>
        ctx.t(indicator(ctx)?.visible() === false ? 'indicator.show' : 'indicator.hide'),
      description: 'object.visibility',
      icon: 'eye-off',
      category: 'indicator',
      order: 40,
      isEnabled: (ctx) => !locked(ctx),
      run: (ctx) => {
        const i = indicator(ctx)!;
        i.setVisible(!i.visible());
      },
    },
    {
      ...base,
      id: 'indicator.moveToPane',
      label: 'indicator.moveToPane',
      icon: 'move',
      category: 'indicator',
      order: 50,
      isEnabled: (ctx) => !locked(ctx),
      submenu: (ctx) => {
        const i = indicator(ctx)!;
        return paneChoices(ctx, i.pane(), (pane) =>
          i.moveToPane(pane >= ctx.chart.panes().length ? 'new' : pane),
        );
      },
    },
    {
      ...base,
      id: 'indicator.bringForward',
      label: 'object.bringForward',
      icon: 'front',
      category: 'indicator',
      order: 52,
      isEnabled: (ctx) => !locked(ctx) && canShiftSeries(ctx.chart, outputs(ctx), 1),
      run: (ctx) => shiftSeries(ctx.chart, outputs(ctx), 1),
    },
    {
      ...base,
      id: 'indicator.sendBackward',
      label: 'object.sendBackward',
      icon: 'back',
      category: 'indicator',
      order: 54,
      isEnabled: (ctx) => !locked(ctx) && canShiftSeries(ctx.chart, outputs(ctx), -1),
      run: (ctx) => shiftSeries(ctx.chart, outputs(ctx), -1),
    },
    {
      ...base,
      id: 'indicator.lock',
      label: (ctx) => ctx.t(locked(ctx) ? 'object.unlock' : 'object.lock'),
      description: 'object.lockToggle',
      icon: 'lock',
      category: 'indicator',
      order: 56,
      isActive: (ctx) => locked(ctx),
      run: (ctx) => ctx.ui.locks.setLocked(indicator(ctx)!, !locked(ctx)),
    },
    {
      ...base,
      id: 'indicator.reset',
      label: 'indicator.reset',
      icon: 'reset',
      category: 'indicator',
      order: 60,
      run: (ctx) => {
        const i = indicator(ctx)!;
        const defaults: Record<string, unknown> = {};
        for (const [key, spec] of Object.entries(i.definition.inputs)) defaults[key] = spec.default;
        i.setParams(defaults);
        i.setStyle({ outputs: {}, fillsVisible: true, levelsVisible: true });
      },
    },
    {
      ...base,
      id: 'indicator.remove',
      label: 'indicator.remove',
      icon: 'trash',
      category: 'indicator-danger',
      isEnabled: (ctx) => !locked(ctx),
      run: (ctx) => indicator(ctx)!.remove(),
    },
  ];
}

export function axisActions(): UiActionDefinition[] {
  const scale = (ctx: ActionContext) =>
    ctx.chart.priceScale(
      ctx.target?.priceScaleId ?? ctx.target?.side ?? 'right',
      ctx.target?.pane ?? 0,
    );
  /**
   * Mode and direction of the main series' scale are kept in the preferences (Scales section), so the
   * choice is saved and the dialog shows it; other scales change for this session only.
   */
  const setScale = (
    ctx: ActionContext,
    patch: { mode?: PriceScaleMode; invertScale?: boolean; autoScale?: boolean },
  ): void => {
    const target = scale(ctx);
    if (!isMainPriceScale(ctx.ui, target.id, target.pane)) {
      target.applyOptions(patch);
      return;
    }
    const scales = { ...ctx.ui.preferences.get().scales };
    if (patch.mode !== undefined) scales.priceScaleMode = patch.mode;
    if (patch.invertScale !== undefined) scales.invertScale = patch.invertScale;
    if (patch.autoScale !== undefined) scales.autoScale = patch.autoScale;
    ctx.ui.preferences.update({ scales });
  };
  /** Time axis switches are kept in the preferences (Scales section), so they hold over the dialog's. */
  const toggleTime = (
    ctx: ActionContext,
    key: 'closedTime' | 'sessionBreaks' | 'closedShading',
    current: boolean,
  ): void => {
    ctx.ui.preferences.update({ scales: { ...ctx.ui.preferences.get().scales, [key]: !current } });
  };
  const price = {
    targets: ['priceAxis'] as const,
    locations: ['contextMenu'] as const,
    category: 'axis',
  };
  return [
    {
      ...price,
      id: 'axis.resetScale',
      label: 'axis.resetScale',
      icon: 'reset',
      order: 10,
      run: (ctx) => scale(ctx).applyOptions({ autoScale: true }),
    },
    {
      ...price,
      id: 'axis.autoScale',
      label: 'axis.autoScale',
      icon: 'auto',
      order: 20,
      isActive: (ctx) => scale(ctx).options().autoScale,
      run: (ctx) => setScale(ctx, { autoScale: !scale(ctx).options().autoScale }),
    },
    {
      ...price,
      id: 'axis.invert',
      label: 'axis.invert',
      icon: 'invert',
      order: 30,
      isActive: (ctx) => scale(ctx).options().invertScale,
      run: (ctx) => setScale(ctx, { invertScale: !scale(ctx).options().invertScale }),
    },
    {
      ...price,
      id: 'axis.scaleMode',
      label: 'axis.scaleMode',
      icon: 'scale',
      order: 40,
      options: () =>
        (['normal', 'logarithmic', 'percentage', 'indexed'] as const).map((value) => ({
          value,
          label: `scaleMode.${value}`,
        })),
      value: (ctx) => scale(ctx).options().mode,
      select: (ctx, value) => setScale(ctx, { mode: value as PriceScaleMode }),
    },
    {
      ...price,
      id: 'axis.moveSide',
      label: (ctx) => ctx.t(ctx.target?.side === 'left' ? 'axis.moveRight' : 'axis.moveLeft'),
      description: 'axis.moveSide',
      icon: 'move',
      order: 50,
      // The main scale, while it is on one side.
      isVisible: (ctx) => {
        const target = scale(ctx);
        return (
          isMainPriceScale(ctx.ui, target.id, target.pane) &&
          ctx.chart.options().layout.priceScaleSide !== 'both'
        );
      },
      run: (ctx) => {
        const scales = { ...ctx.ui.preferences.get().scales };
        scales.scalePosition = ctx.target?.side === 'left' ? 'right' : 'left';
        ctx.ui.preferences.update({ scales });
      },
    },
    {
      id: 'axis.resetTime',
      label: 'axis.resetTime',
      icon: 'reset',
      category: 'axis',
      targets: ['timeAxis'],
      locations: ['contextMenu'],
      order: 10,
      run: (ctx) => ctx.chart.timeScale().reset(),
    },
    {
      id: 'axis.timeVisible',
      label: 'axis.timeVisible',
      icon: 'clock',
      category: 'axis',
      targets: ['timeAxis'],
      locations: ['contextMenu'],
      order: 20,
      isActive: (ctx) => ctx.chart.timeScale().options().timeVisible === true,
      run: (ctx) => {
        const visible = ctx.chart.timeScale().options().timeVisible === true;
        ctx.chart.timeScale().applyOptions({ timeVisible: !visible });
      },
    },
    {
      id: 'axis.calendar',
      label: 'axis.calendar',
      icon: 'ruler',
      category: 'axis',
      targets: ['timeAxis'],
      locations: ['contextMenu'],
      order: 30,
      isActive: (ctx) => ctx.chart.timeScale().options().calendar,
      run: (ctx) => toggleTime(ctx, 'closedTime', ctx.chart.timeScale().options().calendar),
    },
    {
      id: 'axis.sessionBreaks',
      label: 'axis.sessionBreaks',
      icon: 'dot',
      category: 'axis',
      targets: ['timeAxis'],
      locations: ['contextMenu'],
      order: 31,
      // Only with a trading session (the symbol's, or one set on the chart).
      isVisible: (ctx) => ctx.chart.timeScale().session() !== null,
      isActive: (ctx) => ctx.chart.timeScale().options().sessionBreaks,
      run: (ctx) => toggleTime(ctx, 'sessionBreaks', ctx.chart.timeScale().options().sessionBreaks),
    },
    {
      id: 'axis.closedShading',
      label: 'axis.closedShading',
      icon: 'eye',
      category: 'axis',
      targets: ['timeAxis'],
      locations: ['contextMenu'],
      order: 32,
      isVisible: (ctx) => ctx.chart.timeScale().session() !== null,
      isActive: (ctx) => ctx.chart.timeScale().options().closedShading,
      run: (ctx) => toggleTime(ctx, 'closedShading', ctx.chart.timeScale().options().closedShading),
    },
    {
      id: 'axis.settings',
      label: 'axis.settings',
      icon: 'settings',
      category: 'settings',
      targets: ['priceAxis', 'timeAxis'],
      locations: ['contextMenu'],
      requires: ['openSettings'],
      run: (ctx) => ctx.capabilities.openSettings!('scales'),
    },
  ];
}
