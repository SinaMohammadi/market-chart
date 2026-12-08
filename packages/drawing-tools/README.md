# @market-chart/drawing-tools

Interactive drawings for `@market-chart/core`: 83 tools with selection, dragging, handles, magnet snapping, undo/redo,
copy/paste, locking, grouping, z-order and validated JSON persistence.

```ts
import { createChart } from '@market-chart/core';
import { getDrawingManager } from '@market-chart/drawing-tools';

const chart = createChart(el);
chart.addSeries('candlestick').setData(bars);

const drawings = getDrawingManager(chart, { magnet: 'weak' });
drawings.setActiveTool('fib-retracement'); // the user clicks twice (or drags) on the chart
drawings.on('textEdit', ({ id }) => openEditor(id)); // text tools ask the app for text

// Programmatic use
const line = drawings.add({
  type: 'trend-line',
  points: [
    { time, price },
    { time: t2, price: p2 },
  ],
});
drawings.update(line.id, { style: { lineColor: '#ff9800' } });
drawings.undo();

const saved = drawings.serialize(); // { version: 2, drawings: [...] }, plain JSON
drawings.load(saved, { resolveSeriesId: (stored) => mapping[stored] });
```

## How it works

- **Anchors in data space.** Each point is `{ time, price }`. Times snap to bar centres (freehand strokes keep
  times between bars) and can lie in the future; prices use the attached series' price scale. Drawings therefore follow scrolling, zooming, scale changes and
  realtime updates. **Anchored text** is the exception: its point is a fraction of the pane (`time` 0 = left edge …
  1 = right edge, `price` 0 = top … 1 = bottom), so it stays at the same place on screen. A tool opts in with
  `space: 'pane'`; such anchors must lie between 0 and 1, are moved by the dragged pixels and are never snapped.
- **Built on the public chart API.** Input goes through a plugin input handler, which takes over a gesture before the
  chart would pan. Drawings render in pane layers: resting drawings on the main surface, the drawing being created
  or dragged on the overlay surface, so dragging repaints only the overlay.
- **Creation:** click-click for every tool, or press-drag-release for two-point tools. One-click tools (long/short
  position) are created with sensible defaults. Escape cancels; Backspace takes back the last point placed.
  - **Polyline and path** take a point per click and end with Enter, a double-click, or a second click (or tap)
    on the last point; a click on the first point closes the polyline. They stop at 100 points.
  - **Brush and highlighter** record one press-drag-release as a stroke (mouse, pen or finger). The stroke is
    smoothed when drawn and simplified when released (no recorded point is dropped if it lies more than 0.75 px
    from the kept stroke), so it keeps at most 1000 points. A press without movement leaves a dot.
  - **Eraser:** `setActiveTool(ERASER_TOOL)`; a press or drag removes every unlocked drawing it touches (the one
    under the pointer is highlighted first). One gesture is one undo step; a cancelled gesture puts the drawings
    back. It stays active until Escape or another tool.
  - **Measure ruler:** Shift+drag on empty chart space (mouse), or `setActiveTool(RULER_TOOL)` and a drag (any
    pointer, so touch too), shows the price change, percent, bars and time between two points without making a
    drawing or an undo step. The points follow the magnet. The result stays until the next press or Escape;
    `measurement()` returns it and the `measure` event reports each change (`null` when cleared). The ruler tool
    goes back to the cursor after one measurement unless `keepToolActive` is on.
- **Editing:**
  - Click to select, Shift+click to add to the selection.
  - Drag the body to move the drawing; drag a handle to move one anchor. A tool may move only some anchors with
    the body (`moveBody`): dragging a bars pattern's copy leaves its source range in place.
  - Alt+drag (Option on a Mac) on a drawing drags a copy and leaves the original in place; one undo step.
  - Locked drawings can be selected but not moved.
  - Grouped drawings are selected and moved together.
- **Keyboard** (chart focused): Delete/Backspace, Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y, Ctrl/⌘+C, Ctrl/⌘+V,
  Ctrl/⌘+A (selects every drawing), Esc; while placing, Enter (ends a polyline or path) and Backspace (removes the
  last point). Enter with one unlocked text drawing selected asks for its text (the `textEdit` event), like a
  double-click. The arrow keys move the selected drawings: Left/Right one bar (Shift: 10 bars), Up/Down one pixel
  (Shift: 10 pixels); presses less than a second apart are one undo step. With nothing selected the arrow keys
  scroll the chart as usual.
