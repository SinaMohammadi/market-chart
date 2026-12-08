import { describe, expect, it } from 'vitest';
import { createFakeContext, drawnTexts } from '@market-chart/testing';
import { createDefaultToolRegistry } from './registry.js';
import { resolveStyle } from './style.js';
import { callout, note, priceLabel, text } from './tools/annotations.js';
import {
  anchoredText,
  arrowMarkDown,
  arrowMarkUp,
  comment,
  flagMark,
  priceNote,
  signpost,
} from './tools/marks.js';
import type { Anchor, Drawing, DrawingToolDefinition, DrawingView } from './types.js';

/** Linear test view: x = 10 px per bar (1 bar per second), y = 400 − price. */
const view: DrawingView = {
  width: 800,
  height: 400,
  barSpacing: 10,
  timeToX: (t) => (t / 1000) * 10,
  xToTime: (x) => (x / 10) * 1000,
  priceToY: (p) => 400 - p,
  yToPrice: (y) => 400 - y,
  timeToLogical: (t) => t / 1000,
  logicalToTime: (l) => l * 1000,
  logicalToX: (l) => l * 10,
  formatPrice: (p) => p.toFixed(2),
};
const rtlView: DrawingView = { ...view, direction: 'rtl' };
/** Bar 40, price 200: pixel (400, 200). */
const A: Anchor = { time: 40_000, price: 200 };

function drawingOf(
  tool: DrawingToolDefinition,
  points: Anchor[],
  textValue = tool.defaultText ?? '',
  style: Partial<Drawing['style']> = {},
): Drawing {
  return {
    id: 'd1',
    type: tool.type,
    seriesId: 's1',
    points,
    style: { ...resolveStyle(tool), ...style },
    text: textValue,
    locked: false,
    visible: true,
    zIndex: 1,
    groupId: null,
  };
}

function drawn(tool: DrawingToolDefinition, d: Drawing, v: DrawingView = view) {
  const ctx = createFakeContext({} as HTMLCanvasElement);
  tool.draw(ctx, d, v, { selected: false, hovered: false }, undefined);
  return drawnTexts(ctx);
}
const dist = (tool: DrawingToolDefinition, d: Drawing, x: number, y: number, v = view) =>
  tool.distance(d, v, x, y, undefined);

const RLO = String.fromCharCode(0x202e);
const PERSIAN = (s: string) => s.replace(/\d/g, (c) => String.fromCharCode(0x6f0 + Number(c)));

describe('annotations batch: registry', () => {
  it('registers the seven new tools as annotations', () => {
    const registry = createDefaultToolRegistry();
    const expected: Record<string, [number, boolean]> = {
      'anchored-text': [1, true],
      comment: [1, true],
      signpost: [1, true],
      'flag-mark': [1, false],
      'arrow-mark-up': [1, true],
      'arrow-mark-down': [1, true],
      'price-note': [2, true],
    };
    for (const [type, [points, editable]] of Object.entries(expected)) {
      const tool = registry.get(type);
      expect(tool.category, type).toBe('annotations');
      expect(tool.points, type).toBe(points);
      expect(!!tool.editableText, type).toBe(editable);
    }
    expect(registry.get('anchored-text').space).toBe('pane');
    expect(registry.get('comment').space ?? 'data').toBe('data');
  });

  it('declares their style fields', () => {
    expect(anchoredText.styleFields).toEqual(['fill', 'text']);
    for (const tool of [comment, signpost, priceNote])
      expect(tool.styleFields, tool.type).toEqual(['line', 'fill', 'text']);
    expect(flagMark.styleFields).toEqual(['line']);
    for (const tool of [arrowMarkUp, arrowMarkDown])
      expect(tool.styleFields, tool.type).toEqual(['fill', 'text']);
  });
});

describe('anchored text', () => {
  const d = drawingOf(anchoredText, [{ time: 0.25, price: 0.5 }], 'Plan');

  it('sits at a fraction of the pane, whatever the time and price scales', () => {
    const [t] = drawn(anchoredText, d);
    expect(t!.text).toBe('Plan');
    expect(t!.x).toBeCloseTo(200, 0);
    expect(t!.y).toBeCloseTo(200, 0);
    const zoomed: DrawingView = { ...view, timeToX: (x) => x * 3, priceToY: (p) => p / 2 };
    expect(drawn(anchoredText, d, zoomed)[0]!.x).toBeCloseTo(200, 0);
    expect(anchoredText.handles!(d, view)).toEqual([{ x: 200, y: 200 }]);
    expect(dist(anchoredText, d, 205, 205)).toBe(0);
    expect(dist(anchoredText, d, 600, 50)).toBeGreaterThan(100);
  });

  it('follows the pane size', () => {
    const small: DrawingView = { ...view, width: 400, height: 200 };
    const [t] = drawn(anchoredText, d, small);
    expect(t!.x).toBeCloseTo(100, 0);
    expect(t!.y).toBeCloseTo(100, 0);
  });
});

describe('user text is cleaned before it is drawn', () => {
  it('drops bidi controls in the new and the existing text tools, keeps user digits', () => {
    for (const tool of [anchoredText, comment, signpost, priceNote, text, note, callout]) {
      const points =
        tool.space === 'pane' ? [{ time: 0.5, price: 0.5 }] : tool.points === 2 ? [A, A] : [A];
      const d = drawingOf(tool, points, `Q3${RLO}tsil`);
      const ctx = createFakeContext({} as HTMLCanvasElement);
      tool.draw(
        ctx,
        d,
        { ...view, localizeDigits: PERSIAN },
        { selected: true, hovered: false },
        undefined,
      );
      const all = drawnTexts(ctx)
        .map((t) => t.text)
        .join('|');
      expect(all, tool.type).not.toContain(RLO);
      expect(all, tool.type).toContain('Q3');
    }
  });

  it('keeps a price label free of bidi controls too', () => {
    const d = drawingOf(priceLabel, [A], `x${RLO}y`);
    expect(
      drawn(priceLabel, d)
        .map((t) => t.text)
        .join(''),
    ).not.toContain(RLO);
  });
});

