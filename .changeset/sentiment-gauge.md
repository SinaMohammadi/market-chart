---
'@market-chart/overview': minor
---

Sentiment gauge: `createSentimentGauge` and the React component `SentimentGaugeView` show a 0 to 100 value on a half circle with five bands (extreme fear, fear, neutral, greed, extreme greed), a needle that moves to new values (not with reduced motion), the band's name and earlier values to compare with, each with a hover card and its place on the scale. The value is a `role="meter"` for assistive technology. `sentimentBand` names the band of a value and `sentimentComparisons` finds yesterday, last week, last month and the year's high and low in a history. Texts in English, Persian and Arabic. The application supplies the values; the package fetches nothing.

`CanvasView` has two new hooks for views of your own: `sameItem` (keep keyboard focus across data updates) and `outlineColor`. Dates of the sparkline and the gauge share the `DateOptions` type.

Fixed: in right-to-left hover cards of every view, the sign of a number now stands in front of its digits; sparkline dates in Arabic with `nativeDigits` (without an `I18n`) now use Arabic digits.
