---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Seven more drawing tools: info line (price change, bars, time, angle and length), trend angle, cross line,
flat top/bottom, disjoint channel, inside pitchfork and pitchfan (49 tools in all).

- drawing-tools: `DrawingManager.setTexts`/`texts` and the `texts` option for the words tools draw on the chart
  (cleaned with `safeText`); labels follow the chart's `localization.localizeNumbers` digits; `formatDuration`
  takes texts; `DrawingView.texts` and `localizeDigits` (optional); `styleFields` on tool definitions and
  `DEFAULT_STYLE_FIELDS`; geometry helpers `lineAngle`, `lerp`, `distanceToPolygon`, `pointInPolygon`.
- i18n: English, Persian and Arabic names of the new tools, `drawingText.*` words, `style.extendLeft`,
  `style.extendRight` and `style.levels`.
- ui: the new tools in the sidebar with their own icons; the properties dialog shows only the fields a tool uses,
  with new extend left/right and levels fields; the drawing manager gets the translated words when the language
  changes.