- **Magnet:** `off`, `weak` (snaps to the nearest open/high/low/close within 15 px) or `strong` (always snaps).
  Freehand strokes and anchored text are never snapped.
- **History:** every change is one undo step, and a whole drag counts as one step. The stack holds up to 200 steps.

## Working with many drawings

The first five act on the selection when no ids are given, skip locked drawings, and are one undo step each.

| Method                                            | Does                                                                                                                                                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selectAll()`                                     | Selects every visible drawing (Ctrl/⌘+A).                                                                                                                                                                     |
| `duplicate(ids?)`                                 | Copies the drawings 5 bars later and selects the copies, without touching the clipboard.                                                                                                                      |
| `nudge(bars, pixels, ids?)`                       | Moves the drawings by whole bars and by screen pixels (the arrow keys).                                                                                                                                       |
| `align(edge, ids?)`                               | Lines up two or more drawings on an edge or the centre of the box around them all: left, center, right (by whole bars), top, middle or bottom.                                                                |
| `setStyle(style, ids?)`                           | Changes the style of several drawings at once.                                                                                                                                                                |
| `setDrawingsLocked(on)` / `setDrawingsHidden(on)` | Locks or hides every drawing at once without changing each drawing's own flag (`modeChange` event). Not saved and not in the history. Hidden drawings cannot be selected; drawing a new one shows them again. |

## Favourite tools, default styles and templates

```ts
manager.setFavoriteTool('fib-retracement', true); // favoriteTools() → ['fib-retracement']
manager.setToolStyle('trend-line', { lineColor: '#e91e63', lineWidth: 2 }); // new trend lines start like this
manager.saveStyleTemplate('trend-line', 'Bold', { lineWidth: 4 }); // styleTemplates('trend-line')
manager.setStyle(manager.styleTemplates('trend-line')[0]!.style); // apply a template to the selection

const saved = manager.toolPreferences(); // plain JSON: { version, favorites, styles, templates }
const { errors } = manager.loadToolPreferences(saved); // untrusted input is checked entry by entry
```

Each change emits `preferencesChange`. Template names are cleaned like drawing text (at most
`MAX_TEMPLATE_NAME` = 40 characters); a tool keeps its 20 newest templates (`MAX_TEMPLATES_PER_TOOL`), 200 in all
(`MAX_STYLE_TEMPLATES`), and there are at most 100 favourites (`MAX_FAVORITE_TOOLS`). [`@market-chart/ui`](../ui)
stores these in its interface preferences and shows favourites as sidebar buttons.

## Drawings per symbol

```ts
import { createSymbolDrawings } from '@market-chart/drawing-tools';
import { valueProvider } from '@market-chart/persistence';

const perSymbol = createSymbolDrawings(manager);
perSymbol.setSymbol('BTCUSD'); // drawings already on the chart become BTCUSD's
perSymbol.setSymbol('ETHUSD'); // BTCUSD's are stored, ETHUSD's (none yet) are shown

