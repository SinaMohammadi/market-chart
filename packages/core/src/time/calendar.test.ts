import { describe, expect, it } from 'vitest';
import { ColumnStore, VALUE_FIELDS } from '../model/column-store.js';
import { Timeline } from '../model/timeline.js';
import { axisLocale } from '../format/localize.js';
import { TimeScale, defaultTimeScaleOptions } from '../scales/time-scale.js';
import { TimeTickGenerator } from '../scales/time-ticks.js';
import { CalendarDates } from './calendar.js';
import { TimeFormatter } from './time-format.js';
import { ZonedClock } from './zoned-clock.js';

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

describe('CalendarDates', () => {
  it('converts known dates (Nowruz, Ramadan) and leaves Gregorian as is', () => {
    const persian = new CalendarDates('persian');
    expect(persian.dateOf(at('2024-03-19'))).toEqual({ year: 1402, month: 12, day: 29 });
    expect(persian.dateOf(at('2024-03-20'))).toEqual({ year: 1403, month: 1, day: 1 });
    const hijri = new CalendarDates('islamic-umalqura');
    expect(hijri.dateOf(at('2024-03-11'))).toEqual({ year: 1445, month: 9, day: 1 });
    expect(new CalendarDates('islamic-civil').dateOf(at('2024-03-11')).year).toBe(1445);
    expect(new CalendarDates('gregory').dateOf(at('2024-02-29') + 5 * 3_600_000)).toEqual({
      year: 2024,
      month: 2,
      day: 29,
    });
    expect(() => new CalendarDates('mayan' as never)).toThrow(/unknown calendar/);
  });
});

describe('time ticks in another calendar', () => {
  function setup(times: number[], calendar: CalendarDates | null, locale = 'en') {
    const store = new ColumnStore(VALUE_FIELDS);
    store.replace(times.map((time) => ({ time, value: 1 })));
    const timeline = new Timeline();
    timeline.rebuild([store]);
    const scale = new TimeScale(
      timeline,
      { ...defaultTimeScaleOptions, barSpacing: 6, rightOffset: 0 },
      () => undefined,
    );
    scale.setWidth(times.length * 6);
    const clock = new ZonedClock('UTC');
    const formatter = new TimeFormatter(
      clock,
      axisLocale(locale, false, calendar?.calendar ?? 'gregory'),
    );
    return { timeline, scale, generator: new TimeTickGenerator(clock, formatter, calendar) };
  }

  // Daily bars from 1 March to 30 April 2024.
  const days = Array.from({ length: 61 }, (_, i) => at('2024-03-01') + i * DAY);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

  it('puts month and year boundaries where the calendar has them', () => {
    const gregorian = setup(days, null);
    const persian = setup(days, new CalendarDates('persian'));
    const boundaries = (s: ReturnType<typeof setup>, min: number) =>
      days
        .map((_, i) => i)
        .filter((i) => s.generator.weightAt(s.timeline, i) >= min)
        .slice(1);
    // Gregorian: 1 April. Persian: 1 Farvardin 1403 (20 March, a new year) and 1 Ordibehesht (20 April).
    expect(boundaries(gregorian, 60).map((i) => iso(days[i]!))).toEqual(['2024-04-01']);
    expect(boundaries(persian, 60).map((i) => iso(days[i]!))).toEqual(['2024-03-20', '2024-04-20']);
    expect(boundaries(persian, 70).map((i) => iso(days[i]!))).toEqual(['2024-03-20']);
  });

  it('labels ticks with the calendar month names and years', () => {
    const { timeline, scale, generator } = setup(days, new CalendarDates('persian'), 'fa');
    const labels = generator.ticks(timeline, scale, 40).map((t) => t.label);
    // Persian month name for the second month; the new year shows as 1403 (Latin digits without localizeNumbers).
    expect(labels.some((l) => l.includes('اردیبهشت'))).toBe(true);
    expect(labels.some((l) => l.includes('1403'))).toBe(true);
  });
});
