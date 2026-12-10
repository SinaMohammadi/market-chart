# @market-chart/drawing-tools

## 0.8.0

### Patch Changes

- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [cb743d1]
- Updated dependencies [caa894b]
  - @market-chart/core@0.8.0

## 0.7.0

### Patch Changes

- @market-chart/core@0.7.0

## 0.6.0

### Minor Changes

- 7291551: Annotation drawing tools: anchored text, comment balloon, signpost, flag mark, arrow marks up and down, and
  price note (78 tools in all).

  - drawing-tools: tools can keep their anchors on the pane instead of in time and price (`space: 'pane'`,
    fractions 0…1 of the pane's width and height): anchored text stays at the same place on screen, is moved by
    the dragged pixels, is never snapped by the magnet, and anchors outside the pane are refused by `add()` and
    `load()`. Enter with one unlocked text drawing selected asks for its text (`textEdit`), the keyboard path to
    a double-click. The text of every text tool, including the existing text, note, callout and price label, is
    now drawn after `safeText` line by line, so control and bidi-control characters typed by users do not reach
    the canvas. New export: `userText`.
  - i18n: English, Persian and Arabic names of the new tools.
  - ui: the new tools in the Text flyout of the sidebar, each with its own icon.

- 7291551: Six chart pattern tools: XABCD and cypher (harmonic ratios on dashed connectors, filled triangles), ABCD,
  three drives, head and shoulders (filled humps, neckline, named parts) and triangle pattern (sides to the
  apex, filled) (62 tools in all).

  - drawing-tools: `DrawingTexts` gains `leftShoulder`, `head` and `rightShoulder` for the head and shoulders
    names. Ratios and letters use the chart's digits and are drawn left to right in a right-to-left chart.
  - i18n: English, Persian and Arabic names of the new tools and `drawingText.leftShoulder`, `drawingText.head`
    and `drawingText.rightShoulder`.
  - ui: the new tools in the Patterns flyout with their own icons; the head and shoulders names follow the
    interface language.

- 7291551: Seven more drawing tools: speed resistance fan, speed resistance arcs, Fibonacci circles, Fibonacci spiral,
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

- 7291551: Seven more drawing tools: info line (price change, bars, time, angle and length), trend angle, cross line,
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

- 7291551: Measure and projection drawing tools: bars pattern, projection, forecast, anchored VWAP and anchored volume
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

- 7291551: Shapes and freehand drawing tools: triangle, rotated rectangle, polyline (open or closed), path (with an arrow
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

- 7291551: Drawing workflow: keyboard nudge, select all, duplicate, Alt+drag copies, align, lock all and hide all,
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

### Patch Changes

- @market-chart/core@0.6.0

## 0.5.0

### Patch Changes

- @market-chart/core@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [04ea34a]
  - @market-chart/core@0.4.0

## 0.3.0

### Minor Changes

- e4a2d33: Fixed range volume profile as a drawing tool (`fixed-range-volume-profile`, in the Measure group): the volume at each price between two points, split into up and down bars, with the value area and the point of control. It follows new and corrected bars and dragged anchors. Data-driven tools can now read OHLC and volume through `DrawingDataAccess.bars(from, to)`. Every built-in tool is named in English, Persian and Arabic.
- 8643f4d: More drawing tools: Modified Schiff Pitchfork, Elliott Triangle (ABCDE), Double Combo (WXY) and Triple Combo (WXYXZ) waves, Gann Square and Gann Square Fixed (keeps its price-per-bar ratio when resized), named in English, Persian and Arabic. `linkDrawings(managers)` shares drawings between charts, for example a layout's charts of one symbol on different intervals.

  **Changed:** the Schiff Pitchfork now starts its median line halfway between the first two points in price only, at the first point's time, as the Schiff pitchfork is defined. Before, it also moved halfway in time, which is the modified Schiff pitchfork (now its own tool, `modified-schiff-pitchfork`). Saved Schiff pitchforks keep their points but their median line starts earlier; to keep the old look, replace `"schiff-pitchfork"` with `"modified-schiff-pitchfork"` in saved drawing snapshots before loading them.

### Patch Changes

- Updated dependencies [b7b6cfe]
- Updated dependencies [13adcaf]
  - @market-chart/core@0.3.0

## 0.2.0

### Minor Changes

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

- 13703f1: Fix timeline synchronisation: the view keeps its timestamps when bars are inserted or the latest series is shortened; indicators recompute after corrections of older bars (recent bars re-run only the tail) and drop values of bars that became whitespace; regression channels stay aligned when other series change the timeline and no longer slow realtime on large series; the datafeed loads and trims history by its own bars and avoids gaps from trims during page loads; restored views re-resolve their saved times. `dataChanged` now reports `update: { kind, time }`.
- Updated dependencies [13703f1]
  - @market-chart/core@0.1.1
  - @market-chart/react@0.1.1
