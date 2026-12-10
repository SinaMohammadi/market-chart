# @market-chart/ui

The chart interface layer:

- **Context menus** for whatever was right-clicked, long-pressed or opened from the keyboard.
- **A configurable header and sidebar**.
- **Keyboard shortcuts**.
- **A settings dialog**.
- **User preferences**, saved through `@market-chart/persistence`.

The menus and both toolbars show actions from **one action registry**. Every text comes from
`@market-chart/i18n`, and the whole interface mirrors in right-to-left languages.

| Entry                    | Contents                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@market-chart/ui`       | Headless and framework-independent: `ChartUi`, the action registry, the menu controller, layout, positioning, preferences, built-in actions, icons. No React, no DOM at import time  |
| `@market-chart/ui/react` | Client-only React renderers: `<ChartInterface>`, `<ChartHeader>`, `<ChartSidebar>`, `<ChartContextMenu>`, `<ChartSettings>`, dialogs, panels, and the headless hook `useContextMenu` |

The engine stays UI-free. `@market-chart/core` only reports _what_ was right-clicked through its
`contextMenu` event. This package decides what to offer. Drawing and indicator features call the existing
`DrawingManager` and `IndicatorManager` APIs, which are optional peer dependencies.

## Quick start (React)

```tsx
import { useMemo, useState } from 'react';
import type { ChartApi } from '@market-chart/core';
import { CandlestickSeries, Chart, ChartProvider } from '@market-chart/react';
import { getDrawingManager } from '@market-chart/drawing-tools';
import { getIndicatorManager } from '@market-chart/indicators';
import { ChartInterface, useChartUi } from '@market-chart/ui/react';

function TradingChart({ bars }) {
  const [chart, setChart] = useState<ChartApi | null>(null);
  const capabilities = useMemo(
    () =>
      chart ? { drawings: getDrawingManager(chart), indicators: getIndicatorManager(chart) } : {},
    [chart],
  );
  const ui = useChartUi(chart, { capabilities });
  return (
    <ChartInterface ui={ui} height={600}>
      <Chart ref={setChart} height="100%">
        <CandlestickSeries data={bars} />
      </Chart>
    </ChartInterface>
  );
}

export const App = () => (
  <ChartProvider locale="fa">
    {' '}
    {/* language and direction for everything below */}
    <TradingChart bars={bars} />
  </ChartProvider>
);
```

`<ChartInterface>` renders all of the following around the chart:

- header and sidebar (at the start or end of the reading direction);
- context menu;
- settings dialog;
- object tree and data window panels;
- indicator and drawing dialogs (the drawing dialog also saves, applies and deletes style templates and sets the tool's default style);
- notifications and keyboard shortcuts.

Each part can be switched off (`header`, `sidebar`, `contextMenu`, `panels`, `dialogs`) or used on its own.

Without React:

```ts
import { createChartUi } from '@market-chart/ui';

const ui = createChartUi(chart, { capabilities: { drawings, indicators } });
ui.menu.on('change', ({ state }) => renderMyMenu(state)); // render with any framework
const offKeys = ui.bindKeyboard(); // shortcuts on the chart element
```

## Capabilities

Some actions need something the application owns, such as a symbol list, a timeframe switcher or a layout
store. Those actions declare it with `requires`. **When a capability is missing, the action is hidden**, so
no menu offers something that cannot work.

```ts
ui.setCapabilities({
  symbol: { value: () => symbol, options: () => symbols, set: setSymbol },
  timeframe: { value: () => interval, options: ['5m', '1h', '1D'], set: setInterval },
  chartType: { value: () => type, options: ['candlestick', 'line'], set: setType },
  saveLayout: () => persistence.save(),
  alerts: { create: ({ price, time }) => api.createAlert(price, time) },
  inspect: (target) => console.log(target),
  clipboard: (text) => myClipboard(text), // optional overrides for side effects
  download: ({ name, blob }) => save(name, blob),
});
```

`indicators` and `drawings` are the existing managers. `session` (for example
`datafeedSession(controller)`) is the symbol's trading session: the UI then gives the indicators the session in
the time zone the user picks under Language → Session time zone (the exchange's, the chart's, this computer's,
or `applicationTimeZone` when the application sets one). `ui.session()` returns it. `<ChartInterface>` itself provides `openSettings`,
`panels`, `indicatorSettings`, `drawingProperties` and `editDrawingText`.

With a `drawings` capability, the UI passes the words drawing tools draw on the chart (bars, angle, length,
duration units, head and shoulders parts; `drawingText.*` keys) to `DrawingManager.setTexts` whenever the language changes.

## Context menus

`ContextTarget.kind` is one of `chart`, `pane`, `candlestick`, `series`, `indicator`, `drawing`,
`drawingHandle`, `priceAxis`, `timeAxis` or `legend`. The target carries the clicked time and price, and where it
applies, the series and data point, the indicator handle, the drawing, the handle index, or the axis side.

The menu opens from:

- a right-click;
- the ContextMenu key or Shift+F10;
- a touch long-press (`touchContextMenu`, default true when the UI is attached);
- a right-click or the Menu key on a legend row (the main row opens the `legend` menu, other rows the menu of
  their series or indicator).

Each target has its own built-in entries:

| Target                 | Entries                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart background, pane | copy the price at the pointer, add a horizontal line there, lock the vertical line at that bar, maximise the pane (with more than one), view, add, crosshair, theme, timeframe, chart type, export, settings                  |
| Candle, series         | the bar's values, copy price or time, horizontal line, alert (with price actions), hide or show, duplicate, move to another or a new pane, bring forward, send backward, lock, delete (not for the main or a compared series) |
| Indicator              | settings, appearance, duplicate, hide or show, move to another or a new pane, bring forward, send backward, lock, reset, remove                                                                                               |
| Drawing                | edit, properties, duplicate, copy, lock, hide, move to another pane, bring to front, send to back, group, delete                                                                                                              |
| Price scale            | reset, auto, invert, scale mode (one of four), move the scale to the other side, price labels, settings                                                                                                                       |
| Time axis              | reset, time labels, lock the vertical line, settings                                                                                                                                                                          |
| Legend                 | when the values show, which values show, hide the legend, legend settings                                                                                                                                                     |

The "… settings" entry opens the settings dialog at the section for what was clicked (canvas, symbol, legend,
scales, or the indicator's own settings). A locked object (`ui.locks.setLocked(obj, true)`, kept for the session)
cannot be hidden, moved or deleted from its menu until it is unlocked.

**Users** show, hide and reorder entries for each target in the "Context menu" settings section. The choice is
stored in the preferences as `contextMenu.hidden` (hidden everywhere), `contextMenu.hiddenIn` and
`contextMenu.order` (both keyed by target kind).

**Developers** change one target or all of them:

```ts
ui.contextMenu.remove('chart.exportData', 'legend'); // only in the legend menu; no target: everywhere
ui.contextMenu.restore('chart.exportData', 'legend');
const undo = ui.contextMenu.replace(
  'point.copyPrice',
  { id: 'app.copyQuote', label: 'Copy quote', run },
  'chart',
);
ui.contextMenu.setHidden('chart.theme', true, 'pane'); // the user's choice, saved in the preferences
ui.contextMenu.setOrder('priceAxis', ['axis.scaleMode', 'axis.resetScale']); // the rest keep their order after
ui.contextMenu.moveEntry('priceAxis', 'axis.invert', -1);
ui.contextMenu.order('priceAxis'); // the entries that can appear there, in menu order
// Open a menu yourself, for example from your own DOM:
ui.contextMenu.open({ x, y, target: objectTarget('legend', { x, y, source: 'mouse' }) });
```

A replacement takes the place, group and order of the entry it replaces. `objectTarget(kind, { x, y, source, series, indicator })` builds such a target, and `sortActions(actions, order)` puts
actions in a target's menu order.

```ts
const off = ui.contextMenu.register({
  id: 'app.copy-close',
  label: 'app.copyClose', // translation key or literal text
  icon: 'copy',
  targets: ['candlestick'],
  category: 'point', // groups separated in the menu
  order: 5,
  shortcut: 'Alt+C',
  isVisible: (ctx) => ctx.target?.point != null,
  isEnabled: (ctx) => !readOnly,
  confirm: 'app.copyCloseConfirm', // optional confirmation inside the menu
  run: async (ctx) => {
    await copyText(String(ctx.target!.point!.close), ctx.capabilities);
    ctx.ui.notify('Copied');
  },
});

