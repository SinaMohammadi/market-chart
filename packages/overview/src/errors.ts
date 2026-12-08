/** Thrown for invalid options and data of the overview views. */
export class OverviewError extends Error {
  constructor(message: string) {
    super(`[market-chart/overview] ${message}`);
    this.name = 'OverviewError';
  }
}

/** Throws unless `value` is a whole number from 1 to `max`; returns it. */
export function wholeNumber(name: string, value: number, max: number): number {
  if (!(Number.isInteger(value) && value >= 1 && value <= max))
    throw new OverviewError(`${name} must be a whole number from 1 to ${max}`);
  return value;
}
