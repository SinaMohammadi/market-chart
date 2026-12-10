---
'@market-chart/ui': minor
---

Preferences version 5 holds every new setting (symbol style, canvas, colour presets, recent colours, scales and time, legend mode and colours, and the context menu per target) and is migrated from version 4, keeping every stored value. One bad value never costs the whole file: a string, list or nesting larger than the reader accepts is now dropped on its own, like a bad colour or an unknown choice, where before it refused the whole file. `MAX_UI_PREFERENCES_SIZE` (4 MiB) bounds an imported text; preferences with every list full stay below it, and `exportJson` writes compact JSON when indenting would pass it, so an export always imports again. `MAX_MENU_TARGETS` and `MAX_MENU_ENTRIES` are exported.
