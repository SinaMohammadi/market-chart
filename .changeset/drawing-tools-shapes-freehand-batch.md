---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Shapes and freehand drawing tools: triangle, rotated rectangle, polyline (open or closed), path (with an arrow
head), arc, curve, double curve, brush and highlighter, plus an eraser (71 tools in all).

- drawing-tools: tools can take a variable number of points (`maxPoints`), be drawn freehand
  (`input: 'freehand'`, one press-drag, smoothed and simplified to at most 1000 points) or be closed by
  clicking the first point (`closable`). Polylines and paths end with Enter, a double-click or a second click
  on the last point; Backspace takes back the last point while placing. `ERASER_TOOL` turns the pointer into
  an eraser that removes the unlocked drawings it touches, one undo step per gesture. New `freehand` category
  (also in `useDrawingToolbar`). Snapshots are now version 2 (`DRAWINGS_SCHEMA_VERSION`); version 1 snapshots
  load unchanged. New exports: `ERASER_TOOL`, `MAX_TOOL_POINTS`, `pointRange`, `geometry.simplifyPath`.
- i18n: English, Persian and Arabic names of the new tools, the eraser and the freehand group.
- ui: the new tools in the sidebar (path with the lines, shapes in their flyout, a Freehand flyout with
  brush, highlighter and the eraser), each with its own icon.