// Saved with the layout through @market-chart/persistence:
const drawingsState = valueProvider(
  () => perSymbol.snapshot(),
  (data) => perSymbol.load(data),
  (onChange) => perSymbol.on('change', onChange),
);
```

Switching symbols starts the undo history again, so undo never reaches another symbol's drawings. `load()`
validates every symbol name (1–64 characters, no control characters) and drawing, keeps at most `maxSymbols`
(default 500, least recently used dropped first) and maps stored series ids with `resolveSeriesId` (default: the
same id, else the chart's main series).

- **Persistence:** snapshots are versioned (`DRAWINGS_SCHEMA_VERSION` = 2). Every drawing is validated on load
  (type, anchor count within the tool's range, finite numbers, pane fractions between 0 and 1, style values, id
  format), and invalid entries are skipped and reported. Version 2 lets polylines, paths and strokes keep a
  variable number of points; version 1 snapshots load unchanged (the migration only copies them), and a library
  that only knows version 1 refuses a version 2 snapshot as a whole instead of dropping drawings one by one.

## Tools

| Category  | Tools                                                                                                                                                                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lines     | Trend Line, Ray, Extended Line, Arrow, Horizontal Line, Horizontal Ray, Vertical Line, Info Line, Trend Angle, Cross Line, Path                                                                                                                                                                                              |
| Shapes    | Rectangle, Circle, Ellipse, Parallel Channel, Flat Top/Bottom, Disjoint Channel, Triangle, Rotated Rectangle, Polyline, Arc, Curve, Double Curve                                                                                                                                                                             |
| Freehand  | Brush, Highlighter (and the eraser, a mode of the manager: `ERASER_TOOL`)                                                                                                                                                                                                                                                    |
| Text      | Text, Note, Callout, Price Label, Anchored Text, Comment, Signpost, Flag Mark, Arrow Mark Up, Arrow Mark Down, Price Note                                                                                                                                                                                                    |
| Measure   | Long Position, Short Position (with risk/reward), Price Range, Date Range, Date and Price Range, Fixed Range Volume Profile, Bars Pattern, Projection, Forecast, Anchored VWAP, Anchored Volume Profile; the measure ruler (`RULER_TOOL`)                                                                                    |
| Fibonacci | Retracement, Trend-Based Extension, Fan, Channel, Time Zones, Arcs, Wedge, Speed Resistance Fan, Speed Resistance Arcs, Circles, Spiral, Trend-Based Time                                                                                                                                                                    |
| Gann      | Gann Fan, Gann Box, Gann Square, Gann Square Fixed                                                                                                                                                                                                                                                                           |
| Patterns  | Pitchfork, Schiff Pitchfork, Modified Schiff Pitchfork, Inside Pitchfork, Pitchfan, Regression Channel, Elliott Impulse (12345), Correction (ABC), Triangle (ABCDE), Double Combo (WXY), Triple Combo (WXYXZ), Cyclic Lines, Time Cycles, Sine Line, XABCD, Cypher, ABCD, Three Drives, Head and Shoulders, Triangle Pattern |

Conventions:

- **Fibonacci retracement:** level 0 is at the second point and level 1 at the first.
- **Pitchforks:** the median line starts at the first point (Andrews), halfway between the first two points in
  price only (Schiff), or halfway in both time and price (modified Schiff). The **inside pitchfork** keeps the
  Andrews median but starts its two outer lines halfway from the first point to the second and to the third, so
  they run inside the Andrews fork. The **pitchfan** draws rays from the first point through the second, the third
  and the `levels` between them (fractions of the way from the second to the third; default 0, ¼, ½, ¾, 1).
- **Speed resistance fan:** rays from the first point through ⅓, ⅔ and all of the price move at the second
  point's time, and through ⅓ and ⅔ of the bars at the second point's price, inside a dotted box. **Speed
  resistance arcs:** half circles around the first point, facing the second, at ⅓, ⅔ and all of the distance
  between them. Both take their fractions from `levels`.
- **Fibonacci circles:** concentric circles around the middle of the two points; level 1 passes through both.
  **Fibonacci spiral:** a golden spiral around the first point through the second, growing by φ every quarter
  turn and turning counter-clockwise. Circles, arcs and the spiral are drawn in screen pixels, so they keep
  their shape (and change their prices) when the chart is zoomed.
- **Trend-based Fibonacci time:** vertical lines at the third point plus each level times the bars from the
  first point to the second (default 0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618, 4.236), labelled at the
  bottom of the pane.
- **Time cycles:** half ellipses one period wide (the time between the two points), starting at the earlier
  point and repeating to the right; the base is at the first point's price and the second point's price sets
  how high they reach. **Sine line:** a wave across the pane with the first point as one extreme and the second
  as the next opposite extreme (half a period apart).
- Level numbers (Fibonacci levels) are drawn with the chart's digits and always left to right, also in a
  right-to-left chart. Where levels crowd together (circles, trend-based time), a label that would overlap the
  previous one is left out; the line is still drawn.
- **Info line:** a segment labelled with its price change (and percent of the first price), bars, time, on-screen
  angle (0° to the right, positive upwards) and on-screen length in px. **Trend angle** shows only the angle, as
  an arc from a horizontal at the first point.
- **Flat top/bottom:** a trend line between the first two points and a horizontal side at the third point's price
  over the same span. **Disjoint channel:** the second line starts at the third point's price, at the first
  point's time, with the opposite slope (a widening or narrowing channel). Only the third point's price matters;
  its handle sits on the second side. Both fill the zone between their sides and can be extended.
- **Cross line:** a horizontal and a vertical line through one point, with its price.
- **Harmonic patterns** are drawn leg by leg with dashed connectors that show price ratios (the price move of
  one leg divided by another): **XABCD** shows XB (AB / XA), AC (BC / AB), BD (CD / BC) and XD (AD / XA) and
  fills the X–A–B and B–C–D triangles; **cypher** shows XB (AB / XA), XC (XC / XA) and XD (CD / XC); **ABCD**
  shows BC / AB and CD / BC; **three drives** (start, drive 1, A, drive 2, B, drive 3) shows each correction
  against the drive before it and each later drive against the correction before it. Ratios are left out
  while a leg they need is missing (as the pattern is being placed) or has no price move.
- **Head and shoulders:** seven points (start, left shoulder, neckline, head, neckline, right shoulder, end);
  the humps are filled, the neckline runs through the two neckline points across the pattern, and the parts
  are named with the `leftShoulder`, `head` and `rightShoulder` texts. Upside down it is an inverse head and
  shoulders, named below the points.
- **Triangle pattern:** sides through points 1–3 and 2–4, filled between them up to the apex when they meet
  to the right of the points, otherwise to a quarter of the pattern's width after its last point.
- **Rotated rectangle:** the first two points make one side at any angle; the third sets the width (its distance
  from that side). Its third handle sits in the middle of the far side; dragging a corner of the first side keeps
  the width. It is built in screen pixels, so it stays a rectangle when the chart is zoomed.
- **Polyline:** open, or closed (the first point repeated at the end) and then filled. **Path:** an open line with
  an arrow head at its last point.
- **Arc:** a circle arc from the first point to the second through the third, filled between the arc and the
  line joining its ends; a straight line when the three points are in line. **Curve:** a smooth curve from the
  first point to the second that passes through the third halfway. **Double curve:** an S curve whose first half
  passes through the third point and whose second half bends the same amount to the other side.
- **Brush:** a freehand line; with a fill colour the stroke is closed and filled. **Highlighter:** wide (12 px)
  see-through ink. Strokes have no handles: a selected stroke shows a dashed box and moves as a whole.
- **Text marks:** **comment** is a balloon above the point, its tail on the point, opening towards the reading
  direction (to the left in a right-to-left chart). **Signpost** raises a plate on a pole above the point, or
  below it when there is no room at the top of the pane. **Flag mark** is a small flag without text. **Arrow mark
  up / down** point at the bar and price from below / above (green and red by default), with optional text on
  the far side. **Price note** joins a price point to a label with that price (in the chart's digits) and the
  note. The text of every text tool is drawn after `safeText`, line by line (control and bidi-control characters
  replaced), and keeps the digits the user typed.
- **Gann square:** a box with a grid at its levels, arcs around the first corner and the Gann angles (1×8 … 8×1)
  from it. **Gann square fixed** keeps the price-per-bar ratio it was drawn with when a corner is dragged, so its
  angles keep their meaning.
- **Regression channel:** a least-squares fit of the source closes between its two points. The `levels` setting
  gives the standard-deviation multiples of the outer lines (default ±2σ).
- **Long/Short Position:** these are the risk/reward tools; they show the target, the stop and the R:R ratio.
- **Fixed range volume profile:** the volume at each price between its two points (24 rows, drawn from the left
  point), split into up and down bars, with the value area (70 %) highlighted and the point of control (POC)
  line and price. Each bar's volume is spread evenly over its range; without volume it counts bars. It follows
  new and corrected bars and the anchors when dragged. The row count is fixed for now.
- **Ranges and projections** label the change as "±change (±percent)" and "bars · time" in the chart's words
  (`bars`, `days`, `hours`, `minutes` texts) and digits.
- **Bars pattern:** copies the bars between its first two points (at most 500) to the third point, with the
  first copied bar opening at that point's price; up bars hollow, down bars filled. A dashed box shows the source
  range while placing, hovered or selected.
- **Projection:** a measured move. The move from the first point to the second (in bars and price) is repeated
  from the third; the box and arrow end at the target, labelled with its price, change, bars and time.
- **Forecast:** an arrow from now (first point) to a target price and time (second point). When a later bar
  touches the target by that time the label says `reached` (green); once that time has passed without it,
  `missed` (red).
- **Anchored VWAP:** the volume-weighted average of the typical price (high + low + close) / 3 from the bar of
  its point to the last bar, following new bars; without volume every bar weighs the same. The `levels` setting
  adds bands at multiples of the standard deviation (1 and 2, hidden by default). Its handle sits on the first
  value.
- **Anchored volume profile:** the fixed range profile from the bar of its point to the last bar; it grows as
  bars arrive.
- **Custom data-driven tools** read the source through `compute(drawing, data)`: `data.values(from, to)` (closes)
  and `data.bars(from, to)` (OHLC and volume). The result is passed to `draw`, `distance` and `handles`, so
  handles can sit on computed values (the anchored VWAP's does).

## Words on the chart and style fields

Tools that draw words (info line, trend angle, ranges, projections, head and shoulders, forecast) take them from
the manager, English by default:

```ts
drawings.setTexts({ bars: '{count} کندل', days: '{n} روز', hours: '{n} ساعت' });
drawings.texts(); // keys: bars, angle, length, days, hours, minutes, leftShoulder, head, rightShoulder, reached, missed
```

`@market-chart/ui` does this for you from its dictionaries (`drawingText.*` keys) when the language changes.
Values are cleaned with `safeText` (control and bidi-control characters, at most 40 characters). Numbers in these
labels follow the chart's `localization.localizeNumbers` (for example Persian digits).

Each tool can list the style groups it uses in `styleFields` (`line`, `fill`, `text`, `labels`, `extend`,
`levels`); the ui package's properties dialog shows only those. Tools without the list get
`DEFAULT_STYLE_FIELDS` (`line`, `fill`, `text`, `labels`).

## React (headless)

```tsx
import { useDrawingToolbar } from '@market-chart/drawing-tools/react';

