import { describe, expect, it } from 'vitest';
import { ColumnStore, VALUE_FIELDS } from '../model/column-store.js';
import { defaultSeriesOptions } from '../options/series-options.js';
import type { AreaSeriesOptions } from '../options/series-options.js';
import { darkTheme } from '../theme/themes.js';
import type { SeriesPaintContext } from './paint-context.js';
import { paintArea } from './painters/line.js';

/** A context that, like a browser, throws when a gradient gets a colour it cannot read. */
function paint(options: AreaSeriesOptions): string[] {
  const store = new ColumnStore(VALUE_FIELDS, []);
  store.replace([
    { time: 1, value: 10 },
    { time: 2, value: 12 },
  ]);
  const log: string[] = [];
  const target: Record<string, unknown> = {
    createLinearGradient: () => ({
      addColorStop(_offset: number, color: string) {
        if (!/^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i.test(color))
          throw new SyntaxError(`The value provided ('${color}') could not be parsed as a color.`);
        log.push(`stop ${color}`);
      },
    }),
    setLineDash: () => undefined,
  };
  const ctx = new Proxy(target, {
    get: (t, key: string) => (key in t ? t[key] : () => undefined),
    set: (t, key: string, value: unknown) => {
      if (key === 'fillStyle') log.push(`fill ${typeof value === 'string' ? value : 'gradient'}`);
      t[key] = value;
      return true;
    },
  });
  const context = {
    ctx,
    pixelRatio: 1,
    width: 200,
    height: 200,
    timeScale: { barSpacing: 20, indexToX: (i: number) => 20 + i * 40 },
    priceScale: { priceToCoordinate: (p: number) => 200 - p * 10 },
    store,
    mapping: Int32Array.from([0, 1]),
    from: 0,
    to: 1,
  } as unknown as SeriesPaintContext;
  paintArea(context, options);
  return log;
}

const area = (patch: Partial<AreaSeriesOptions> = {}): AreaSeriesOptions => ({
  ...defaultSeriesOptions('area', darkTheme),
  ...patch,
});

describe('area fill', () => {
  it('fills with the gradient as before', () => {
    expect(paint(area())).toEqual([
      `stop ${darkTheme.areaTopColor}`,
      `stop ${darkTheme.areaBottomColor}`,
      'fill gradient',
    ]);
  });

  it('a colour the canvas cannot read leaves the area unfilled instead of breaking every frame', () => {
    // From a saved layout's theme (`theme.areaTopColor`), which is only checked to be a string.
    expect(() => paint(area({ topColor: 'nonsense' }))).not.toThrow();
    expect(paint(area({ bottomColor: 'nonsense' }))).not.toContain('fill gradient');
  });
});
