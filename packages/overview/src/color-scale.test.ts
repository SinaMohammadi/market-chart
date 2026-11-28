import { describe, expect, it } from 'vitest';
import { darkTheme, lightTheme } from '@market-chart/core';
import { changeColorScale, correlationColorScale, createColorScale } from './color-scale.js';

describe('createColorScale', () => {
  const scale = createColorScale({ domain: [-2, 0, 2], colors: ['#ff0000', '#808080', '#00ff00'] });

  it('blends from the neutral colour to each end and clamps outside the domain', () => {
    expect(scale(0)).toBe('rgb(128, 128, 128)');
    expect(scale(2)).toBe('rgb(0, 255, 0)');
    expect(scale(-2)).toBe('rgb(255, 0, 0)');
    expect(scale(1)).toBe('rgb(64, 192, 64)');
    expect(scale(-1)).toBe('rgb(192, 64, 64)');
    expect(scale(50)).toBe(scale(2));
    expect(scale(-50)).toBe(scale(-2));
  });

  it('uses the missing colour for values that are not numbers', () => {
    const withMissing = createColorScale({
      colors: ['#ff0000', '#808080', '#00ff00'],
      missing: '#123456',
    });
    expect(withMissing(Number.NaN)).toBe('#123456');
    expect(withMissing(null)).toBe('#123456');
    expect(scale(undefined)).toBe('rgb(128, 128, 128)');
  });

  it('quantizes into steps when asked', () => {
    const stepped = createColorScale({
      domain: [-2, 0, 2],
      colors: ['#ff0000', '#808080', '#00ff00'],
      steps: 2,
    });
    // 0.4 and 0.9 fall in the first step (half way), 1.1 in the second (full colour).
    expect(stepped(0.4)).toBe(stepped(0.9));
    expect(stepped(0.9)).toBe('rgb(64, 192, 64)');
    expect(stepped(1.1)).toBe('rgb(0, 255, 0)');
    expect(stepped(0)).toBe('rgb(128, 128, 128)');
  });

  it('rejects unusable domains and colours', () => {
    const colors = ['#ff0000', '#808080', '#00ff00'] as const;
    expect(() => createColorScale({ domain: [1, 0, 2], colors })).toThrow(/ascending/);
    expect(() => createColorScale({ domain: [0, Number.NaN, 2], colors })).toThrow(/ascending/);
    expect(() => createColorScale({ colors: ['red', '#808080', '#00ff00'] })).toThrow(/colour/);
  });
});

describe('theme scales', () => {
  it('uses the theme up and down colours for change', () => {
    const scale = changeColorScale(darkTheme, { range: 5 });
    expect(scale.domain).toEqual([-5, 0, 5]);
    expect(scale(5)).toBe('rgb(38, 166, 154)');
    expect(scale(-5)).toBe('rgb(239, 83, 80)');
    expect(changeColorScale(lightTheme)(3)).toBe('rgb(8, 153, 129)');
    expect(() => changeColorScale(darkTheme, { range: 0 })).toThrow(/positive/);
  });

  it('spans −1 to +1 for correlation', () => {
    const scale = correlationColorScale(darkTheme);
    expect(scale.domain).toEqual([-1, 0, 1]);
    expect(scale(1)).toBe('rgb(41, 98, 255)');
  });
});