function Toolbar() {
  // inside <Chart>, or pass the chart; also selection, drawings, canRedo, magnet, favorites,
  // drawingsLocked and drawingsHidden
  const { manager, groups, activeTool, canUndo } = useDrawingToolbar();
  return (
    <>{/* render your own buttons and call manager.setActiveTool(type), manager.undo() … */}</>
  );
}
```

## Custom tools

```ts
import {
  defineTool,
  createDefaultToolRegistry,
  DrawingManager,
  geometry,
  render,
} from '@market-chart/drawing-tools';

// A band of ±1 % around one price, across the whole pane.
const priceBand = defineTool({
  type: 'price-band',
  name: 'Price Band',
  category: 'lines',
  points: 1,
  styleFields: ['line', 'fill'], // what a style dialog shows for it
  // Variable-point tools also set maxPoints (and input: 'freehand' or closable: true); see DrawingToolDefinition.
  draw(ctx, d, view, state) {
    const price = d.points[0].price;
    const top = view.priceToY(price * 1.01);
    const bottom = view.priceToY(price * 0.99);
    render.fillBox(ctx, { left: 0, right: view.width, top, bottom }, d.style.fillColor);
    render.stroke(ctx, d.style, state);
    render.line(ctx, { x: 0, y: top }, { x: view.width, y: top });
    render.line(ctx, { x: 0, y: bottom }, { x: view.width, y: bottom });
  },
  distance: (d, view, x, y) => {
    const price = d.points[0].price;
    const top = view.priceToY(price * 1.01);
    const bottom = view.priceToY(price * 0.99);
    return y >= top && y <= bottom ? 0 : Math.min(Math.abs(y - top), Math.abs(y - bottom));
  },
});

