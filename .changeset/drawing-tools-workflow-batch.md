---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Drawing workflow: keyboard nudge, select all, duplicate, Alt+drag copies, align, lock all and hide all,
favourite tools, per-tool default styles and style templates, and drawings per symbol.

- drawing-tools: with drawings selected, the arrow keys move them a bar left or right (Shift: 10) or a pixel up
  or down (Shift: 10), and quick presses are one undo step; Ctrl/⌘+A selects every drawing; Alt+drag on a
  drawing drags a copy. New manager methods: `selectAll()`, `duplicate()`, `nudge()`, `align()` (left, center,
  right, top, middle, bottom), `setStyle()` for several drawings, `setDrawingsLocked()` / `setDrawingsHidden()`
  (view modes, `modeChange` event), `setFavoriteTool()`, `setToolStyle()` (the style new drawings of a tool start
  with), `saveStyleTemplate()` / `removeStyleTemplate()`, and `toolPreferences()` / `loadToolPreferences()` to
  store them as JSON (`preferencesChange` event; untrusted input is checked entry by entry). `SymbolDrawings`
  (`createSymbolDrawings(manager)`) keeps separate drawings for each symbol on one chart, with a validated
  `snapshot()` / `load()`. `useDrawingToolbar()` also returns `favorites`, `drawingsLocked` and `drawingsHidden`.
- i18n: English, Persian and Arabic words for the new sidebar buttons, menu entries and dialog fields.
- ui: interface preferences version 4 keep the drawing manager's tool preferences (`drawingTools`, synced both
  ways). The sidebar gains a favourites star with one button per favourite tool, "Lock all drawings" and "Hide
  all drawings"; a drawing's context menu gains favourite, style templates and (with two or more selected)
  align entries, and Duplicate no longer goes through the clipboard. The drawing properties dialog saves,
  applies and deletes style templates and sets or resets the tool's default style.