ui.contextMenu.register({
  id: 'app.bar-stats',
  label: 'Bar statistics',
  targets: ['candlestick'],
  submenu: (ctx) => [
    { id: 'range', label: `Range ${range(ctx)}`, info: true },
    { id: 'more', label: 'More', children: [/* nested */] },
  ],
});

ui.contextMenu.getActions('drawing'); // actions for a target kind
ui.contextMenu.setEnabled('drawing.delete', false);
ui.contextMenu.setHidden('point.inspect', true); // user preference, persisted
ui.contextMenu.unregister('app.copy-close');
```

The default renderer behaves as follows:

- **Submenus:** nested, and the large ones (indicators, drawing tools) are searchable. Type-ahead also works.
- **Entries:** actions, check entries (`menuitemcheckbox`, with a tick) and choices of one kind
  (`menuitemradio`, with a dot; a submenu entry with `radio: true`), separators between groups, icons and each
  action's shortcut at the end of the row.
- **Keyboard:** full navigation; ←/→ are swapped in RTL.
- **Focus:** moves into the menu and is restored when it closes.
- **Closing:** on Escape, an outside click, scroll, resize or window blur.
- **Positioning:** viewport-aware and RTL-aware (opens and flips toward the start side).
- **Shortcuts:** shown in the platform's style (⌘ on Apple platforms). Letters and digits also match by
  physical key when the character does not name it (`Alt`+letter on macOS, Persian and Arabic layouts).
- **Accessibility:** ARIA menus with `aria-activedescendant`, forced colours and reduced motion are supported.

**Custom rendering.** `useContextMenu(ui)` gives the same state, keyboard handling and ARIA props for your own
markup:

```tsx
function MyMenu({ ui }) {
  const menu = useContextMenu(ui);
  if (!menu) return null;
  const level = menu.levels[menu.levels.length - 1]!;
  return (
    <ul {...menu.getMenuProps(level.level)} style={{ position: 'fixed', left: menu.state.x, top: menu.state.y }}>
      {level.entries.map((entry, i) =>
        entry.type === 'separator' ? <hr key={entry.key} /> : (
          <li key={entry.key} {...menu.getItemProps(level.level, i)}>{entry.label}</li>
        ),
      )}
    </ul>
  );
}

