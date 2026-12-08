# @market-chart/core

## 0.7.0

## 0.6.0

## 0.5.0

## 0.4.0

### Minor Changes

- 04ea34a: New package `@market-chart/overview` with views of many symbols at once and other views without a time axis: a market map (squarified treemap sized by market cap or volume, coloured by change, grouped by sector with drill-down), a heat map grid (equal tiles per symbol or per sector), a correlation matrix (pairwise correlation of returns aligned by time), an order-book depth chart (cumulative bids and asks around the mid price) and sparklines (`createSparkline`, or `drawSparkline` for many rows on one canvas). They share the charts' themes and translations (English, Persian and Arabic built in, mirrored right-to-left layouts, local digits, `i18n` to follow the interface), are keyboard accessible (arrow keys between items, Enter, Escape) with a live region and a hidden data table for screen readers, and have React components in `@market-chart/overview/react`. Layouts and computations (`squarify`, `gridLayout`, `correlationMatrix`, `depthLevels`, `sparklinePoints`, colour scales) are exported as pure functions.

  Compare symbols: the core series option `rebase` measures a series on a percentage or indexed scale from its own first visible value, so a compared symbol starts at 0 % with the main one. `createCompare(chart)` in `@market-chart/charts` adds and removes comparisons (switching the scale to percentage and back), and `compareCapability(compare, load)` connects it to the interface: the header's "Compare symbol" button opens the symbol search in compare mode, and the legend lists each comparison with its value and a remove button (`compare.list`, `remove`, `subscribe`; `legend().comparisons`). Core also exports its canvas helpers (`canvas2dBackend`, `FrameScheduler`, `parseColor`, `contrastText`, `fontString`) for views like these.

### Patch Changes

- `CORE_VERSION` reports the package version again: it still said 0.1.0, so a plugin with `requires: { core: '^0.3.0' }` (or any range above 0.1) was refused. A repository test now keeps it in sync with package.json.

## 0.3.0

### Minor Changes

- b7b6cfe: Non-Gregorian calendars: `localization.calendar` (`gregory` by default, `persian` for Solar Hijri, `islamic-umalqura` or `islamic-civil` for Hijri) sets the calendar of the time axis and crosshair dates, with year and month ticks at the calendar's own boundaries (a Persian month starts around the 21st of a Gregorian one). The UI has a Calendar setting (Language) that also applies to legend and panel dates; `i18n.formatDate` takes a `calendar` option and stays Gregorian by default, also for languages whose own default differs. Calendar dates come from `Intl`; a runtime without the calendar gets a clear error.
- 13adcaf: Indicators in a Web Worker: `serveIndicators(self)` in the application's worker script and `createIndicatorWorker(worker).compute(type, bars, { params, session, volumeDelta, signal })` on the page, with the same result as `computeIndicator`. Bars go as typed-array columns and results come back as transferred typed arrays; requests are validated in the worker; custom indicators through `serveIndicators(self, { registry })`. `TradingSession.toSpec()` returns a session's plain description.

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

## 0.1.1

### Patch Changes

- 13703f1: Fix timeline synchronisation: the view keeps its timestamps when bars are inserted or the latest series is shortened; indicators recompute after corrections of older bars (recent bars re-run only the tail) and drop values of bars that became whitespace; regression channels stay aligned when other series change the timeline and no longer slow realtime on large series; the datafeed loads and trims history by its own bars and avoids gaps from trims during page loads; restored views re-resolve their saved times. `dataChanged` now reports `update: { kind, time }`.
