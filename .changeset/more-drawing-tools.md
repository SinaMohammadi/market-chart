---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
---

More drawing tools: Modified Schiff Pitchfork, Elliott Triangle (ABCDE), Double Combo (WXY) and Triple Combo (WXYXZ) waves, Gann Square and Gann Square Fixed (keeps its price-per-bar ratio when resized), named in English, Persian and Arabic. `linkDrawings(managers)` shares drawings between charts, for example a layout's charts of one symbol on different intervals.

**Changed:** the Schiff Pitchfork now starts its median line halfway between the first two points in price only, at the first point's time, as the Schiff pitchfork is defined. Before, it also moved halfway in time, which is the modified Schiff pitchfork (now its own tool, `modified-schiff-pitchfork`). Saved Schiff pitchforks keep their points but their median line starts earlier; to keep the old look, replace `"schiff-pitchfork"` with `"modified-schiff-pitchfork"` in saved drawing snapshots before loading them.
