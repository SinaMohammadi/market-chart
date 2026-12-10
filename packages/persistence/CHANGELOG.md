# @market-chart/persistence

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

- b70d3dc: Sync between devices: `createSyncedStorage({ local, remote, meta })` is a storage adapter that saves on this device first (offline too), sends changes to the server in the background with retries, fetches layouts this device does not have yet, and merges concurrent changes three-way against the last synced state (`mergeStates`: one-sided changes kept, objects merged key by key, the newer save wins where both changed a value; `merge` for custom rules). `change` events tell the application to reload; `sync()`, `pull(id)` and `pending()` control it.

### Patch Changes

- Updated dependencies [b7b6cfe]
- Updated dependencies [13adcaf]
  - @market-chart/core@0.3.0

## 0.2.0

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
