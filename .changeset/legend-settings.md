---
'@market-chart/ui': minor
'@market-chart/i18n': minor
---

Legend settings. Settings → Legend now sets when the values show (all the time, or only while pointing at a bar, with the title row and its buttons kept) and the legend colours: rising and falling values or one colour for all, other values, value names, the row background, and indicator values in their line colours. Preferences version 5 gains `legend.mode` and `legend.style` (`cleanLegendStyle`, `cleanLegendMode`, `LEGEND_MODES`, `LEGEND_COLOR_KEYS`); colours are checked like every other colour and reach the page only as the CSS variables `--mc-ui-legend-up`, `--mc-ui-legend-down`, `--mc-ui-legend-fg`, `--mc-ui-legend-key` and `--mc-ui-legend-bg`. With nothing set the legend looks as before. English, Persian and Arabic texts.