<ChartInterface ui={ui} contextMenu={false}>…</ChartInterface>
<MyMenu ui={ui} />
```

Outside React, use `ui.menu`, a `ContextMenuController` with `show`, `hover`, `activate`, `handleKey`,
`setQuery` and `close`, and the pure `placeMenu` and `placeSubmenu` functions.

## Header and sidebar

Header and sidebar items are actions with `locations: ['header']` or `['sidebar']`:

- **Kinds:** `button` (`run`), `toggle` (`isActive`), `select` (`options` + `value` + `select`) or `menu`
  (`submenu` as a dropdown).
- **Layout:** `section` (`left`, `center` or `right`, mirrored in RTL) and `group` (separators between
  groups).
- **Custom components:** `component`, which in React receives `ToolbarComponentProps`.

```tsx
ui.actions.register({
  id: 'app.last-price',
  label: 'Last price',
  locations: ['header'],
  section: 'center',
  component: LastPrice, // ({ ui, action, context, location }) => ReactNode
});
ui.actions.register({
  id: 'app.flip-theme',
  label: 'Flip theme',
  icon: 'theme',
  locations: ['header', 'sidebar'],
  section: 'right',
  shortcut: 'Alt+T',
  isActive: (ctx) => ctx.chart.theme().name === 'light',
  run: (ctx) =>
    ctx.ui.preferences.update({ theme: ctx.chart.theme().name === 'light' ? 'dark' : 'light' }),
});

ui.actions.override('header.screenshot', { icon: 'camera', shortcut: 'Mod+Shift+S' });
ui.actions.restore('header.screenshot');
ui.actions.unregisterOwner('my-plugin'); // everything a plugin registered
await ui.actions.execute('chart.resetView');
```

**Header.** Items have tooltips with shortcuts, and arrow keys move between them (roving focus). Items that
do not fit go into a "More" menu, taken first from the end of the start section and then from the start of
the end section.

**Sidebar.** Drawing tools are grouped by category into flyouts, and each button shows the active or last
used tool. The star lists every tool to add to or remove from the favourites, and each favourite tool gets its
own button next to it (also from a drawing's context menu). "Lock all drawings" and "Hide all drawings" toggle
the drawing manager's lock-all and hide-all modes. Panel toggles open the object tree and data window. The
sidebar has these modes:

- `expanded` (labels shown);
- `collapsed` (icons only);
- `floating` (draggable);
- `hidden`.

It sits at `start` or `end`, and below 640px it becomes a horizontal bar under the chart.

Users rearrange the toolbars in the settings dialog:

- show or hide actions;
- move actions between header and sidebar;
- change section and order with drag and drop or the arrow buttons;
- record shortcuts.

The same operations are available as `ui.setActionVisible`, `ui.moveAction` and `ui.shiftAction`.

## Legend

`<ChartInterface>` shows a legend over the chart (`legend={false}` turns it off). `<ChartLegend ui={ui} />`
renders the same legend on its own. For the hovered bar, or the last bar when the pointer is away, it shows:

- the series title (series `title`, the application's symbol, or the series type);
- **date**, **time** and **timestamp** (milliseconds since 1970, UTC);
- **open**, **high**, **low** and **close**, coloured by the bar's direction;
- **change** from the previous bar, as an amount and a percentage;
- **volume**, from the bar itself or from a separate volume histogram (`priceFormat: { type: 'volume' }`);
- a row per **indicator** with its values in the output colours;
- a row per **compared symbol** (with a `compare` capability that has `list`) with its value and a remove button.

Indicator rows have buttons to hide the indicator, open its settings and remove it. A collapse button folds
the indicator rows away. The main row has buttons to open Settings → Legend, and to hide the legend.

Settings → Legend also sets when the values show (**all the time**, or **only while pointing at a bar**: the
title row and its buttons stay) and the colours: rising and falling values (or one colour for all, with
"Colour prices by the bar's direction" off), other values, the value names and the row background, and whether
indicator values use their line colours. These are `legend.mode` and `legend.style` in the preferences
(version 5; `cleanLegendStyle` keeps the good values). Colours are checked like every other colour and reach
the page only as the CSS variables `--mc-ui-legend-up`, `--mc-ui-legend-down`, `--mc-ui-legend-fg`,
`--mc-ui-legend-key` and `--mc-ui-legend-bg`; with none set the legend looks as before.

The date and time use the language's own format and clock until the user picks a date format or a clock in
Settings → Scales and time; then the legend uses those too.

Each value is a user preference, so users choose what they see:

```ts
ui.preferences.update({
  legend: { visible: true, fields: { timestamp: true, volume: false } },
});
// date · time · timestamp · open · high · low · close · change · volume · indicators
```

The legend uses the language's labels (Persian: باز، سقف، کف، بسته), and its digits follow the same setting
as the axes (`localDigits`). Custom renderers read the same data as the built-in legend:

```ts
const data = ui.legend(hoveredTime); // or ui.legend() for the last bar
data.timeItems; // [{ key: 'date', text: 'Jan 21, 2024' }, …]
data.items; // [{ key: 'open', label: 'O', text: '1506.65', value: 1506.65, trend: 'up' }, …]
data.indicators; // [{ indicator, label: 'RSI 14 close', visible, items: [{ text: '62.10', color }] }]
data.comparisons; // [{ symbol: 'SYN:ETHUSD', title, color, series, text: '2450.10', value: 2450.1 }]
```

## Price labels

Price labels are drawn by the engine through its price-line API. `ui.markers` (a `PriceMarkers`) decides what
to show:

| Preference (`markers`) | What it does                                                                                                        | Default |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | ------- |
| `highLow`              | Lines and axis labels at the highest high and lowest low of the **visible** bars; they follow scrolling and zooming | off     |
| `previousClose`        | A line at the previous bar's close                                                                                  | off     |
| `lastPriceLine`        | The main series' last-price line                                                                                    | on      |
| `lastValueLabel`       | The main series' last-price label on the axis                                                                       | on      |
| `indicatorLabels`      | The indicators' last-value labels on the axis                                                                       | on      |

```ts
ui.preferences.update({ markers: { highLow: true, previousClose: true } });
ui.markers.values(); // { high: { price, time }, low: { price, time }, previousClose }
```

The last three switches change series options only once the user changes them. Until then, the series
options your application set are left alone.

The switches for the high/low, previous close and indicator labels are in Settings → Scales and time (the
last-price ones in Symbol), in the object tree, and in the chart's context menu (Price labels on the chart).

## Object tree

The object tree panel (sidebar → Object tree) lists:

- **series**, each with its last value and a show/hide button;
- **indicators**, each with show/hide, settings and remove buttons;
- **drawings**, each with select, show/hide, lock, properties and delete buttons (the properties dialog shows the
  groups the tool lists in `styleFields`: line, fill, text, labels, extend left/right, levels);
- the **price labels**: toggles plus the current high/low and previous-close values.

## Built-in actions

| Area       | Action ids                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chart      | `chart.resetView` (Alt+R), `chart.fitContent`, `pane.resetHeights`, `chart.addIndicator`, `chart.addDrawing`, `chart.crosshairMode`, `chart.chartType`, `chart.timeframe`, `chart.theme`, `chart.legend`, `chart.priceLabels`, `chart.settings`, `chart.exportImage`, `chart.exportData`, `crosshair.lockTime`, `pane.maximize`, `legend.mode`, `legend.values` |
| Series     | `series.visibility`, `series.duplicate`, `series.moveToPane`, `series.bringForward`, `series.sendBackward`, `series.lock`, `series.delete`                                                                                                                                                                                                                      |
| Data point | `point.viewOhlc`, `point.copyPrice`, `point.copyTimestamp`, `point.horizontalLine`, `point.createAlert`, `point.inspect`                                                                                                                                                                                                                                        |
| Drawing    | `drawing.edit`, `drawing.properties`, `drawing.duplicate` (Mod+D), `drawing.copy`, `drawing.paste`, `drawing.favorite`, `drawing.templates`, `drawing.align` (two or more selected), `drawing.lock`, `drawing.visibility`, `drawing.moveToPane`, `drawing.bringToFront`, `drawing.sendToBack`, `drawing.group`, `drawing.ungroup`, `drawing.delete` (Delete)    |
| Indicator  | `indicator.settings`, `indicator.appearance`, `indicator.duplicate`, `indicator.visibility`, `indicator.moveToPane`, `indicator.bringForward`, `indicator.sendBackward`, `indicator.lock`, `indicator.reset`, `indicator.remove`                                                                                                                                |
| Axes       | `axis.resetScale`, `axis.autoScale`, `axis.invert`, `axis.scaleMode`, `axis.moveSide`, `axis.resetTime`, `axis.timeVisible`, `axis.settings`                                                                                                                                                                                                                    |
| Header     | `header.symbol`, `header.compare`, `header.indicators`, `header.drawingTools`, `header.undo` (Mod+Z), `header.redo` (Mod+Shift+Z), `header.saveLayout` (Mod+S), `header.loadWorkspace`, `header.language`, `header.settings`, `header.screenshot` (Alt+S), `header.export`, `header.fullscreen`                                                                 |
| Sidebar    | `sidebar.cursor` (Escape), `sidebar.crosshair`, `sidebar.favorites`, `favorite.<type>` (one per favourite tool), `tool.<type>` for 76 of the 83 built-in drawing tools (add the others with `toolAction()`), `tool.eraser`, `tool.ruler`, `sidebar.magnet`, `sidebar.lockAll`, `sidebar.hideAll`, `sidebar.removeAll`, `sidebar.<panel>`                        |

`builtins: { exclude: ['header.compare'] }` leaves some out, and `builtins: false` leaves out all of them.
`Mod` is ⌘ on Apple platforms and Ctrl elsewhere.

## Preferences

```ts
import { createLocalStorage } from '@market-chart/persistence';
import { UiPreferencesStore, uiPreferencesProvider, validateUiPreferences } from '@market-chart/ui';

