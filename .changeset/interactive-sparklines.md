---
'@market-chart/overview': minor
---

Interactive sparklines: hovering scrubs through the points with a crosshair, a haloed dot, the rest of the line dimmed and a floating tooltip (date in the language, calendar and time zone; value; change from the first value; open, high, low, close and volume for bars), with `hover` and `select` events (`onHover`, `onSelect` in React), an optional value label that follows the scrub, and keyboard scrubbing with announcements when `focusable`. New styles: `type` `columns`, `candles` and `winloss`, `curve` `smooth` (monotone) and `step`, `colorMode: 'baseline'` (green above, red below), and high, low, first and last markers with labels. Sparklines are now transparent (they showed an opaque black background before), keep the scrub when new data arrives, and the aria label adds the low and high. In the React components an explicit `locale` now overrides the `<ChartProvider>` language, and `nativeDigits` with `locale: 'ar'` gives Arabic-Indic digits.
