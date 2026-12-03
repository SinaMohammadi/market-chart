# @market-chart/overview

Views of many symbols at once, and other views without a time axis:

- **Market map** (treemap): tiles sized by market cap or volume, coloured by change, grouped by sector, with
  drill-down into a sector.
- **Heat map grid**: equal tiles per symbol (a watchlist) or per sector, coloured by change.
- **Correlation matrix**: pairwise correlation of returns as a coloured grid.
- **Depth chart**: an order book's cumulative bids and asks as stepped areas around the mid price.
- **Sparklines**: small line charts without axes for watchlists and tables.

They share the charts' canvas surfaces, themes (`dark`, `light` or your own), translations (English, Persian
and Arabic built in, right-to-left layouts, local digits) and accessibility conventions. Computations are pure
functions you can use on their own (`squarify`, `correlationMatrix`, `depthLevels`…). Nothing touches the DOM
at import time, so the package can be imported on a server.

```sh
npm install @market-chart/core @market-chart/overview
# optional: @market-chart/i18n (shared translations), @market-chart/react + react (components)
```

All data in the examples is **simulated**.

## Market map

```ts
import { createMarketMap } from '@market-chart/overview';

const map = createMarketMap(element, {
  theme: 'dark',
  sizeLabel: 'Market cap',
  colorScale: { range: 3 }, // ±3 % reaches the full up/down colour
});
map.setData([
  { symbol: 'SYN:AAA', name: 'Alpha (simulated)', group: 'Technology', size: 2.1e12, change: 1.4 },
  { symbol: 'SYN:BBB', group: 'Technology', size: 8.5e11, change: -0.6 },
  { symbol: 'SYN:CCC', group: 'Energy', size: 3.2e11, change: null }, // no change: neutral tile
]);
map.on('select', ({ item }) => {
  if (item.type === 'item') openChart(item.item.symbol);
});
map.on('drill', ({ group }) => console.log(group ?? 'all sectors'));
```

- Tiles are laid out with the squarified algorithm (near-square tiles, largest first) inside one rectangle per
  group; each group has a header with its size-weighted average change. Without `group` values, or with
  `grouped: false`, the map is one treemap.
- Clicking a group header (or Enter on it) shows only that group with a back bar; Escape or the back bar returns.
  `drillDown(group)`, `drillUp()` and `currentGroup()` do the same from code; `drillDown: false` turns it off.
- Labels shrink and drop the change line as tiles get smaller; tiny tiles stay unlabelled (the tooltip, the
  keyboard and the table still give their values).
- `formatSize` formats sizes (default compact: `2.1T`), `tileGap` and `groupGap` set the gaps, `maxItems`
  (default 5,000) bounds the input.

## Heat map grid

```ts
import { createHeatMapGrid } from '@market-chart/overview';

const grid = createHeatMapGrid(element, { mode: 'symbols', sort: 'change' });
grid.setData([
  { symbol: 'SYN:AAA', group: 'Technology', change: 1.4, value: 182.3 },
  { symbol: 'SYN:BBB', group: 'Finance', change: -0.6, value: 41.07 },
]);
grid.applyOptions({ mode: 'groups' }); // one tile per sector with the average change; select one to open it
```

Options: `mode` (`symbols` or `groups`), `sort` (`none`, `change`, `symbol`), `aspect` (preferred tile shape,
default 1.6), `columns`, `gap`, `valueDecimals`, `drillDown`.

## Correlation matrix

```ts
import { correlationMatrix, createCorrelationMatrix } from '@market-chart/overview';

const view = createCorrelationMatrix(element, { triangle: 'lower' });
view.setSeries(
  [
    { symbol: 'AAA', data: barsOfAaa }, // OHLC bars (closes) or { time, value } points
    { symbol: 'BBB', data: barsOfBbb },
  ],
  { returns: 'log', window: 120, minOverlap: 20 },
);

// Or compute it yourself (e.g. on a server or in a worker) and pass the result:
view.setMatrix(correlationMatrix(inputs, { returns: 'simple' }));
```