const preferences = new UiPreferencesStore({
  storage: createLocalStorage({ prefix: 'app:', validate: validateUiPreferences }), // any StorageAdapter
  id: 'ui',
  defaults: { sidebar: { position: 'end' }, density: 'compact' },  // application defaults
  debounceMs: 500,
});
await preferences.load();
const ui = createChartUi(chart, { preferences, defaultLocale: 'en' });

preferences.update({ locale: 'ar', localDigits: true }); // applied at once, saved after a quiet period
preferences.on('status', ({ status }) => …);             // idle · dirty · saving · saved · error
const json = preferences.exportJson();
preferences.importJson(json);                            // validated and migrated
preferences.reset(['locale']);                           // restore defaults, keeping the language
```

The stored preferences cover the language, direction, numerals, local digits on the axes, theme and density.
They also cover header visibility, sidebar position and mode, action placements, hidden context-menu actions,
per-target context-menu choices (`contextMenu.hiddenIn` and `contextMenu.order`), custom shortcuts, the legend fields and the price labels, symbol and trade settings, and the drawing manager's
favourite tools, default styles and style templates (`drawingTools`: the manager's `toolPreferences()`, kept in
step both ways and checked by the manager when loaded; at most `MAX_DRAWING_TOOL_PREFERENCES_SIZE` = 512 KB).
With nothing stored yet, the manager's own favourites and styles are taken over. They also hold the look of the
main series for each chart type, the last price and the price source (`seriesStyle`, see
[Symbol style](#symbol-style)), the canvas colours, watermark and margins (`canvas`, see
[Chart area and colour presets](#chart-area-and-colour-presets)), the price scale and time axis (`scales`, see
[Scales and time](#scales-and-time)), and the colours the user picked last
(`recentColors`, at most 12). The recent colours and the saved colour presets (`colorPresets`, at most 20)
are always the chart's own, like symbols and drawing tools.

The data is versioned (`UI_PREFERENCES_VERSION`, now 5). Older data gains the newer fields' defaults when it is
loaded (version 2 the legend and price labels, version 3 symbols, trade and extensions, version 4 the drawing
tools, version 5 `ownSettings`, which is true for older data because it was always the user's own, and the empty
`seriesStyle`, `recentColors`, `canvas`, `colorPresets` and `scales`, the legend's `mode` and `style`, and the context
menu's `hiddenIn` and `order`). Every load and import is validated, and invalid entries are dropped instead of failing.

**One bad value never costs the whole file.** Each setting is checked on its own: a colour that is not `#rgb`,
`#rrggbb`, `rgb()` or `rgba()`, an unknown choice, a number out of range, an id with characters an id may not have,
or a string, list or nesting larger than the reader accepts (200,000 characters or items, 32 levels) is dropped,
and everything else in the file is kept. Only a file that is not an object, has a version that is not a whole
number, or is newer than this version is refused as a whole. Every list is cut to its limit (500 action placements,
shortcuts and hidden entries; 32 menu targets with 200 entries each; 12 recent colours; 20 colour presets; the
other `MAX_*` constants), so preferences with every list full stay below `MAX_UI_PREFERENCES_SIZE` (4 MiB).
`importJson` refuses a longer text before reading it, and `exportJson` writes indented JSON, or compact JSON when
indenting would pass that size, so an export always imports again. The same checks run when a
`createSyncedStorage` copy is loaded on another device, so version 4 data that an older version left on a server
is read as well.

