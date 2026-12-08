---
'@market-chart/drawing-tools': minor
'@market-chart/i18n': minor
'@market-chart/ui': minor
---

Annotation drawing tools: anchored text, comment balloon, signpost, flag mark, arrow marks up and down, and
price note (78 tools in all).

- drawing-tools: tools can keep their anchors on the pane instead of in time and price (`space: 'pane'`,
  fractions 0…1 of the pane's width and height): anchored text stays at the same place on screen, is moved by
  the dragged pixels, is never snapped by the magnet, and anchors outside the pane are refused by `add()` and
  `load()`. Enter with one unlocked text drawing selected asks for its text (`textEdit`), the keyboard path to
  a double-click. The text of every text tool, including the existing text, note, callout and price label, is
  now drawn after `safeText` line by line, so control and bidi-control characters typed by users do not reach
  the canvas. New export: `userText`.
- i18n: English, Persian and Arabic names of the new tools.
- ui: the new tools in the Text flyout of the sidebar, each with its own icon.
