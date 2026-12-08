import type { ActionContext, UiActionDefinition } from '../types.js';
import { downloadFile, safeText, seriesCsv } from '../util.js';
import {
  ERASER,
  RULER,
  drawingToolItems,
  favoriteToolItems,
  indicatorItems,
  mainSeries,
  toolIcon,
} from './helpers.js';

function fullscreenElement(ctx: ActionContext): HTMLElement {
  return (
    ctx.capabilities.fullscreenElement?.() ??
    ctx.chart.element().parentElement ??
    ctx.chart.element()
  );
}

function isFullscreen(): boolean {
  return !!(globalThis as { document?: Document }).document?.fullscreenElement;
}

/** Header actions (some also appear in context menus; see `chartActions`). */
export function headerActions(): UiActionDefinition[] {
  return [
    {
      id: 'header.symbol',
      label: 'header.symbol',
      icon: 'search',
      locations: ['header'],
      section: 'left',
      group: 'symbol',
      order: 10,
      // A plain select over the `symbol` capability, or over a static `symbols.list()`. The symbol-search
      // feature replaces it with its own dropdown and search button.
      isVisible: ({ ui, capabilities }) =>
        !ui.symbols && (!!capabilities.symbol || !!capabilities.symbols?.list),
      options: ({ capabilities }) => {
        const { symbol, symbols } = capabilities;
        if (symbol) return symbol.options?.() ?? [{ value: symbol.value(), label: symbol.value() }];
        const list = symbols!.list!().map((item) => ({
          value: item.symbol,
          label: safeText(item.symbol, 64),
        }));
        const current = symbols!.value();
        return list.some((c) => c.value === current)
          ? list
          : [{ value: current, label: safeText(current, 64) }, ...list];
      },
      value: ({ capabilities }) => (capabilities.symbol ?? capabilities.symbols!).value(),
      select: ({ capabilities }, value) =>
        (capabilities.symbol ?? capabilities.symbols!).set(value),
    },
    {
      id: 'header.compare',
      label: 'header.compare',
      icon: 'compare',
      locations: ['header'],
      section: 'left',
      group: 'symbol',
      order: 20,
      requires: ['compare'],
      // With symbol search and `compare.add`, the search opens in compare mode; otherwise the app's dialog.
      isVisible: ({ ui, capabilities }) =>
        !!capabilities.compare!.open || (!!capabilities.compare!.add && !!ui.symbols),
      run: ({ ui, capabilities }) => {
        if (capabilities.compare!.add && ui.symbols) ui.symbols.open({ purpose: 'compare' });
        else capabilities.compare!.open?.();
      },
    },
    {
      id: 'header.indicators',
      label: 'header.indicators',
      icon: 'indicator',
      locations: ['header', 'sidebar'],
      section: 'left',
      group: 'studies',
      order: 40,
      requires: ['indicators'],
      kind: 'menu',
      searchable: true,
      submenu: indicatorItems,
    },
    {
      id: 'header.drawingTools',
      label: 'header.drawingTools',
      icon: 'pencil',
      locations: ['header'],
      section: 'left',
      group: 'studies',
      order: 50,
      defaultVisible: false,
      requires: ['drawings'],
      kind: 'menu',
      searchable: true,
      submenu: drawingToolItems,
    },
    {
      id: 'header.undo',
      label: 'header.undo',
      icon: 'undo',
      locations: ['header'],
      section: 'left',
      group: 'history',
      order: 60,
      shortcut: 'Mod+Z',
      requires: ['drawings'],
      isEnabled: ({ capabilities }) => capabilities.drawings!.canUndo(),
      run: ({ capabilities }) => capabilities.drawings!.undo(),
    },
    {
      id: 'header.redo',
      label: 'header.redo',
      icon: 'redo',
      locations: ['header'],
      section: 'left',
      group: 'history',
      order: 70,
      shortcut: 'Mod+Shift+Z',
      requires: ['drawings'],
      isEnabled: ({ capabilities }) => capabilities.drawings!.canRedo(),
      run: ({ capabilities }) => capabilities.drawings!.redo(),
    },
    {
      id: 'header.saveLayout',
      label: 'header.saveLayout',
      icon: 'save',
      locations: ['header'],
      section: 'right',
      group: 'layout',
      order: 10,
      shortcut: 'Mod+S',
      requires: ['saveLayout'],
      run: ({ capabilities }) => capabilities.saveLayout!(),
    },
    {
      id: 'header.loadWorkspace',
      label: 'header.loadWorkspace',
      icon: 'folder',
      locations: ['header'],
      section: 'right',
      group: 'layout',
      order: 20,
      requires: ['loadWorkspace'],
      run: ({ capabilities }) => capabilities.loadWorkspace!(),
    },
    {
      id: 'header.language',
      label: 'header.language',
      icon: 'globe',
      locations: ['header'],
      section: 'right',
      group: 'preferences',
      order: 20,
      options: ({ i18n }) => i18n.locales().map((l) => ({ value: l.code, label: l.name })),
      value: ({ i18n }) => i18n.locale,
      select: ({ ui }, value) => {
        ui.preferences.update({ locale: value });
      },
    },
    {
      id: 'header.settings',
      label: 'header.settings',
      icon: 'settings',
      locations: ['header', 'sidebar'],
      section: 'right',
      group: 'preferences',
      order: 30,
      requires: ['openSettings'],
      run: ({ capabilities }) => capabilities.openSettings!(),
    },
    {
      id: 'header.screenshot',
      label: 'header.screenshot',
      icon: 'camera',
      locations: ['header'],
      section: 'right',
      group: 'export',
      order: 10,
      shortcut: 'Alt+S',
      run: async ({ chart, capabilities }) => {
        const blob = await new Promise<Blob | null>((resolve) =>
          chart.takeScreenshot().toBlob(resolve, 'image/png'),
        );
        if (!blob) throw new Error('the chart image could not be created');
        downloadFile('chart.png', blob, capabilities);
      },
    },
    {
      id: 'header.export',
      label: 'header.export',
      icon: 'download',
      locations: ['header'],
      section: 'right',
      group: 'export',
      order: 20,
      defaultVisible: false,
      kind: 'menu',
      submenu: (ctx) => [
        {
          id: 'image',
          label: 'menu.exportImage',
          icon: 'image',
          run: () => ctx.ui.actions.execute('header.screenshot', 'header'),
        },
        {
          id: 'data',
          label: 'menu.exportData',
          icon: 'download',
          disabled: !mainSeries(ctx),
          run: () => {
            const series = mainSeries(ctx);
            if (series)
              downloadFile(
                `chart-data-${series.id}.csv`,
                new Blob([seriesCsv(series)], { type: 'text/csv' }),
                ctx.capabilities,
              );
          },
        },
      ],
    },
    {
      id: 'header.fullscreen',
      label: (ctx) => ctx.t(isFullscreen() ? 'header.exitFullscreen' : 'header.fullscreen'),
      icon: 'fullscreen',
      locations: ['header'],
      section: 'right',
      group: 'export',
      order: 30,
      isActive: () => isFullscreen(),
      run: async (ctx) => {
        const doc = (globalThis as { document?: Document }).document;
        if (!doc) return;
        if (doc.fullscreenElement) await doc.exitFullscreen();
        else await fullscreenElement(ctx).requestFullscreen();
      },
    },
  ];
}

