// @vitest-environment jsdom
import { useState } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChartApi, SeriesApi } from '@market-chart/core';
import { Chart, ChartProvider } from '@market-chart/react';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import type { ChartUi, ChartUiOptions } from '../chart-ui.js';
import { ChartInterface, useChartUi } from './index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 9, startPrice: 100 });
let restore: () => void = () => undefined;
let container: HTMLDivElement;
let root: Root;
let current: ChartUi | null = null;
let series: SeriesApi | null = null;

/** Options of a series of any type, for reading colours in assertions. */
const opts = (s: SeriesApi) => s.options() as unknown as { upColor?: string; downColor?: string };

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.querySelectorAll('.mc-ui-menu, .mc-ui-dialog-backdrop').forEach((n) => n.remove());
  series = null;
  restore();
});

function Inner({ options }: { options: ChartUiOptions }) {
  const [chart, setChart] = useState<ChartApi | null>(null);
  current = useChartUi(chart, options);
  return (
    <ChartInterface ui={current} height={420}>
      <Chart
        ref={(c) => {
          setChart(c);
          if (c && !series) {
            series = c.addSeries('candlestick', { upColor: '#118811' });
            series.setData(bars);
          }
        }}
        options={{ autoSize: false, width: 700, height: 360 }}
      />
    </ChartInterface>
  );
}

async function flush(times = 3) {
  for (let i = 0; i < times; i++)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
}

async function open(options: ChartUiOptions = {}, locale = 'en', category = 'series') {
  await act(async () =>
    root.render(
      <ChartProvider locale={locale}>
        <Inner options={options} />
      </ChartProvider>,
    ),
  );
  await flush();
  await act(async () => current!.openSettings(category));
  await flush();
  return current!;
}

const group = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="group"]')].find(
    (g) => g.getAttribute('aria-label') === name,
  )!;
const input = (g: HTMLElement, type: string) =>
  g.querySelector<HTMLInputElement>(`input[type="${type}"]`)!;

async function setValue(el: HTMLInputElement, value: string, event = 'input') {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event(event, { bubbles: true }));
  });
}
async function key(el: HTMLElement, k: string) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
}

