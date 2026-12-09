// @vitest-environment jsdom
// Options that could come from a server must not add CSS or reorder text. All values are SIMULATED.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { darkTheme } from '@market-chart/core';
import { installCanvasMock } from '@market-chart/testing';
import { createSentimentHistory } from './sentiment-history.js';
import type { SentimentHistoryOptions } from './sentiment-history.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5);
const char = (code: number) => String.fromCharCode(code);
/** A right-to-left override: it would reorder the text around it. Built from its code point, like the other controls. */
const OVERRIDE = char(0x202e);
const BIDI = new RegExp(
  `[${char(0x200e)}${char(0x200f)}${char(0x202a)}-${char(0x202e)}${char(0x2066)}-${char(0x2069)}]`,
);
let restore: () => void = () => undefined;
let container: HTMLDivElement;

beforeEach(() => {
  restore = installCanvasMock();
  container = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  container.remove();
  restore();
});

function history(options: SentimentHistoryOptions) {
  const view = createSentimentHistory(container, { width: 600, height: 300, ...options });
  view.setData({
    points: Array.from({ length: 40 }, (_, i) => ({ time: NOW - (39 - i) * DAY, value: 50 })),
  });
  view.render();
  return view;
}

it('keeps a theme colour from adding CSS to the period buttons', () => {
  const textColor = 'red;position:fixed;background:url(https://example.invalid/x)';
  const view = history({ theme: { ...darkTheme, textColor } });
  for (const button of view.element().querySelectorAll('button')) {
    expect(button.style.position).toBe('');
    expect(button.style.cssText).not.toContain('url(');
  }
  view.destroy();
});

it('removes bidirectional controls from an own separator but keeps its spaces', () => {
  const view = history({ messages: { 'overview.separator': `,${OVERRIDE} ` } });
  expect(view.element().getAttribute('aria-label')).toBe('Sentiment history, 50, Neutral');
  view.destroy();
});

it('removes bidirectional controls from own dates', () => {
  const view = history({ formatTime: (t) => `${OVERRIDE}day ${t / DAY}` });
  const table = view.element().querySelector('table')!.textContent!;
  expect(table).toContain(`day ${NOW / DAY}`);
  expect(BIDI.test(table)).toBe(false);
  view.destroy();
});
