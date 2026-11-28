---
'@market-chart/persistence': minor
---

Sync between devices: `createSyncedStorage({ local, remote, meta })` is a storage adapter that saves on this device first (offline too), sends changes to the server in the background with retries, fetches layouts this device does not have yet, and merges concurrent changes three-way against the last synced state (`mergeStates`: one-sided changes kept, objects merged key by key, the newer save wins where both changed a value; `merge` for custom rules). `change` events tell the application to reload; `sync()`, `pull(id)` and `pending()` control it.