describe('colour field', () => {
  it('has a picker, a colour code, an opacity slider and recent colours, all labelled', async () => {
    await open();
    const g = group('Rising body');
    const picker = input(g, 'color');
    const code = input(g, 'text');
    const opacity = input(g, 'range');
    expect(picker.getAttribute('aria-label')).toBe('Rising body: pick a colour');
    expect(code.getAttribute('aria-label')).toBe('Rising body: colour code');
    expect(opacity.getAttribute('aria-label')).toBe('Rising body: opacity');
    expect(picker.value).toBe('#118811');
    expect(code.value).toBe('#118811');
    expect(opacity.value).toBe('100');
  });

  it('refuses a code that is not a colour and applies a good one with Enter', async () => {
    await open();
    let code = input(group('Rising body'), 'text');
    await setValue(code, 'url(x)');
    await key(code, 'Enter');
    code = input(group('Rising body'), 'text');
    expect(code.getAttribute('aria-invalid')).toBe('true');
    expect(group('Rising body').textContent).toContain('#rgb, #rrggbb, rgb() or rgba()');
    expect(opts(series!).upColor).toBe('#118811');
    await setValue(code, '#00ff00');
    await key(code, 'Enter');
    await flush();
    expect(opts(series!).upColor).toBe('#00ff00');
    expect(input(group('Rising body'), 'text').getAttribute('aria-invalid')).toBeNull();
    // The colour is now a recent one, offered as a button on every colour field.
    const recent = group('Falling body').querySelector<HTMLButtonElement>(
      'button[aria-label="Use colour #00ff00"]',
    );
    expect(recent).not.toBeNull();
    await act(async () => recent!.click());
    await flush();
    expect(opts(series!).downColor).toBe('#00ff00');
  });

  it('changes opacity with the slider, one preview per frame', async () => {
    const ui = await open();
    const opacity = input(group('Rising body'), 'range');
    await setValue(opacity, '40');
    // The slider keeps showing the dragged value while the preview waits for its frame.
    expect(opacity.value).toBe('40');
    await setValue(opacity, '50');
    // Throttled: nothing yet, then only the latest value.
    expect(opts(series!).upColor).toBe('#118811');
    await flush();
    expect(opts(series!).upColor).toBe('rgba(17, 136, 17, 0.5)');
    expect(ui.settings.session!.canUndo).toBe(true);
    // Each step of a slider is not a recent colour; the final one is, once the slider loses focus.
    await setValue(opacity, '60', 'change');
    expect(ui.preferences.get().recentColors).toEqual([]);
    await act(async () => {
      opacity.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await flush();
    expect(ui.preferences.get().recentColors).toEqual(['rgba(17, 136, 17, 0.6)']);
  });

  it('warns when text would be hard to read on its background', async () => {
    let text = '#eeeeee';
    const ui = await open({}, 'en', 'general');
    await act(async () => {
      ui.settings.register({
        id: 'notes',
        label: 'Notes',
        fields: () => [
          {
            kind: 'color',
            id: 'noteText',
            label: 'Note text',
            value: () => text,
            set: (v) => {
              text = v;
            },
            contrastWith: () => '#ffffff',
          },
        ],
      });
      ui.openSettings('notes');
    });
    await flush();
    expect(group('Note text').textContent).toMatch(/hard to read/);
    await setValue(input(group('Note text'), 'text'), '#111111');
    await key(input(group('Note text'), 'text'), 'Enter');
    await flush();
    expect(group('Note text').textContent).not.toMatch(/hard to read/);
  });

  it('is labelled in Persian and Arabic', async () => {
    await open({}, 'fa');
    const fa = document.querySelector<HTMLElement>('[role="dialog"] [role="group"]')!;
    expect(input(fa, 'text').getAttribute('aria-label')).not.toMatch(/[A-Za-z]{4}/);
    // Percentages in the language's digits; the colour code itself stays as written.
    expect(fa.textContent).toContain('۱۰۰');
    expect(input(fa, 'range').getAttribute('aria-valuetext')).toContain('۱۰۰');
    expect(input(fa, 'text').value).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('native controls', () => {
  it('follow the interface theme rather than the page', async () => {
    const { UI_CSS } = await import('./styles.js');
    const block = (selector: string) => UI_CSS.slice(UI_CSS.indexOf(selector)).split('}')[0]!;
    expect(block('.mc-ui, .mc-ui-menu, .mc-ui-dialog-backdrop')).toContain('color-scheme: light');
    expect(block('[data-mc-theme="dark"].mc-ui')).toContain('color-scheme: dark');
  });

  it('draw checkboxes in the interface colours, with focus, disabled and high-contrast states', async () => {
    const { UI_CSS } = await import('./styles.js');
    const block = (selector: string) => {
      const at = UI_CSS.indexOf(selector);
      expect(at, selector).toBeGreaterThan(-1);
      return UI_CSS.slice(at).split('}')[0]!;
    };
    const box = block('.mc-ui-check {');
    expect(box).toContain('appearance: none');
    expect(box).toContain('var(--mc-ui-bg)');
    expect(block('.mc-ui-check:checked')).toContain('var(--mc-ui-accent)');
    expect(block('.mc-ui-check::before')).toContain('content: ""');
    expect(block('.mc-ui-check:focus-visible')).toContain('outline: 2px solid var(--mc-ui-accent)');
    expect(block('.mc-ui-check:disabled')).toContain('opacity');
    // In Windows high-contrast mode the system draws its own checkbox.
    const forced = UI_CSS.slice(UI_CSS.indexOf('@media (forced-colors: active)'));
    expect(forced.split('@media')[1]).toContain('.mc-ui-check { appearance: auto');
  });

  it('draw radio buttons to match the checkboxes', async () => {
    const { UI_CSS } = await import('./styles.js');
    const block = (selector: string) => {
      const at = UI_CSS.indexOf(selector);
      expect(at, selector).toBeGreaterThan(-1);
      return UI_CSS.slice(at).split('}')[0]!;
    };
    const ring = block('.mc-ui-radio {');
    expect(ring).toContain('appearance: none');
    expect(ring).toContain('border-radius: 50%');
    expect(ring).toContain('var(--mc-ui-bg)');
    expect(block('.mc-ui-radio:checked')).toContain('var(--mc-ui-accent)');
    expect(block('.mc-ui-radio::before')).toContain('content: ""');
    expect(block('.mc-ui-radio:focus-visible')).toContain('outline: 2px solid var(--mc-ui-accent)');
    expect(block('.mc-ui-radio:disabled')).toContain('opacity');
    const forced = UI_CSS.slice(UI_CSS.indexOf('@media (forced-colors: active)'));
    expect(forced.split('@media')[1]).toContain('.mc-ui-radio { appearance: auto');
  });
});