To keep the interface in the same saved layout as the chart, add `uiPreferencesProvider(preferences)` to a
`ChartPersistence`'s providers.

## Settings dialog

`<ChartSettings>` (part of `<ChartInterface>`) lists its sections at the side, or above the settings on screens
narrower than 640 px. The search field above the list filters by the names of sections and settings in the
interface language, and the header, sidebar, context-menu and shortcut lists show only their matching entries.

Every change shows on the chart at once, but nothing is saved while the dialog is open. **OK** keeps the changes
and saves them; **Cancel**, Escape and the close button bring back everything as it was when the dialog opened
(a click outside the dialog does nothing, so it cannot throw edits away). Undo and redo work with the footer
buttons and with Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl/⌘+Y (text fields keep their own undo). Quick changes of one
setting, such as dragging a slider, are one step. **Reset this section** sets the shown section back to its
defaults, and **Restore defaults** does that for everything. Settings that differ from their default have a dot
next to them, and so do the names of the sections that contain them. An application that closes the dialog
itself (`open` set to false) keeps the changes.

### This chart or the defaults for new charts

Give the chart's preferences a `parent` store, and the dialog lets the user pick what they edit:

```ts
const defaults = new UiPreferencesStore({ storage, id: 'ui-defaults' }); // what new charts start with
const preferences = new UiPreferencesStore({ storage, id: `ui-${chartId}`, parent: defaults });
await defaults.load();
await preferences.load(); // nothing stored: the chart follows `defaults`
```

A chart follows its parent until the user changes one of its settings (`preferences.followsParent`); its
symbols and drawing tools are always its own, so start-up syncs of those do not stop it following. Whether it
follows is saved with it (`ownSettings`), so after a reload it picks up defaults changed in the meantime.
`update()` and `importJson()` make the settings the chart's own; `replace()` keeps the flag it is given;
`reset()` and `preferences.followParent()` make the chart follow its parent again.

While "Default for new charts" is chosen, the chart shows those defaults as a preview. After OK they are saved
to the parent store; a chart with settings of its own goes back to them, and a chart that followed the
defaults shows the new ones. In that scope a setting's default is the
application's (`parent.getDefaults()`); for the chart it is the parent's values. Settings that are not stored
in the preferences (the crosshair mode, and registered sections that do not list `'defaults'` in `scopes`)
are left out of that scope.

### Settings as data (`ui.settings`)

The dialog draws `ui.settings.list()`, so another renderer can draw the same settings:

```ts
ui.settings.list(); // sections in order: { id, label, builtin, fields }
ui.settings.search('direction'); // matching sections, with only the matching fields
ui.settings.isChanged(field); // differs from its default in the scope being edited
ui.settings.sectionChanged('legend');
ui.settings.resetSection('legend');

ui.settings.hide('shortcuts'); // a whole section…
ui.settings.hide('appearance/crosshair'); // …or one setting
ui.settings.setOrder(['language']); // these sections first
// or at creation: createChartUi(chart, { settings: { hidden: ['shortcuts'], order: ['language'] } })

const session = ui.settings.begin(); // what the dialog does when it opens
session.change('general/density', () => ui.preferences.update({ density: 'compact' }));
session.change('opacity', () => apply(value), { throttle: true }); // at most once a frame
session.undo();
session.redo();
session.setScope('defaults');
session.commit(); // or session.cancel()
```

Field kinds are `toggle`, `select`, `color`, `number`, `text` and `heading`, plus `list` for the built-in
header, sidebar, context-menu, shortcut and colour-preset lists. A `text` field (`maxLength`, `multiline`) calls
`set` when the user leaves it or presses Enter (Ctrl/⌘+Enter when it has several lines), not on every key,
and Escape brings back what it held. Registered sections join a built-in one when they use its id (`general`,
`series`, `appearance`, `canvas`, `legend`, `header`, `sidebar`, `contextMenu`, `language`,
`shortcuts`); the built-in sections have `order` 100 to 800, so `order: 120` places a section between the
first two. A field can give `defaultValue()` or `changed()` (for the dot
and the section reset), `reset()`, `keywords` for the search, and `scopes`. A section whose values are kept
outside the preferences can give `state: { capture, restore }` so that undo and Cancel cover them too.