describe('comment', () => {
  const d = drawingOf(comment, [A], 'Watch this');

  it('puts the balloon above and after the point, mirrored in a right-to-left chart', () => {
    const [ltr] = drawn(comment, d);
    expect(ltr!.text).toBe('Watch this');
    expect(ltr!.x).toBeGreaterThan(400);
    expect(ltr!.y).toBeLessThan(200);
    const [rtl] = drawn(comment, d, rtlView);
    expect(rtl!.x).toBeLessThan(400);
    expect(rtl!.y).toBeLessThan(200);
  });

  it('is hit on the balloon and at its tip, not below the point', () => {
    const [t] = drawn(comment, d);
    expect(dist(comment, d, t!.x + 5, t!.y + 5)).toBe(0);
    expect(dist(comment, d, 400, 200)).toBeLessThanOrEqual(2);
    expect(dist(comment, d, 400, 260)).toBeGreaterThan(30);
  });
});

describe('signpost', () => {
  const d = drawingOf(signpost, [A], 'Earnings');

  it('raises a sign above the point on a pole', () => {
    const [t] = drawn(signpost, d);
    expect(t!.text).toBe('Earnings');
    expect(t!.y).toBeLessThan(200 - 20);
    expect(dist(signpost, d, 400, 190)).toBe(0); // on the pole
    expect(dist(signpost, d, 400, t!.y + 2)).toBe(0); // on the sign
    expect(dist(signpost, d, 400, 240)).toBeGreaterThan(30);
  });

  it('flips the sign below the point near the top of the pane', () => {
    const top = drawingOf(signpost, [{ time: 40_000, price: 395 }], 'High');
    const [t] = drawn(signpost, top);
    expect(t!.y).toBeGreaterThan(5);
  });
});

describe('flag mark', () => {
  const d = drawingOf(flagMark, [A]);

  it('draws no text and is hit on the pole and the flag', () => {
    expect(drawn(flagMark, d)).toEqual([]);
    expect(dist(flagMark, d, 400, 195)).toBe(0);
    expect(dist(flagMark, d, 406, 180)).toBe(0);
    expect(dist(flagMark, d, 380, 230)).toBeGreaterThan(20);
  });
});

describe('arrow marks', () => {
  it('points the up arrow at the point from below, with its text under it', () => {
    const d = drawingOf(arrowMarkUp, [A], 'Buy');
    expect(dist(arrowMarkUp, d, 400, 212)).toBe(0);
    expect(dist(arrowMarkUp, d, 400, 188)).toBeGreaterThan(6);
    const [t] = drawn(arrowMarkUp, d);
    expect(t!.text).toBe('Buy');
    expect(t!.y).toBeGreaterThan(215);
  });

  it('points the down arrow at the point from above, with its text over it', () => {
    const d = drawingOf(arrowMarkDown, [A], 'Sell');
    expect(dist(arrowMarkDown, d, 400, 188)).toBe(0);
    expect(dist(arrowMarkDown, d, 400, 212)).toBeGreaterThan(6);
    const [t] = drawn(arrowMarkDown, d);
    expect(t!.text).toBe('Sell');
    expect(t!.y).toBeLessThan(185);
  });

  it('uses green and red by default and draws nothing for empty text', () => {
    expect(drawingOf(arrowMarkUp, [A]).style.fillColor).toBe('#089981');
    expect(drawingOf(arrowMarkDown, [A]).style.fillColor).toBe('#f23645');
    expect(drawn(arrowMarkUp, drawingOf(arrowMarkUp, [A], ''))).toEqual([]);
  });
});

describe('price note', () => {
  const B: Anchor = { time: 60_000, price: 260 };

  it('shows the price of its first point with the note, price in chart digits', () => {
    const d = drawingOf(priceNote, [A, B], 'Q3 target');
    expect(drawn(priceNote, d).map((t) => t.text)).toEqual(['200.00 · Q3 target']);
    const persian = drawn(priceNote, d, { ...view, localizeDigits: PERSIAN }).map((t) => t.text);
    expect(persian[0]).toBe(`${PERSIAN('200.00')} · Q3 target`);
    const empty = drawn(priceNote, drawingOf(priceNote, [A, B], '')).map((t) => t.text);
    expect(empty).toEqual(['200.00']);
  });

  it('keeps the price left to right and the parts in reading order in a right-to-left chart', () => {
    const d = drawingOf(priceNote, [A, B], String.fromCharCode(0x647, 0x62f, 0x641));
    const texts = drawn(priceNote, d, { ...rtlView, localizeDigits: PERSIAN });
    const price = texts.find((t) => t.text === PERSIAN('200.00'))!;
    const words = texts.find((t) => t.text === String.fromCharCode(0x647, 0x62f, 0x641))!;
    expect(price.direction).toBe('ltr');
    expect(words.direction).toBe('rtl');
    expect(words.x).toBeLessThan(price.x);
  });

  it('is hit on its line, its label and at its price point', () => {
    const d = drawingOf(priceNote, [A, B], 'Note');
    expect(dist(priceNote, d, 500, 170)).toBeCloseTo(0, 6); // middle of the line
    expect(dist(priceNote, d, 400, 200)).toBe(0);
    const [t] = drawn(priceNote, d);
    expect(dist(priceNote, d, t!.x + 4, t!.y + 4)).toBe(0);
  });
});
