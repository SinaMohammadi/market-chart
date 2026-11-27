---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
---

Fixed range volume profile as a drawing tool (`fixed-range-volume-profile`, in the Measure group): the volume at each price between two points, split into up and down bars, with the value area and the point of control. It follows new and corrected bars and dragged anchors. Data-driven tools can now read OHLC and volume through `DrawingDataAccess.bars(from, to)`. Every built-in tool is named in English, Persian and Arabic.
