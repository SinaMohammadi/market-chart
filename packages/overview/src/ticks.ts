/** Step of about `count` nicely rounded ticks over `span` (1, 2 or 5 × 10ⁿ). */
export function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const n = raw / magnitude;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * magnitude;
}

/** Multiples of a nice step between `min` and `max` (at most about `count`, never more than 50). */
export function valueTicks(min: number, max: number, count: number): number[] {
  const step = niceStep(max - min, count);
  const first = Math.ceil(min / step);
  const ticks: number[] = [];
  for (let i = 0; i < 50 && (first + i) * step <= max; i++) ticks.push((first + i) * step);
  return ticks;
}

export type TimeUnit = 'hour' | 'day' | 'month' | 'year';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
/** Mean length of a month. */
const MONTH_MS = 30.44 * DAY_MS;

const FIXED_STEPS: readonly (readonly [unit: TimeUnit, ms: number])[] = [
  ...[1, 2, 3, 6, 12].map((n) => ['hour', n * HOUR_MS] as const),
  ...[1, 2, 7, 14].map((n) => ['day', n * DAY_MS] as const),
];

/** Start of a UTC month counted from January of year 0 (`Date.UTC` reads years below 100 as 19xx). */
function monthStart(month: number): number {
  return new Date(0).setUTCFullYear(Math.floor(month / 12), ((month % 12) + 12) % 12, 1);
}

/** About `count` times (at most one more) on UTC hours, days, months or years between `from` and `to`. */
export function timeTicks(
  from: number,
  to: number,
  count: number,
): { readonly unit: TimeUnit; readonly times: readonly number[] } {
  if (!(to > from)) return { unit: 'day', times: [from] };
  const span = to - from;
  const room = Math.max(1, Math.floor(count));
  const fixed = FIXED_STEPS.find(([, ms]) => span / ms <= room);
  if (fixed) {
    const [unit, ms] = fixed;
    const times: number[] = [];
    for (let t = Math.ceil(from / ms) * ms; t <= to; t += ms) times.push(t);
    return { unit, times };
  }
  let months =
    [1, 2, 3, 6].find((n) => span / (n * MONTH_MS) <= room) ??
    Math.max(1, Math.ceil(niceStep(span / (365 * DAY_MS), room))) * 12;
  let times = monthTicks(from, to, months, room);
  // Long steps can leave a single tick: the longest step with two has at most three.
  while (times.length < 2 && room > 1 && months >= 12 && months <= 600) {
    months = months === 12 ? 6 : months - 12;
    times = monthTicks(from, to, months, room);
  }
  return { unit: months >= 12 ? 'year' : 'month', times };
}

/** Starts of every `months`th UTC month between `from` and `to`, at most `room` + 1. */
function monthTicks(from: number, to: number, months: number, room: number): number[] {
  const start = new Date(from);
  const first = Math.floor((start.getUTCFullYear() * 12 + start.getUTCMonth()) / months) * months;
  const times: number[] = [];
  for (let i = 0; i <= room + 2 && times.length <= room; i++) {
    const t = monthStart(first + i * months);
    if (t >= from && t <= to) times.push(t);
  }
  return times;
}

/** Median distance between ascending times; a day when there are fewer than two. */
export function medianStep(times: readonly number[]): number {
  if (times.length < 2) return DAY_MS;
  const steps = times.slice(1).map((t, i) => t - times[i]!);
  return steps.sort((a, b) => a - b)[steps.length >> 1]!;
}
