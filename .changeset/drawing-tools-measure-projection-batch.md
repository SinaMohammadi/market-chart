---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Measure and projection drawing tools: bars pattern, projection, forecast, anchored VWAP and anchored volume
profile (83 tools in all), and a measure ruler.

- drawing-tools: the measure ruler shows the price change, percent, bars and time between two points without
  making a drawing: Shift+drag on empty chart space, or `setActiveTool(RULER_TOOL)` and a drag (touch too). It
  follows the magnet, stays until the next press or Escape, and is reported by `measurement()` and the
  `measure` event. A forecast says whether the price reached its target by its time (`reached` / `missed`
  texts); the anchored VWAP (with optional deviation bands) and the anchored volume profile follow new bars.
  Tools can move only some anchors with the body (`moveBody`), and `handles` receives the computed data. The
  price, date and date-and-price ranges now label their bars and time in the chart's words and digits. New
  exports: `RULER_TOOL`, `Measurement`.
- i18n: English, Persian and Arabic names of the new tools and the ruler, and the forecast words.
- ui: the new tools and the ruler (`tool.ruler`) in the Measure flyout of the sidebar, each with its own icon;
  the forecast words follow the language.