Returns are aligned by time for each pair (a symbol with a shorter history still correlates over its own
period); pairs with fewer than `minOverlap` shared returns are left empty. `returns: 'none'` correlates the
values as they are.

## Depth chart

```ts
import { createDepthChart } from '@market-chart/overview';

const depth = createDepthChart(element, {
  range: 0.02,
  priceFormat: { type: 'price', precision: 2 },
});
depth.setBook({
  bids: [
    [100.0, 2],
    [99.9, 5],
  ],
  asks: [
    [100.1, 3],
    [100.2, 1],
  ],
});
```

Bids and asks are `[price, size]` levels in any order (`OrderBookSnapshot` from `@market-chart/charts` fits);
repeated prices are merged and unusable levels skipped. `range` keeps prices within a fraction of the mid price,
`maxLevels` the nearest levels. The plot is not mirrored in right-to-left layouts (prices rise to the right,
like the charts); its texts follow the language.

## Sparklines

```ts
import { createSparkline, drawSparkline } from '@market-chart/overview';

const spark = createSparkline(cell, {
  data: bars, // OHLC bars, { time, value } points or plain numbers
  label: 'SYN:AAA',
  width: 120,
  height: 32,
  curve: 'smooth',
  colorMode: 'baseline', // green above the first value (or `baseline`), red below
  markers: ['high', 'low', 'last'],
  markerLabels: true,
  valueLabel: true, // last value in the corner; the hovered value while scrubbing
});
spark.on('hover', ({ point }) => showInRow(point)); // { index, value, time, change, changePercent, bar }
spark.on('select', ({ point }) => openChart(point.time));

// Many rows on one canvas (context already scaled for the pixel ratio), without interaction:
rows.forEach((row, i) =>
  drawSparkline(
    ctx,
    row.closes,
    { x: 300, y: i * 32, width: 100, height: 28 },
    { curve: 'smooth' },
  ),
);
```

**Styles.** `type`: `line` (default), `columns` (coloured by the move from the previous value), `candles`
(mini OHLC candles from bars, scaled to their highs and lows) or `winloss` (equal bars up or down for each rise
or fall). `curve`: `linear`, `smooth` (monotone: never above the highest or below the lowest point between two
points, so it never shows a price that did not happen) or `step`. `colorMode`: `trend` (one colour by the
overall move) or `baseline` (split colour at the baseline). Also `fill`, `lineWidth`, `color`, `upColor`,
`downColor`, `background` (transparent by default), `priceFormat` and `theme`.

**Scrubbing.** Moving over the sparkline (or dragging on a touch screen; vertical scrolling still works) shows
a dashed crosshair and a haloed dot on the nearest point, dims everything after it, and opens a floating
tooltip with the date, the value, the change from the first value (amount and percent, in the up or down
colour) and, for bars, open, high, low, close and volume. The tooltip lives in the document body, so a table
cell's `overflow: hidden` does not cut it off; `tooltip: false` turns it off and `tooltipFormat` replaces its
lines. Dates use the language, its digits, `timeZone` and `calendar` (Gregorian by default, like the chart
axes); `formatTime` replaces them. A scrub stays on its point when new data arrives (realtime) and reports the
point's new value. `interactive: false` makes it a plain picture; `animate` draws the line in from the left
(not with reduced motion).

**Accessibility.** By default a sparkline is an image (`role="img"`) labelled with its trend, low and high
("SYN:AAA: up +3.20%, low 98.10, high 104.60") and takes no keyboard focus, so a table of hundreds stays quick
to move through. With `focusable: true` it becomes a focusable group: Left and Right arrows, Home and End scrub,
Enter selects, Escape leaves, and each point is announced ("Jan 5, 2024, 103.00, +3.00 (+3.00%)").

## React

```tsx
import {
  CorrelationMatrixView,
  DepthChartView,
  HeatMapGridView,
  MarketMapView,
  Sparkline,
} from '@market-chart/overview/react';

<MarketMapView data={items} height={420} onSelect={(node) => …} onDrill={(group) => …} />
<HeatMapGridView data={items} mode="groups" />
<CorrelationMatrixView series={inputs} correlation={{ returns: 'log' }} />
<DepthChartView book={book} range={0.02} />
<Sparkline data={closes} label="SYN:AAA" width={110} height={26} onHover={(point) => …} />
```

