---
'@market-chart/overview': minor
---

Composite sentiment index: `sentimentIndex(components, options)` turns measures your application supplies (volatility, momentum, volume, dominance and so on) into one 0 to 100 value per UTC day. Each reading is ranked among the component's readings of a lookback window (default 365 days), `invert` turns the ranks around, and the scores are averaged by `weight`. Every point lists the scores behind it and how much of the weight had data. Inputs are bounded, and later days never change earlier values.

Fixed: in right-to-left layouts the market map, heat map and correlation matrix drew the sign and percent mark of a value behind its digits, and the depth chart drew its size axis over the plot. A Persian or Arabic name no longer reorders the change drawn after it, in any layout. `CanvasView` has a `drawText` helper for views of your own that does the same.
