// A module worker that computes indicators for the page (see createIndicatorWorker in LargeData.tsx).
import { serveIndicators } from '@market-chart/indicators';

serveIndicators(self as unknown as Parameters<typeof serveIndicators>[0]);