const manager = new DrawingManager(chart, {
  registry: createDefaultToolRegistry().register(priceBand),
});
```

Labels drawn by a custom tool should go through `safeText` (from `@market-chart/core`), or `userText` (from this
package, multi-line) for drawing text, when they contain application or user text, and can use `view.texts` and `view.localizeDigits` to follow the chart's language.

## Sharing drawings between charts

```ts
const unlink = linkDrawings([hourlyDrawings, dailyDrawings], { filter: (d) => d.type !== 'text' });
```

Adding, editing, moving or removing a drawing on one chart does the same on the others (same id, same times and
prices, so it lines up on any interval). Existing drawings are shared when linking; selection is not. Link the
charts that show the same symbol; `seriesFor` picks the series on each chart (default: its main series).

## Not included yet

- A toolbar inside this package. The ready-made sidebar, context menus and drawing-properties dialog are in
  [`@market-chart/ui`](../ui); `useDrawingToolbar` builds your own.
- A shared clipboard: each chart of a layout has its own.

## Security

`DrawingManager.load(snapshot, { maxDrawings })` loads at most `maxDrawings` drawings (default
`MAX_LOADED_DRAWINGS` = 5000) from an untrusted snapshot; the rest are reported in `errors`. A drawing has at most its
tool's `maxPoints` points (1000 for strokes, `MAX_TOOL_POINTS` = 2000 for any tool). Drawing text is drawn
on the canvas (control and bidi-control characters replaced) or shown as React text, never parsed as HTML.
