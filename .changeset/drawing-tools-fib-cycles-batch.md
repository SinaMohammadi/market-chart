---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Seven more drawing tools: speed resistance fan, speed resistance arcs, Fibonacci circles, Fibonacci spiral,
trend-based Fibonacci time, time cycles and sine line (56 tools in all).

- drawing-tools: the new tools declare their `styleFields`, and the Fibonacci ones take their fractions from
  `levels`. Their level numbers use the chart's digits and are drawn left to right in a right-to-left chart.
  Right-to-left detection in labels no longer counts the Arabic percent, decimal and thousands signs
  (U+066A–066C) as letters, so localized numbers keep left-to-right order.
- i18n: English, Persian and Arabic names of the new tools.
- ui: the new tools in the sidebar with their own icons; `toolIcon` prefers a tool's own icon over the
  generic Fibonacci one. Long tool names in the expanded sidebar end with an ellipsis and show in full as a
  tooltip. The properties dialog shows level values rounded to six decimals (a level of 1/3 stays exact until
  it is edited) and accepts any step.