A `color` field is drawn with a picker, a text field for the code, an opacity slider and the recent colours,
all usable with the keyboard and labelled for screen readers. Only `#rgb`, `#rrggbb`, `rgb()` and
`rgba()` reach its `set`; anything else is refused with a message. Give `contrastWith()` (the background the
colour is drawn on) for text colours, and the field warns when the contrast is below `minimumContrast`
(default 4.5 to 1). A `number` field has `min`, `max` and `step`; with `slider: true` it is a slider whose
preview is applied at most once a frame. Call `ui.settings.rememberColor(color)` when a colour is chosen to
add it to the recent colours (the built-in fields do this).

## Symbol style

The **Symbol** section (`'series'`, between General and Appearance) styles the chart's main series, with
separate settings for each chart type: candles (body, outline and wicks, each with its own switch and a rising
and a falling colour, and colouring by the previous close), bars, hollow candles and the other up/down types,
line (colour, width, solid/dashed/dotted, steps), area (line plus a top and a bottom fill), baseline (base
value, colours and fills above and below) and columns. It also holds the last price line and label (switches,
a colour that follows rise and fall or a fixed one, and the line style) and, for line-like types, the price
the series draws.

Nothing changes until the user changes something: with no `seriesStyle` saved, the series keeps exactly
the options the application gave it. The interface puts the user's style on top of those options with the new
core method `series.setStyleOverrides(overrides)`, so `applyOptions` keeps working, and the overrides
follow theme changes and are removed again when the user restores the defaults.

The style is stored per chart type id: the `chartType` capability's value when there is one (so types the application builds
itself, such as hollow candles or Heikin-Ashi, get a style of their own), else the series type. Types the interface
knows are listed in `STYLE_KIND_BY_TYPE`. To offer the price source, give the capability a
`setPriceSource` and rebuild the data with `priceFromBar`:

```ts
import { priceFromBar, type PriceSource } from '@market-chart/ui';

let source: PriceSource = 'close'; // 'open' · 'high' · 'low' · 'close' · 'hl2' · 'hlc3' · 'ohlc4'
const chartType = {
  value: () => type,
  options: () => choices,
  set: (next: string) => switchType(next),
  setPriceSource: (next: PriceSource) => {
    source = next;
    lineSeries.setData(bars.map((b) => ({ time: b.time, value: priceFromBar(b, source) })));
  },
};
createChartUi(chart, { capabilities: { chartType } });
```

Without `setPriceSource` the setting is not shown. Every colour in `seriesStyle` is checked when it is set,
loaded or imported (`isColor`, `parseColorValue`); anything that is not one of the four colour forms is
dropped, so stored preferences cannot carry CSS or a `url()`. `validateSeriesStyle` and
`mergeSeriesStyle` are exported for applications that keep the style elsewhere.

## Chart area and colour presets

The **Canvas** section (`'canvas'`, after Appearance) sets what is drawn around the series:

- the background, one colour or a gradient from top to bottom;
- the vertical and horizontal grid lines, their colour and style;
- the crosshair lines (colour, thickness, style) and the colours of their labels on the axes;
- the colour and size of the axis text, with a warning when the text would be hard to read on the background;
- the colour and thickness of the lines between panes, and a line around the whole chart;
- a watermark: off, the symbol and interval (taken from the `symbol` and `timeframe` capabilities and
  updated when they change), or a text of the user's own (at most 100 characters, three lines);
- the space kept free above and below the prices, and the number of empty bars after the last one.

With nothing changed, the chart is drawn exactly as before: the interface does not touch the chart until a
canvas setting differs from its default. The settings sit on top of the application's chart options through
the core method `chart.setStyleOverrides()`, so `applyOptions` and `setTheme` keep working, and **Reset this
section** takes the layer away again. Colours are checked like every other colour (`#rgb`, `#rrggbb`,
`rgb()`, `rgba()`); `cleanCanvasStyle` and `CANVAS_LIMITS` are exported for applications that keep the
settings elsewhere, and `canvasOverrides(style, theme, watermarkText)` turns them into the core layer.

A **colour preset** is the theme with the canvas settings, under a name. The dialog lists the built-in Dark and
Light presets (which cannot be renamed or deleted) and the saved ones, marks the one in use, and saves the
current colours under a new name. Saved presets can be renamed, deleted, exported to a JSON file and imported
again; every preset operation can be undone and is taken back by Cancel. The same operations are available
without the dialog:

```ts
ui.colorPresets.list(); // [{ id, name, theme, canvas, builtIn }]
const night = ui.colorPresets.save('Night'); // null when the name is empty or 20 are saved
ui.colorPresets.apply('light');
ui.colorPresets.rename(night!.id, 'Late night');
ui.colorPresets.current(); // the id of the preset that matches the chart now, or null
const file = ui.colorPresets.exportJson(); // { type: 'market-chart-color-presets', version: 1, presets }
const { added, skipped } = ui.colorPresets.importJson(file); // names made unique, bad values dropped
ui.colorPresets.remove(night!.id);
```

`importJson` throws a `TypeError` for text longer than 64 KB, text that is not JSON and JSON that is not a
preset file. Presets do not hold the series colours, which stay in the Symbol section.

## Scales and time

The **Scales and time** section (`'scales'`, after Canvas) has three parts:

- **Price scale:** fitting the main series' scale to the visible prices (auto), its mode (regular,
  logarithmic, percentage, indexed to 100), turning it upside down, and where it is drawn (right, left, both
  sides, or hidden).
- **Labels on the scales:** the high and low of the visible bars, the previous close, the indicators' labels,
  the time left until the bar closes (under the last price), and the crosshair's labels on the price scale and
  on the time axis. The last-price line and label are in the Symbol section.