/** Sidebar: cursor modes, every drawing tool (grouped by category), magnet, and chart tools. */
export function sidebarActions(): UiActionDefinition[] {
  return [
    {
      id: 'sidebar.cursor',
      label: 'sidebar.cursor',
      icon: 'cursor',
      locations: ['sidebar'],
      group: 'cursors',
      order: 10,
      shortcut: 'Escape',
      requires: ['drawings'],
      isActive: ({ capabilities, chart }) =>
        capabilities.drawings!.activeTool() === null && chart.options().crosshair.mode === 'hidden',
      run: ({ capabilities, chart }) => {
        capabilities.drawings!.setActiveTool(null);
        chart.applyOptions({ crosshair: { mode: 'hidden' } });
      },
    },
    {
      id: 'sidebar.crosshair',
      label: 'sidebar.crosshair',
      icon: 'crosshair',
      locations: ['sidebar'],
      group: 'cursors',
      order: 20,
      isActive: ({ capabilities, chart }) =>
        (capabilities.drawings?.activeTool() ?? null) === null &&
        chart.options().crosshair.mode !== 'hidden',
      run: ({ capabilities, chart }) => {
        capabilities.drawings?.setActiveTool(null);
        if (chart.options().crosshair.mode === 'hidden')
          chart.applyOptions({ crosshair: { mode: 'normal' } });
      },
    },
    {
      id: 'sidebar.favorites',
      label: 'sidebar.favorites',
      icon: 'star',
      locations: ['sidebar'],
      group: 'favorites',
      order: 40,
      requires: ['drawings'],
      // Managers from drawing-tools before 0.6 have no favourites.
      isVisible: ({ capabilities }) => typeof capabilities.drawings!.favoriteTools === 'function',
      submenu: favoriteToolItems,
    },
    ...drawingToolActions(),
    {
      id: 'sidebar.magnet',
      label: 'sidebar.magnet',
      icon: 'magnet',
      locations: ['sidebar'],
      group: 'drawing-options',
      order: 900,
      requires: ['drawings'],
      isActive: ({ capabilities }) => capabilities.drawings!.magnet() !== 'off',
      run: ({ capabilities }) =>
        capabilities.drawings!.setMagnet(
          capabilities.drawings!.magnet() === 'off' ? 'weak' : 'off',
        ),
    },
    {
      id: 'sidebar.lockAll',
      label: 'sidebar.lockAll',
      icon: 'drawings-lock',
      locations: ['sidebar'],
      group: 'drawing-options',
      order: 903,
      requires: ['drawings'],
      isVisible: ({ capabilities }) =>
        typeof capabilities.drawings!.setDrawingsLocked === 'function',
      isActive: ({ capabilities }) => capabilities.drawings!.drawingsLocked(),
      run: ({ capabilities }) =>
        capabilities.drawings!.setDrawingsLocked(!capabilities.drawings!.drawingsLocked()),
    },
    {
      id: 'sidebar.hideAll',
      label: 'sidebar.hideAll',
      icon: 'drawings-hide',
      locations: ['sidebar'],
      group: 'drawing-options',
      order: 906,
      requires: ['drawings'],
      isVisible: ({ capabilities }) =>
        typeof capabilities.drawings!.setDrawingsHidden === 'function',
      isActive: ({ capabilities }) => capabilities.drawings!.drawingsHidden(),
      run: ({ capabilities }) =>
        capabilities.drawings!.setDrawingsHidden(!capabilities.drawings!.drawingsHidden()),
    },
    {
      id: 'sidebar.removeAll',
      label: 'sidebar.removeAll',
      icon: 'trash',
      locations: ['sidebar'],
      group: 'drawing-options',
      order: 910,
      requires: ['drawings'],
      isEnabled: ({ capabilities }) => capabilities.drawings!.list().length > 0,
      confirm: (ctx) =>
        ctx.t('drawing.deleteConfirm', { count: ctx.capabilities.drawings!.list().length }),
      run: ({ capabilities }) => capabilities.drawings!.clear(),
    },
    ...panelAction('watchlist', 'sidebar.watchlist', 'list', 1000),
    ...panelAction('objectTree', 'sidebar.objectTree', 'tree', 1010),
    ...panelAction('dataWindow', 'sidebar.dataInspector', 'database', 1020),
    ...panelAction('alerts', 'sidebar.alerts', 'bell', 1030),
  ];
}

