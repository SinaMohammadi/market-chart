# @market-chart/ui

## 0.5.0

### Patch Changes

- @market-chart/core@0.5.0
- @market-chart/i18n@0.5.0
- @market-chart/persistence@0.5.0

## 0.4.0

### Minor Changes

- 04ea34a: New package `@market-chart/overview` with views of many symbols at once and other views without a time axis: a market map (squarified treemap sized by market cap or volume, coloured by change, grouped by sector with drill-down), a heat map grid (equal tiles per symbol or per sector), a correlation matrix (pairwise correlation of returns aligned by time), an order-book depth chart (cumulative bids and asks around the mid price) and sparklines (`createSparkline`, or `drawSparkline` for many rows on one canvas). They share the charts' themes and translations (English, Persian and Arabic built in, mirrored right-to-left layouts, local digits, `i18n` to follow the interface), are keyboard accessible (arrow keys between items, Enter, Escape) with a live region and a hidden data table for screen readers, and have React components in `@market-chart/overview/react`. Layouts and computations (`squarify`, `gridLayout`, `correlationMatrix`, `depthLevels`, `sparklinePoints`, colour scales) are exported as pure functions.

  Compare symbols: the core series option `rebase` measures a series on a percentage or indexed scale from its own first visible value, so a compared symbol starts at 0 % with the main one. `createCompare(chart)` in `@market-chart/charts` adds and removes comparisons (switching the scale to percentage and back), and `compareCapability(compare, load)` connects it to the interface: the header's "Compare symbol" button opens the symbol search in compare mode, and the legend lists each comparison with its value and a remove button (`compare.list`, `remove`, `subscribe`; `legend().comparisons`). Core also exports its canvas helpers (`canvas2dBackend`, `FrameScheduler`, `parseColor`, `contrastText`, `fontString`) for views like these.

### Patch Changes

- Updated dependencies [04ea34a]
  - @market-chart/core@0.4.0
  - @market-chart/i18n@0.4.0
  - @market-chart/persistence@0.4.0

## 0.3.0

### Minor Changes

- b76afce: Alerts manager: `alertsManager()` adds an Alerts panel listing the application's alerts with their status and trigger time, filters, and edit, pause/resume and remove. The `alerts` capability can now also offer `list`, `subscribe`, `update` and `remove` (`create` alone keeps working). `createLocalAlerts()` is an in-memory implementation that checks prices (crossing, crossing up/down, above, below, expiry, one-shot triggers) for applications without an alerts backend. `parseLocalNumber` (parses Latin, Persian and Arabic digits) is exported; `parseTicketNumber` stays as an alias. Texts in English, Persian and Arabic.
- b7b6cfe: Non-Gregorian calendars: `localization.calendar` (`gregory` by default, `persian` for Solar Hijri, `islamic-umalqura` or `islamic-civil` for Hijri) sets the calendar of the time axis and crosshair dates, with year and month ticks at the calendar's own boundaries (a Persian month starts around the 21st of a Gregorian one). The UI has a Calendar setting (Language) that also applies to legend and panel dates; `i18n.formatDate` takes a `calendar` option and stays Gregorian by default, also for languages whose own default differs. Calendar dates come from `Intl`; a runtime without the calendar gets a clear error.

### Patch Changes

- Updated dependencies [b76afce]
- Updated dependencies [b7b6cfe]
- Updated dependencies [dd84b32]
- Updated dependencies [e4a2d33]
- Updated dependencies [13adcaf]
- Updated dependencies [8643f4d]
- Updated dependencies [b70d3dc]
  - @market-chart/i18n@0.3.0
  - @market-chart/core@0.3.0
  - @market-chart/persistence@0.3.0

## 0.2.0

### Minor Changes

