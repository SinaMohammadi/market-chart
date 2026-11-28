import { describe, expect, it } from 'vitest';
import { gridLayout, insetRect, mirrorRect, squarify } from './layout.js';
import type { LayoutRect } from './layout.js';

const area = (r: LayoutRect) => r.width * r.height;
const inside = (r: LayoutRect, box: LayoutRect) =>
  r.x >= box.x - 1e-6 &&
  r.y >= box.y - 1e-6 &&
  r.x + r.width <= box.x + box.width + 1e-6 &&
  r.y + r.height <= box.y + box.height + 1e-6;
const overlap = (a: LayoutRect, b: LayoutRect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

describe('squarify', () => {
  const box = { x: 10, y: 20, width: 600, height: 400 };

  it('fills the rectangle with areas proportional to the values, without overlaps', () => {
    const values = [6, 6, 4, 3, 2, 2, 1];
    const rects = squarify(values, box);
    const total = values.reduce((s, v) => s + v, 0);
    rects.forEach((r, i) => {
      expect(inside(r, box)).toBe(true);
      expect(area(r)).toBeCloseTo((values[i]! / total) * area(box), 4);
    });
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++)
        expect(overlap(rects[i]!, rects[j]!)).toBeLessThan(1e-6);
    expect(rects.reduce((s, r) => s + area(r), 0)).toBeCloseTo(area(box), 4);
  });

  it('keeps the input order and places the largest value first', () => {
    const rects = squarify([1, 10, 2], box);
    expect(rects[1]).toMatchObject({ x: box.x, y: box.y });
    expect(area(rects[1]!)).toBeGreaterThan(area(rects[2]!));
  });

  it('produces near-square tiles (the point of squarifying)', () => {
    const values = Array.from({ length: 40 }, (_, i) => 40 - i);
    const rects = squarify(values, { x: 0, y: 0, width: 800, height: 500 });
    const ratios = rects.map((r) => Math.max(r.width / r.height, r.height / r.width));
    const average = ratios.reduce((s, r) => s + r, 0) / ratios.length;
    expect(average).toBeLessThan(2.5);
  });

  it('gives empty rectangles to unusable values and handles an empty area', () => {
    const rects = squarify([5, 0, -1, Number.NaN, 5], box);
    expect([1, 2, 3].map((i) => area(rects[i]!))).toEqual([0, 0, 0]);
    expect(area(rects[0]!)).toBeCloseTo(area(box) / 2, 4);
    expect(squarify([1, 2], { x: 0, y: 0, width: 0, height: 100 }).map(area)).toEqual([0, 0]);
    expect(squarify([], box)).toEqual([]);
  });
});

describe('gridLayout', () => {
  it('chooses columns for tiles close to the preferred aspect', () => {
    const grid = gridLayout(12, { x: 0, y: 0, width: 640, height: 300 }, { aspect: 1.6, gap: 0 });
    expect(grid.columns * grid.rows).toBeGreaterThanOrEqual(12);
    const tile = grid.tiles[0]!;
    expect(tile.width / tile.height).toBeGreaterThan(1);
    expect(tile.width / tile.height).toBeLessThan(2.6);
    expect(grid.tiles).toHaveLength(12);
  });

  it('lays tiles out left to right, top to bottom, with gaps', () => {
    const grid = gridLayout(5, { x: 0, y: 0, width: 302, height: 100 }, { columns: 3, gap: 1 });
    expect(grid).toMatchObject({ columns: 3, rows: 2 });
    expect(grid.tiles[0]).toEqual({ x: 0, y: 0, width: 100, height: 49.5 });
    expect(grid.tiles[1]!.x).toBe(101);
    expect(grid.tiles[3]).toEqual({ x: 0, y: 50.5, width: 100, height: 49.5 });
  });

  it('is empty without items or space', () => {
    expect(gridLayout(0, { x: 0, y: 0, width: 100, height: 100 }).tiles).toEqual([]);
    expect(gridLayout(3, { x: 0, y: 0, width: 0, height: 100 }).tiles).toEqual([]);
  });
});

describe('rect helpers', () => {
  it('insets and mirrors', () => {
    expect(insetRect({ x: 0, y: 0, width: 10, height: 4 }, 1)).toEqual({
      x: 1,
      y: 1,
      width: 8,
      height: 2,
    });
    expect(insetRect({ x: 0, y: 0, width: 1, height: 1 }, 5)).toEqual({
      x: 0.5,
      y: 0.5,
      width: 0,
      height: 0,
    });
    expect(mirrorRect({ x: 10, y: 5, width: 30, height: 2 }, 100)).toEqual({
      x: 60,
      y: 5,
      width: 30,
      height: 2,
    });
  });
});
