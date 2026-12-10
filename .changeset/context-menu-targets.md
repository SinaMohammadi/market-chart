---
'@market-chart/core': minor
'@market-chart/ui': minor
'@market-chart/i18n': minor
---

Context menus for each part of the chart. The chart background, panes, candles and series, indicators, drawings, the price scale, the time axis and the legend each have their own entries: copy the price at the pointer, add a horizontal line there, lock the vertical crosshair line at a bar, maximise a pane, move the price scale to the other side, and for series, indicators and drawings hide or show, duplicate, move to another or a new pane, bring forward or send backward, lock and delete. The "… settings" entry opens the settings dialog at the section for what was clicked. Choices of one kind show as radio entries with a dot. Users show, hide and reorder entries for each target in the "Context menu" settings section (preferences `contextMenu.hiddenIn` and `contextMenu.order`); developers use `ui.contextMenu.remove`, `replace`, `restore`, `setHidden`, `setOrder`, `moveEntry` and `order` with a target kind, and `ui.locks`, `objectTarget` and `sortActions`. `ContextTargetKind` gains `legend`. Core adds `chart.paneSeries`, `chart.moveSeries`, `chart.lockCrosshairTime` and `chart.lockedCrosshairTime`. English, Persian and Arabic texts.
