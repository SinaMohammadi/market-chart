/** Thrown for invalid options and data of the overview views. */
export class OverviewError extends Error {
  constructor(message: string) {
    super(`[market-chart/overview] ${message}`);
    this.name = 'OverviewError';
  }
}
