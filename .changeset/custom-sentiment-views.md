---
'@market-chart/overview': minor
---

Change everything about the sentiment gauge; the defaults look as before. `bands` sets 1 to 12 bands with your own names, colours and limits, `range` any scale, and `valueFormat` how values are written; the sentiment history takes the same options. The gauge also has `ring` (bands, gradient or progress), `arc`, `thickness`, `bandGap`, `inactiveOpacity`, `pointer`, `pointerColor`, `valueColor`, `showValue`, `showBand`, `ticks`, `caption`, `comparisonPosition` and a duration for `animate`. All of them can change while the view runs.

Every overview view has a `messages` option that replaces any of its texts by key. `sentimentComparisons` takes the range of the history as its second argument.
