// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createChart } from '@market-chart/core';
import type { ChartApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { builtInTools } from '../tools/index.js';
import { useDrawingToolbar } from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 600, height: 400 });
  chart.addSeries('candlestick').setData(generateBars({ count: 50, interval: HOUR, seed: 3 }));
});

afterEach(() => {
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

describe('useDrawingToolbar', () => {
  it('groups every built-in tool, the freehand group included', () => {
    const { result } = renderHook(() => useDrawingToolbar(chart));
    const listed = result.current.groups.flatMap((g) => g.tools.map((t) => t.type));
    expect(listed.sort()).toEqual(builtInTools.map((t) => t.type).sort());
    const freehand = result.current.groups.find((g) => g.category === 'freehand');
    expect(freehand?.tools.map((t) => t.type)).toEqual(['brush', 'highlighter']);
    expect(result.current.groups.map((g) => g.category).indexOf('freehand')).toBe(2);
  });

  it('follows favourites and the lock-all and hide-all modes', () => {
    const { result } = renderHook(() => useDrawingToolbar(chart));
    const manager = result.current.manager!;
    expect(result.current.favorites).toEqual([]);
    expect(result.current.drawingsLocked).toBe(false);
    expect(result.current.drawingsHidden).toBe(false);
    act(() => manager.setFavoriteTool('ray', true));
    expect(result.current.favorites).toEqual(['ray']);
    act(() => manager.setDrawingsLocked(true));
    expect(result.current.drawingsLocked).toBe(true);
    act(() => manager.setDrawingsHidden(true));
    expect(result.current.drawingsHidden).toBe(true);
  });
});