- **Time axis:** the time zone (the application's, the exchange's when there is a `session` capability, this
  computer's, UTC, or one of the main market zones, named in the interface language), the session time zone
  (where trading days start; it moved here from the Language section), a 24- or 12-hour clock,
  the date format (with examples in the chart's calendar and digits), whether nights and weekends keep their
  place on the axis, and, with trading hours, a line where each session opens and shading outside them.

Every value shown is the user's own or, until they change it, what the chart shows. With nothing changed the
chart is left as the application set it. The side, labels, zone, clock, date format and time axis switches
go in the same `chart.setStyleOverrides()` layer as the canvas settings, and the countdown in the main series'
style layer. Auto scaling, mode and direction are set on the main series' price scale (each only when the user's
choice changes, so dragging the scale is not undone) and the application's own values come back when the
user's are reset. The matching price- and time-axis menu entries (auto scale, scale mode, invert scale, closed
time, session breaks, shading) save into
the same preferences, so the menu and the dialog always agree; on other price scales the menu changes that
scale only. **Axis settings…** in those menus opens this section.

```ts
ui.preferences.update({
  scales: { scalePosition: 'left', clock: '12', dateFormat: 'ymd', timeZone: 'exchange' },
});
cleanScaleSettings(json.scales); // keeps the good values, drops the others one by one
scaleOverrides(settings, exchangeZone); // the core layer for a set of settings
timeZoneName('Asia/Tokyo', 'fa'); // the zone's name in that language
```

A stored time zone must be `'exchange'` or a zone the browser knows (`isStoredTimeZone`); others are dropped.
`TIME_ZONE_CHOICES` lists the zones the section offers, and a zone stored from elsewhere is offered too.

## Icons and styles

- **Icons:** about 70 built-in SVG path icons. Directional ones such as arrows and undo are mirrored in RTL.
  Add your own with `registerIcon('rocket', 'M12 2 L…')`, which accepts path data only, so no markup is
  injected.
- **Styles:** injected once, in an insertion effect, so never on the server. They use CSS variables
  (`--mc-ui-bg`, `--mc-ui-fg`, `--mc-ui-accent`…) and logical properties, so RTL needs no extra CSS. They
  follow the chart theme (light or dark) and density. Checkboxes (`.mc-ui-check`) are drawn in the interface
  colours: the box takes `--mc-ui-bg` and `--mc-ui-muted`, a ticked box `--mc-ui-accent` with a tick in
  `--mc-ui-on-accent` (white by default). Radio buttons (`.mc-ui-radio`) match them: a round box that fills with
  the accent and shows a dot in `--mc-ui-on-accent` when chosen. In Windows high-contrast mode the system's
  own checkboxes and radio buttons are shown.
- **Your own styles:** `UI_CSS` holds the stylesheet text.
- **Content-Security-Policy:** under `style-src` without `'unsafe-inline'`, an injected `<style>` is blocked.
  Pass your nonce, or turn injection off and ship `UI_CSS` as a static `.css` file:

  ```tsx
  import { UiStylesProvider } from '@market-chart/ui/react';

  <UiStylesProvider nonce={cspNonce}>{/* or inject={false} */}
    <ChartInterface … />
  </UiStylesProvider>
  ```

## Security

See [SECURITY.md](../../SECURITY.md).

- **CSV export** (`seriesCsv`, and `csvCell` / `csvRow` for your own exports): text cells starting with `=`, `+`,
  `-`, `@`, tab or CR get a leading `'` so spreadsheets do not run them as formulas; cells are quoted as needed.
- **Downloads:** `downloadFile` passes every name through `safeFileName` (no path separators, control or bidi
  characters, reserved Windows names; at most 120 characters), also to your `capabilities.download` handler.
- **Icons:** `registerIcon` accepts SVG path data of at most `MAX_ICON_PATH_LENGTH` (8192) characters; names
  such as `__proto__` are rejected.
- **Stored preferences** keep at most `MAX_PREFERENCE_ENTRIES` (500) action placements, shortcuts and hidden
  menu entries; locale codes are at most 35 characters.

## Optional features: symbols, price actions, order ticket

Three features are installed only when you list them, so an application that does not opt in keeps the
current behaviour and does not bundle them (measured: a headless app without them contains none of their
code; with all three, +26 KB minified; their React views are lazy chunks).

```ts
import { createChartUi, orderTicket, priceActions, symbolSearch } from '@market-chart/ui';

const ui = createChartUi(chart, {
  capabilities: {
    symbols: {
      value: () => symbol,
      set: setSymbol,
      search: (query, { signal, limit, group }) => api.search(query, { signal, limit, group }), // or list()
      groups: [
        { id: 'crypto', label: 'Crypto' },
        { id: 'fx', label: 'Forex' },
      ],
    },
    compare: { add: (item) => addComparison(item.symbol) },
    trading: { submit: (ticket) => broker.place(ticket), simulatedLabel: 'Paper trading' },
    alerts: { create: ({ price }) => api.createAlert(price) },
  },
  features: [symbolSearch({ mode: 'both' }), priceActions({ shortcuts: true }), orderTicket()],
});
```

**The library never trades.** Price actions and the ticket only show UI and call your callbacks after an
explicit user action. The repository contains no broker code; all examples are simulated.

### Symbol selection (`symbolSearch(options)`)

- Modes (a user preference with your default): `dropdown` (header), `modal` (header button + dialog), `both`,
  `custom` (render your own with `useSymbolSearch`) and `none`. `Mod+K` (configurable) or typing a letter or
  digit on the chart opens it.
- Search: debounced, cancellable (`AbortSignal`; stale answers are ignored), or a static `list()` filtered and
  ranked locally. Group tabs (with `groupOrder`), favourites (star, `Mod+D`) and recent symbols saved in the
  preferences, loading/empty/error states with retry, a virtualised list for thousands of symbols.