- 664d8e8: Calendar time axis and session marks:

  - `timeScale.calendar`: time runs evenly, so weekends, nights and other closed times take space (empty slots at the bar interval, detected automatically or set with `calendarStep`; gaps longer than `calendarMaxGapBars` are shortened). Turning it on or off keeps the view on the same dates.
  - `timeScale().setSession(session)` with `sessionBreaks` (a dashed line where each session opens) and `closedShading` (a band over time outside trading hours, including pre- and after-market bars).
  - UI: the time-axis menu has "Calendar time axis", and with a session "Session breaks" and "Shade outside trading hours"; the UI passes its session (in the user's chosen time zone) to the chart.

- 6b53d7a: Exchange sessions and time zones:

  - `createTradingSession({ hours, timeZone, holidays, specialHours })` describes exchange hours in the exchange's time zone (daylight saving, overnight sessions, lunch breaks, holidays, half days): `isOpen`, `tradingDay`, `sessionDay`, `periodKey`, `sessionsOf`, and `withTimeZone` to read the same hours in another zone. `resolveSessionTimeZone` turns a choice (`exchange`, `chart`, `local`, `application`) into a zone.
  - Indicators: `IndicatorManager.setSession(session)`; VWAP, pivot points and CPR use trading days instead of UTC days. Definitions receive `create(params, context)` with `context.session`.
  - Charts: `sessions(items, session)`, and `session` options for the market profile and session volume profiles (TPO periods count from the open, outside-hours bars are left out).
  - Datafeed: the controller builds `session` from the symbol's `session` hours and `timezone` (`sessionChange` event, `session` option to override); `fillGaps` fills only trading hours and trading days; `datafeedSession(controller)` is a `ChartUi` session capability. `SymbolInfo.session` hours are now read in `timezone` (UTC when absent, as before).
  - UI: a "Session time zone" setting (exchange, chart, this computer, or the application's `applicationTimeZone`); with a `session` capability the UI keeps the indicators' session in step. `ui.session()` returns it.

- 07125ab: Usability fixes:

  - Shortcuts match the physical key when the typed character does not name it: `Alt`+letter on macOS, Persian and Arabic keyboard layouts, `Shift`+digit (`KeyLike.code`, new `shortcutKeyOf`). The shortcut recorder stores the letter, not the character.
  - Price actions are listed in the shortcut settings, with a sample price, when the `priceActions({ shortcuts: true })` feature is installed (new `PriceActions.sample()`).
  - Several trading overlays on one `ChartUi` share the menu items, object-tree sections and "Trading" settings; each action runs on the overlay that drew the object it was opened on. They are removed with the last overlay.
  - Crowded axis labels are thinned instead of stacked over the whole axis: one label per label height, the series' last value and the selected trading line first, with "+N" on the label that stands for the others. New price-line option `axisLabelPriority`; `layoutLabels` takes `{ thin, maxStack }` and returns `count`.
  - An indicator moved to another pane is saved in `config()` as `pane` and moved back by `restore()`.
  - Touch: drawings get larger handles after a touch, and holding a finger on a drawing or a trading line opens its context menu instead of moving it (with `interaction.touchContextMenu`). Plugins opt in through the new `ChartInputHandler.longPress`.
  - All 44 built-in indicators have names in English, Persian and Arabic.

### Patch Changes

- 37872a9: `<Chart dataSource={datafeedSource(feed)} symbol="BTCUSDT" interval="1h">` loads a symbol without `<DatafeedSeries>`; changing `symbol` or `interval` reloads in place. `ChartDataSource` is a small structural contract (`connect(chart, { symbol, interval })` returning `{ update, destroy }`), so any data layer can provide one. The datafeed package adds `datafeedSource` and `attachDatafeed` (also used by `useDatafeed`).

  The header moves items into "More" before the browser paints after a resize, so no item visibly jumps one frame late.

- 99468cb: The price-axis "+" button no longer covers an order label's × button: pointing at the × to cancel an order showed the "+" on top of it, so the click opened the price-action menu instead of cancelling. The button now stays off areas registered with `ui.reservedAreas`, and the trading overlay registers its labels.
- Updated dependencies [664d8e8]
- Updated dependencies [6b53d7a]
- Updated dependencies [07125ab]
  - @market-chart/core@0.2.0
  - @market-chart/i18n@0.2.0
  - @market-chart/persistence@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [13703f1]
  - @market-chart/drawing-tools@0.1.1
  - @market-chart/persistence@0.1.1
  - @market-chart/indicators@0.1.1
  - @market-chart/core@0.1.1
  - @market-chart/react@0.1.1
  - @market-chart/i18n@0.1.1