Each component creates its view on mount, passes changed props with `applyOptions`, and destroys it on unmount;
a `ref` gives the view instance. Inside a `<ChartProvider>` the views use its language, direction and digits; a `locale` prop overrides it.
On a server they render an empty container of the given size.

## Languages, right to left and digits

```ts
createMarketMap(element, { i18n: ui.i18n }); // follows the interface's language, direction and digits
createMarketMap(element, { locale: 'fa', nativeDigits: true }); // without @market-chart/i18n
```

With an `I18n` the views add their texts for English, Persian and Arabic (without replacing texts you already
defined) and redraw when the language changes; other languages fall back to English, and you can `extend` your
own. In Persian and Arabic the market map and heat map are mirrored (first tile on the right), the correlation
matrix puts its labels on the right, and list separators and digits follow the language. `direction` overrides
the direction.

## Accessibility

Every view except the sparkline is one focusable element (`role="group"` with `aria-roledescription` such as
"Market map" and a label with the number of symbols):

- Arrow keys move between tiles, cells or levels by their position on screen (so they also work in mirrored
  layouts), Home and End jump to the first and last, Enter or Space selects (or opens a group), Escape goes back
  from a group.
- A polite live region announces the focused item ("SYN:AAA, Alpha, Technology, +1.40%, Market cap 2.1T").
- A visually hidden table lists the same data for screen readers browsing the page (`tableLimit`, default 500
  rows). The canvases are `aria-hidden`.
- Focus is drawn with a dashed outline only for keyboard focus (`:focus-visible`); hover draws a solid one.
- The tooltip is decoration (`aria-hidden`): everything in it is also in the announcement and the table.

## Colours

```ts
import { changeColorScale, createColorScale } from '@market-chart/overview';

createMarketMap(element, { colorScale: changeColorScale(theme, { range: 5, steps: 5 }) });
createMarketMap(element, {
  colorScale: createColorScale({ domain: [-2, 0, 2], colors: ['#d32f2f', '#424242', '#2e7d32'] }),
});
```

## Security

Symbols, names and groups are drawn as plain text after removing control and bidirectional-control characters
(`safeText` from `@market-chart/core`), so a label from a server cannot reorder the text around it. Table and
tooltip texts are set with `textContent`. Inputs are bounded (`maxItems`, `maxSymbols`, 100,000 order-book
levels per side).

## API

| Export                                                                          | What it is                                 |
| ------------------------------------------------------------------------------- | ------------------------------------------ |
| `createMarketMap`, `MarketMap`                                                  | Market map view                            |
| `createHeatMapGrid`, `HeatMapGrid`                                              | Heat map grid view                         |
| `createCorrelationMatrix`, `CorrelationMatrix`                                  | Correlation matrix view                    |
| `createDepthChart`, `DepthChart`                                                | Depth chart view                           |
| `createSparkline`, `Sparkline`, `drawSparkline`                                 | Sparklines                                 |
| `squarify`, `gridLayout`, `insetRect`, `mirrorRect`                             | Layouts                                    |
| `correlationMatrix`, `pearson`, `returnsOf`                                     | Correlation                                |
| `depthLevels`                                                                   | Cumulative order-book depth                |
| `sparklinePoints`                                                               | Sparkline geometry                         |
| `createColorScale`, `changeColorScale`, `correlationColorScale`, `neutralColor` | Colour scales                              |
| `overviewMessages…`, `installOverviewMessages`                                  | Texts in English, Persian and Arabic       |
| `CanvasView`                                                                    | Base class for your own views of this kind |
| `OverviewError`                                                                 | Thrown for invalid options and data        |

Every view has `element()`, `on(event, listener)` (`hover`, `select`, `focus`, plus `drill` for the map and
grid), `applyOptions(patch)`, `resize(width, height)`, `render()` (draw pending changes now), `itemAt(x, y)`,
`focusedItem()`, `focusItem(predicate)` and `destroy()`.

## License

MIT
