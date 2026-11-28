# @market-chart/i18n

## 0.3.0

### Minor Changes

- b76afce: Alerts manager: `alertsManager()` adds an Alerts panel listing the application's alerts with their status and trigger time, filters, and edit, pause/resume and remove. The `alerts` capability can now also offer `list`, `subscribe`, `update` and `remove` (`create` alone keeps working). `createLocalAlerts()` is an in-memory implementation that checks prices (crossing, crossing up/down, above, below, expiry, one-shot triggers) for applications without an alerts backend. `parseLocalNumber` (parses Latin, Persian and Arabic digits) is exported; `parseTicketNumber` stays as an alias. Texts in English, Persian and Arabic.
- b7b6cfe: Non-Gregorian calendars: `localization.calendar` (`gregory` by default, `persian` for Solar Hijri, `islamic-umalqura` or `islamic-civil` for Hijri) sets the calendar of the time axis and crosshair dates, with year and month ticks at the calendar's own boundaries (a Persian month starts around the 21st of a Gregorian one). The UI has a Calendar setting (Language) that also applies to legend and panel dates; `i18n.formatDate` takes a `calendar` option and stays Gregorian by default, also for languages whose own default differs. Calendar dates come from `Intl`; a runtime without the calendar gets a clear error.
- dd84b32: Cumulative Volume Delta as a regular indicator (`cvd`), with the running CVD as a line and each bar's delta as a histogram. It resets every trading day (with a session), week or month, or never. With trade data it is exact: `IndicatorManager.setVolumeDelta(source)` and, from `@market-chart/charts`, `volumeDeltaFromTrades(trades, { interval })` (also takes live trades) or `volumeDeltaFromFootprint(bars)`. Without trade data it is estimated from each bar (`method: 'auto'` or `'range'`, or `'direction'`); `method: 'trades'` shows only bars with trade data. Names in English, Persian and Arabic.
- e4a2d33: Fixed range volume profile as a drawing tool (`fixed-range-volume-profile`, in the Measure group): the volume at each price between two points, split into up and down bars, with the value area and the point of control. It follows new and corrected bars and dragged anchors. Data-driven tools can now read OHLC and volume through `DrawingDataAccess.bars(from, to)`. Every built-in tool is named in English, Persian and Arabic.
- 8643f4d: More drawing tools: Modified Schiff Pitchfork, Elliott Triangle (ABCDE), Double Combo (WXY) and Triple Combo (WXYXZ) waves, Gann Square and Gann Square Fixed (keeps its price-per-bar ratio when resized), named in English, Persian and Arabic. `linkDrawings(managers)` shares drawings between charts, for example a layout's charts of one symbol on different intervals.

  **Changed:** the Schiff Pitchfork now starts its median line halfway between the first two points in price only, at the first point's time, as the Schiff pitchfork is defined. Before, it also moved halfway in time, which is the modified Schiff pitchfork (now its own tool, `modified-schiff-pitchfork`). Saved Schiff pitchforks keep their points but their median line starts earlier; to keep the old look, replace `"schiff-pitchfork"` with `"modified-schiff-pitchfork"` in saved drawing snapshots before loading them.

### Patch Changes

- Updated dependencies [b7b6cfe]
- Updated dependencies [13adcaf]
  - @market-chart/core@0.3.0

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

- Updated dependencies [664d8e8]
- Updated dependencies [6b53d7a]
- Updated dependencies [07125ab]
  - @market-chart/core@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [13703f1]
  - @market-chart/core@0.1.1
