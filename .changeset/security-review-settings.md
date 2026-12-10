---
'@market-chart/core': patch
'@market-chart/ui': patch
---

Security review of the customisable settings. `layout.backgroundGradient` accepts only `#rgb`, `#rrggbb`, `rgb()` and `rgba()` colours, so a saved or imported chart layout can no longer make every frame throw. An area series whose gradient colours the canvas cannot read (for example from a saved theme) is drawn without its fill instead of breaking every frame. Importing preferences or colour presets refuses a file too large for them before reading it.
