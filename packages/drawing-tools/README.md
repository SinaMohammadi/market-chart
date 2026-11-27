# @market-chart/drawing-tools

Interactive drawings for `@market-chart/core`: 42 tools with selection, dragging, handles, magnet snapping, undo/redo,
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

const saved = drawings.serialize(); // { version: 1, drawings: [...] }, plain JSON
drawings.load(saved, { resolveSeriesId: (stored) => mapping[stored] });
```

## How it works

- **Anchors in data space.** Each point is `{ time, price }`. Times snap to bar centres and can lie in the future;
  prices use the attached series' price scale. Drawings therefore follow scrolling, zooming, scale changes and
  realtime updates.
- **Built on the public chart API.** Input goes through a plugin input handler, which takes over a gesture before the
  chart would pan. Drawings render in pane layers: resting drawings on the main surface, the drawing being created
  or dragged on the overlay surface, so dragging repaints only the overlay.
- **Creation:** click-click for every tool, or press-drag-release for two-point tools. One-click tools (long/short
  position) are created with sensible defaults. Escape cancels.
- **Editing:**
  - Click to select, Shift+click to add to the selection.
  - Drag the body to move the drawing; drag a handle to move one anchor.
  - Locked drawings can be selected but not moved.
  - Grouped drawings are selected and moved together.
- **Keyboard** (chart focused): Delete/Backspace, Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y, Ctrl/⌘+C, Ctrl/⌘+V, Esc.
- **Magnet:** `off`, `weak` (snaps to the nearest open/high/low/close within 15 px) or `strong` (always snaps).
- **History:** every change is one undo step, and a whole drag counts as one step. The stack holds up to 200 steps.
- **Persistence:** snapshots are versioned. Every drawing is validated on load (type, anchor count, finite numbers,
  style values, id format), and invalid entries are skipped and reported. A migration table is in place for future
  schema versions.

## Tools

| Category  | Tools                                                                                                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lines     | Trend Line, Ray, Extended Line, Arrow, Horizontal Line, Horizontal Ray, Vertical Line                                                                                                           |
| Shapes    | Rectangle, Circle, Ellipse, Parallel Channel                                                                                                                                                    |
| Text      | Text, Note, Callout, Price Label                                                                                                                                                                |
| Measure   | Long Position, Short Position (with risk/reward), Price Range, Date Range, Date and Price Range, Fixed Range Volume Profile                                                                     |
| Fibonacci | Retracement, Trend-Based Extension, Fan, Channel, Time Zones, Arcs, Wedge                                                                                                                       |
| Gann      | Gann Fan, Gann Box, Gann Square, Gann Square Fixed                                                                                                                                              |
| Patterns  | Pitchfork, Schiff Pitchfork, Modified Schiff Pitchfork, Regression Channel, Elliott Impulse (12345), Correction (ABC), Triangle (ABCDE), Double Combo (WXY), Triple Combo (WXYXZ), Cyclic Lines |

Conventions:

- **Fibonacci retracement:** level 0 is at the second point and level 1 at the first.
- **Pitchforks:** the median line starts at the first point (Andrews), halfway between the first two points in
  price only (Schiff), or halfway in both time and price (modified Schiff).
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
- **Custom data-driven tools** read the source through `compute(drawing, data)`: `data.values(from, to)` (closes)
  and `data.bars(from, to)` (OHLC and volume).

## React (headless)

```tsx
import { useDrawingToolbar } from '@market-chart/drawing-tools/react';

function Toolbar() {
  const { manager, groups, activeTool, canUndo } = useDrawingToolbar(); // inside <Chart>, or pass the chart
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

const crossLine = defineTool({
  type: 'cross-line',
  name: 'Cross Line',
  category: 'lines',
  points: 1,
  draw(ctx, d, view, state) {
    const x = view.timeToX(d.points[0].time);
    const y = view.priceToY(d.points[0].price);
    render.stroke(ctx, d.style, state);
    render.line(ctx, { x, y: 0 }, { x, y: view.height });
    render.line(ctx, { x: 0, y }, { x: view.width, y });
  },
  distance: (d, view, x, y) =>
    Math.min(
      Math.abs(x - view.timeToX(d.points[0].time)),
      Math.abs(y - view.priceToY(d.points[0].price)),
    ),
});

const manager = new DrawingManager(chart, {
  registry: createDefaultToolRegistry().register(crossLine),
});
```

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
`MAX_LOADED_DRAWINGS` = 5000) from an untrusted snapshot; the rest are reported in `errors`. Drawing text is drawn
on the canvas or shown as React text, never parsed as HTML.
