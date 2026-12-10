# @market-chart/react

## 0.8.0

### Patch Changes

- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
- Updated dependencies [cb743d1]
- Updated dependencies [caa894b]
- Updated dependencies [caa894b]
  - @market-chart/core@0.8.0
  - @market-chart/i18n@0.8.0

## 0.7.0

### Patch Changes

- @market-chart/core@0.7.0
- @market-chart/i18n@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [7291551]
- Updated dependencies [7291551]
- Updated dependencies [7291551]
- Updated dependencies [7291551]
- Updated dependencies [7291551]
- Updated dependencies [7291551]
- Updated dependencies [7291551]
  - @market-chart/i18n@0.6.0
  - @market-chart/core@0.6.0

## 0.5.0

### Patch Changes

- @market-chart/core@0.5.0
- @market-chart/i18n@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [04ea34a]
  - @market-chart/core@0.4.0
  - @market-chart/i18n@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [b76afce]
- Updated dependencies [b7b6cfe]
- Updated dependencies [dd84b32]
- Updated dependencies [e4a2d33]
- Updated dependencies [13adcaf]
- Updated dependencies [8643f4d]
  - @market-chart/i18n@0.3.0
  - @market-chart/core@0.3.0

## 0.2.0

### Minor Changes

- 37872a9: `<Chart dataSource={datafeedSource(feed)} symbol="BTCUSDT" interval="1h">` loads a symbol without `<DatafeedSeries>`; changing `symbol` or `interval` reloads in place. `ChartDataSource` is a small structural contract (`connect(chart, { symbol, interval })` returning `{ update, destroy }`), so any data layer can provide one. The datafeed package adds `datafeedSource` and `attachDatafeed` (also used by `useDatafeed`).

  The header moves items into "More" before the browser paints after a resize, so no item visibly jumps one frame late.

### Patch Changes

- Updated dependencies [664d8e8]
- Updated dependencies [6b53d7a]
- Updated dependencies [07125ab]
  - @market-chart/core@0.2.0
  - @market-chart/i18n@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [13703f1]
  - @market-chart/core@0.1.1
  - @market-chart/i18n@0.1.1