- Accessibility: combobox + listbox pattern (`aria-activedescendant`), focus trap and restore, arrow/Page/Enter/
  Escape keys, RTL, full screen on small screens.
- Customisation: `limit`, `sort`, `groupOrder`, `favorites: false`, `recent: false`; custom row, empty and
  error views through `<ChartInterface symbolSearchViews={…}>`; `ui.symbols.open()` / `close()` from code.
- Compare: with `compare.add`, the header's Compare button opens the same search in compare mode. With
  `list`, `remove` and `subscribe` as well, the legend lists the comparisons with a remove button;
  `compareCapability()` from `@market-chart/charts` provides all four, drawing each symbol as percent change.
- The existing `symbol` capability still works (as a plain select, or as the source of the search).

### Actions at a price (`priceActions(options)`)

Entry points, each switchable: the context menu ("At this price" category on chart, candle and price-axis
targets), a "+" button next to the crosshair's price label, shortcuts at the crosshair price (`shortcuts:
true`), and touch long-press (the price menu, with the full menu one tap away). The price is rounded to the
series' tick size (`minMove`) before it is shown or passed on.

```ts
ui.priceActions!.register({
  id: 'app.measure',
  label: 'Measure from {price}', // {price}: formatted, rounded
  run: (ctx) => startMeasure(ctx.price!), // { price, formatted, time, side, series, pane, symbol, tick, source }
});
```

Built-ins: `price.buy` / `price.sell` (buy limit below the last price, buy stop above, and the reverse for
sells), `price.order` (submenu of order types), `price.alert`, `price.copy`.

### Order ticket (`orderTicket()`)

A dialog prefilled with side, type, price and quantity. You declare the fields and their validation
(`trading.fields`: `side`, `select`, `price`, `number`, `text`, with `min`, `max`, `step`, `required`,
`visible`, `validate`). States: `idle → confirming → submitting → accepted | rejected`, showing your message
as plain text. Confirmation is on; users can switch it off in Settings › Trading only when
`allowSkipConfirmation` is set. `submit` is called once per confirmation, never retried, and a second
submission is refused while one is pending; the confirm button ignores clicks for 400 ms after it appears,
so a double-click on "Review order" cannot send. Numbers can be typed with Persian or Arabic digits.
`useOrderTicket(ui)` drives a custom ticket.

### Extension points (for packages such as `@market-chart/trading`)

- `ui.use(feature)` / `features: […]`: optional features with their own cleanup.
- `ui.targets.register(resolver)`: context-menu targets the engine does not know (`order`, `position`,
  `alert`, `marker`, with `target.object`); `ui.targets.intercept(fn)` can handle a request instead.
- `ui.objectTree.register(section)` and `ui.settings.register(section)`: object-tree sections and settings
  categories described as data (several registrations may share a category, e.g. "Trading", and a built-in
  category's id adds fields to it; see [Settings dialog](#settings-dialog)).
- Preferences version 3 adds `symbols`, `trade` and `extensions` (per-package JSON, validated by its owner,
  at most 16 KB each). Older preferences migrate automatically.

## Alerts manager

```ts
const alerts = createLocalAlerts({ onTrigger: (a) => ui.notify(`Alert at ${a.price} triggered`) });
const ui = createChartUi(chart, { features: [alertsManager()], capabilities: { alerts } });
socket.on('price', (price) => alerts.check(price)); // only with createLocalAlerts
```

`alertsManager()` adds an Alerts panel (sidebar "Alerts") with the application's alerts: filters (all, active,
triggered), each alert's condition, price, message and status (active, paused, triggered with its time,
expired), and edit (price in any digits, condition, message), pause/resume and remove (after a confirmation).
It works with any `alerts` capability that has `list` (plus `subscribe`, `update`, `remove` for live updates
and editing); with only `create`, the panel says the application does not list its alerts there. Application
texts are shown as plain text.

`createLocalAlerts()` is a ready-made in-memory capability for applications without an alerts backend (and for
demos): `check(price)` fires alerts once (crossing, crossing up or down, above, below), expires them, and
calls `onTrigger`. Alerts never place trades. To draw them with `@market-chart/trading`, pass the active ones
to the overlay's `alerts` and route its drag and × to `update` and `remove` (see the playground's trading
page).

## SSR

Both entries can be imported on the server. `@market-chart/ui/react` is marked `'use client'`. The
interface's `dir` and `lang` come from the provider, so the server markup matches the client. The settings
panel is loaded lazily in its own chunk.

## Limitations

- The header's overflow measures item widths after rendering and corrects itself on the next frame, so a
  single frame can show one item too many before it moves to "More".
- Drag-and-drop ordering is in the settings dialog. The toolbars themselves are not rearranged by dragging.
- When the UI is attached, a touch long-press opens the context menu instead of the touch crosshair. Pass
  `touchContextMenu: false` to keep the crosshair.
- Moving an indicator to another pane is not stored in the indicator manager's `config()`, so it is not
  restored by persistence.
- Price-line titles (High, Low, Prev close) are drawn by the engine at the pane's left edge, under the legend.
  The legend rows have a translucent background so both stay readable, and the axis labels show the prices.
- The visible high/low is recomputed after scrolling and zooming by reading the visible bars (at most a few
  thousand, because the engine caps visible bars), once per change batch.
- Symbol search: type-to-search uses letters and digits only (other keys stay with the chart and shortcuts).
  The favourite star inside a result row is not in the tab order; the keyboard path is `Mod+D`.
- The "+" button follows the crosshair; keyboard users reach price actions through the context menu
  (ContextMenu key or Shift+F10) and the shortcuts. It stays hidden over areas registered with
  `ui.reservedAreas.register(provider)` (the trading overlay's order labels, so their × button stays
  clickable); a provider returns rectangles relative to a pane.