function panelAction(
  panel: string,
  label: string,
  icon: string,
  order: number,
): UiActionDefinition[] {
  return [
    {
      id: `sidebar.${panel}`,
      label,
      icon,
      locations: ['sidebar', 'header'],
      section: 'right',
      group: 'panels',
      order,
      requires: ['panels'],
      isVisible: ({ capabilities }) => !!capabilities.panels?.[panel],
      isActive: ({ capabilities }) => capabilities.panels?.[panel]?.isOpen() === true,
      run: ({ capabilities }) => capabilities.panels![panel]!.toggle(),
    },
  ];
}

/**
 * One action per drawing tool of the built-in registry, grouped by category (the sidebar shows each group as
 * a flyout). Tools only call `DrawingManager.setActiveTool`, so all tool logic stays in drawing-tools.
 * Custom tools registered later get actions through `ui.actions.register` or `toolAction()`.
 */
const TOOLS: readonly [string, string][] = [
  ['trend-line', 'lines'],
  ['ray', 'lines'],
  ['extended-line', 'lines'],
  ['arrow', 'lines'],
  ['horizontal-line', 'lines'],
  ['horizontal-ray', 'lines'],
  ['vertical-line', 'lines'],
  ['info-line', 'lines'],
  ['trend-angle', 'lines'],
  ['cross-line', 'lines'],
  ['path', 'lines'],
  ['parallel-channel', 'shapes'],
  ['rectangle', 'shapes'],
  ['circle', 'shapes'],
  ['ellipse', 'shapes'],
  ['flat-top-bottom', 'shapes'],
  ['disjoint-channel', 'shapes'],
  ['triangle', 'shapes'],
  ['rotated-rectangle', 'shapes'],
  ['polyline', 'shapes'],
  ['arc', 'shapes'],
  ['curve', 'shapes'],
  ['double-curve', 'shapes'],
  ['brush', 'freehand'],
  ['highlighter', 'freehand'],
  ['fib-retracement', 'fibonacci'],
  ['fib-extension', 'fibonacci'],
  ['fib-fan', 'fibonacci'],
  ['fib-channel', 'fibonacci'],
  ['fib-time-zones', 'fibonacci'],
  ['fib-arcs', 'fibonacci'],
  ['fib-wedge', 'fibonacci'],
  ['speed-resistance-fan', 'fibonacci'],
  ['speed-resistance-arcs', 'fibonacci'],
  ['fib-circles', 'fibonacci'],
  ['fib-spiral', 'fibonacci'],
  ['fib-trend-time', 'fibonacci'],
  ['gann-fan', 'gann'],
  ['gann-box', 'gann'],
  ['pitchfork', 'patterns'],
  ['schiff-pitchfork', 'patterns'],
  ['inside-pitchfork', 'patterns'],
  ['pitchfan', 'patterns'],
  ['regression-channel', 'patterns'],
  ['elliott-impulse', 'patterns'],
  ['elliott-correction', 'patterns'],
  ['cyclic-lines', 'patterns'],
  ['time-cycles', 'patterns'],
  ['sine-line', 'patterns'],
  ['xabcd-pattern', 'patterns'],
  ['cypher-pattern', 'patterns'],
  ['abcd-pattern', 'patterns'],
  ['three-drives-pattern', 'patterns'],
  ['head-and-shoulders', 'patterns'],
  ['triangle-pattern', 'patterns'],
  ['text', 'annotations'],
  ['note', 'annotations'],
  ['callout', 'annotations'],
  ['price-label', 'annotations'],
  ['anchored-text', 'annotations'],
  ['comment', 'annotations'],
  ['signpost', 'annotations'],
  ['flag-mark', 'annotations'],
  ['arrow-mark-up', 'annotations'],
  ['arrow-mark-down', 'annotations'],
  ['price-note', 'annotations'],
  ['long-position', 'measure'],
  ['short-position', 'measure'],
  ['price-range', 'measure'],
  ['date-range', 'measure'],
  ['date-price-range', 'measure'],
  ['bars-pattern', 'measure'],
  ['projection', 'measure'],
  ['forecast', 'measure'],
  ['anchored-vwap', 'measure'],
  ['anchored-volume-profile', 'measure'],
];

