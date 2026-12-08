---
'@market-chart/overview': minor
---

Sentiment history: `createSentimentHistory` and the React component `SentimentHistoryView` draw a 0 to 100 sentiment value over time with its five bands shaded behind it and an optional price on a second scale. Buttons switch between 30 days, 1 year and everything (`periods`, `period`, `period` event); hovering or the arrow keys show a crosshair with both values and a card. Lines break at long gaps. Texts in English, Persian and Arabic; time runs to the right in every language. `TimePlotView` is the base class for views of your own with a time axis.

`CanvasView` has two more hooks, `firstFocus` and `neighbour`, and leaves keys pressed on a control inside the view to that control. In every view, the arrow keys, Home and End now move the card even while the mouse rests on the view. The React components now pass only changed options to the view, so a period chosen with a button stays when another prop changes.
