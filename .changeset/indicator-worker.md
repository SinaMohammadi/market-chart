---
'@market-chart/indicators': minor
'@market-chart/core': minor
---

Indicators in a Web Worker: `serveIndicators(self)` in the application's worker script and `createIndicatorWorker(worker).compute(type, bars, { params, session, volumeDelta, signal })` on the page, with the same result as `computeIndicator`. Bars go as typed-array columns and results come back as transferred typed arrays; requests are validated in the worker; custom indicators through `serveIndicators(self, { registry })`. `TradingSession.toSpec()` returns a session's plain description.