export function toolAction(type: string, category: string, order: number): UiActionDefinition {
  return {
    id: `tool.${type}`,
    label: (ctx) =>
      ctx.i18n.has(`tool.${type}`)
        ? ctx.t(`tool.${type}`)
        : (ctx.capabilities.drawings?.tools().find((t) => t.type === type)?.name ?? type),
    icon: toolIcon(type),
    locations: ['sidebar'],
    group: `tools.${category}`,
    order,
    requires: ['drawings'],
    isVisible: ({ capabilities }) => capabilities.drawings!.tools().some((t) => t.type === type),
    isActive: ({ capabilities }) => capabilities.drawings!.activeTool() === type,
    run: ({ capabilities }) =>
      capabilities.drawings!.setActiveTool(
        capabilities.drawings!.activeTool() === type ? null : type,
      ),
  };
}

/**
 * The eraser: a manager mode, not a registered tool, so it has its own action at the end of the freehand
 * group. While it is active, presses and drags remove the unlocked drawings they touch.
 */
function eraserAction(order: number): UiActionDefinition {
  return {
    id: 'tool.eraser',
    label: 'tool.eraser',
    icon: toolIcon(ERASER),
    locations: ['sidebar'],
    group: 'tools.freehand',
    order,
    requires: ['drawings'],
    isActive: ({ capabilities }) => capabilities.drawings!.activeTool() === ERASER,
    run: ({ capabilities }) =>
      capabilities.drawings!.setActiveTool(
        capabilities.drawings!.activeTool() === ERASER ? null : ERASER,
      ),
  };
}

/**
 * The measure ruler: a manager mode at the end of the measure group. While it is active, a press-drag shows
 * the price change, bars and time (with a mouse, Shift+drag does the same without it).
 */
function rulerAction(order: number): UiActionDefinition {
  return {
    id: 'tool.ruler',
    label: 'tool.ruler',
    icon: toolIcon(RULER),
    locations: ['sidebar'],
    group: 'tools.measure',
    order,
    requires: ['drawings'],
    isActive: ({ capabilities }) => capabilities.drawings!.activeTool() === RULER,
    run: ({ capabilities }) =>
      capabilities.drawings!.setActiveTool(
        capabilities.drawings!.activeTool() === RULER ? null : RULER,
      ),
  };
}

/**
 * A favourite tool's own sidebar button (registered by `ChartUi` for each of the manager's favourite tools),
 * after the favourites star.
 */
export function favoriteToolAction(type: string, index: number): UiActionDefinition {
  return {
    ...toolAction(type, 'favorites', 41 + index / 1000),
    id: `favorite.${type}`,
    group: 'favorites',
    isVisible: ({ capabilities }) =>
      type === ERASER ||
      type === RULER ||
      capabilities.drawings!.tools().some((t) => t.type === type),
  };
}

function drawingToolActions(): UiActionDefinition[] {
  return [
    ...TOOLS.map(([type, category], i) => toolAction(type, category, 100 + i)),
    eraserAction(100 + TOOLS.length),
    rulerAction(101 + TOOLS.length),
  ];
}
