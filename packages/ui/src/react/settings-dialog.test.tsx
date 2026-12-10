// @vitest-environment jsdom
import { useState } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChartApi } from '@market-chart/core';
import { CandlestickSeries, Chart, ChartProvider } from '@market-chart/react';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import type { ChartUi, ChartUiOptions } from '../chart-ui.js';
import { UiPreferencesStore } from '../preferences.js';
import { ChartInterface, useChartUi } from './index.js';
import { UI_CSS } from './styles.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bars = generateBars({ count: 120, interval: HOUR, seed: 7, startPrice: 100 });
let restore: () => void = () => undefined;
let container: HTMLDivElement;
let root: Root;
let current: ChartUi | null = null;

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
  restore();
});

function Inner({ options }: { options: ChartUiOptions }) {
  const [chart, setChart] = useState<ChartApi | null>(null);
  current = useChartUi(chart, options);
  return (
    <ChartInterface ui={current} height={420}>
      <Chart ref={setChart} options={{ autoSize: false, width: 700, height: 360 }}>
        <CandlestickSeries data={bars} />
      </Chart>
    </ChartInterface>
  );
}

async function flush(times = 3) {
  for (let i = 0; i < times; i++)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
}

async function open(options: ChartUiOptions = {}, locale = 'en', category?: string) {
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
  return { ui: current!, dialog: document.querySelector<HTMLElement>('[role="dialog"]')! };
}

const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const tabNames = () => tabs().map((t) => t.textContent);
const panel = () => document.querySelector<HTMLElement>('[role="tabpanel"]')!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  )!;
async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** A select of the open section by its label. */
const select = (name: string) =>
  [...panel().querySelectorAll<HTMLSelectElement>('select')].find((s) =>
    [...(s.labels ?? [])].some((l) => l.textContent === name),
  );
const densitySelect = () => select('Toolbar density')!;

describe('settings dialog structure', () => {
  it('lists the sections at the side and searches settings by name', async () => {
    await open();
    expect(document.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Sections');
    expect(tabNames()).toEqual([
      'General',
      'Symbol',
      'Appearance',
      'Chart area',
      'Scales and time',
      'Legend',
      'Header',
      'Sidebar',
      'Context menu',
      'Language',
      'Keyboard shortcuts',
    ]);
    const search = document.querySelector<HTMLInputElement>(
      'input[type="search"][aria-label="Search settings"]',
    )!;
    await type(search, 'text direction');
    expect(tabNames()).toEqual(['Language']);
    expect(select('Text direction')).toBeDefined();
    expect(select('Calendar')).toBeUndefined();
    await type(search, 'nothing like this');
    expect(tabNames()).toEqual([]);
    expect(panel().textContent).toContain('No results');
    await type(search, '');
    expect(tabNames()).toHaveLength(11);
  });

  it('searches in Persian, right to left', async () => {
    const { ui, dialog } = await open({}, 'fa');
    expect(dialog.getAttribute('dir')).toBe('rtl');
    const search = dialog.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(search.getAttribute('aria-label')).toBe(ui.i18n.t('settings.search'));
    await type(search, ui.i18n.t('direction.label'));
    expect(tabNames()).toEqual([ui.i18n.t('settings.language')]);
  });

  it('shows changes at once; Cancel brings them back and OK keeps them', async () => {
    const { ui } = await open();
    await choose(densitySelect(), 'compact');
    expect(ui.preferences.get().density).toBe('compact');
    await act(async () => button('Cancel').click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(ui.preferences.get().density).toBe('comfortable');
    await act(async () => ui.openSettings());
    await flush();
    await choose(densitySelect(), 'compact');
    await act(async () => button('OK').click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(ui.preferences.get().density).toBe('compact');
  });

  it('Escape cancels', async () => {
    const { ui, dialog } = await open();
    await choose(densitySelect(), 'compact');
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(ui.preferences.get().density).toBe('comfortable');
  });

  it('undoes and redoes with buttons and keys', async () => {
    const { ui, dialog } = await open();
    expect(button('Undo').disabled).toBe(true);
    await choose(densitySelect(), 'compact');
    expect(button('Undo').disabled).toBe(false);
    await act(async () => button('Undo').click());
    expect(ui.preferences.get().density).toBe('comfortable');
    expect(densitySelect().value).toBe('comfortable');
    await act(async () => button('Redo').click());
    expect(ui.preferences.get().density).toBe('compact');
    await act(async () => {
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      );
    });
    expect(ui.preferences.get().density).toBe('comfortable');
    await act(async () => {
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }),
      );
    });
    expect(ui.preferences.get().density).toBe('compact');
  });

  it('marks changed settings and resets one section', async () => {
    const { ui } = await open();
    const generalTab = () => tabs().find((t) => t.textContent === 'General')!;
    expect(generalTab().getAttribute('data-changed')).toBeNull();
    expect(panel().querySelector('[data-changed="true"]')).toBeNull();
    await choose(densitySelect(), 'compact');
    expect(generalTab().getAttribute('data-changed')).toBe('true');
    const row = densitySelect().closest('.mc-ui-row')!;
    expect(row.getAttribute('data-changed')).toBe('true');
    expect(row.querySelector('.mc-ui-changed')!.getAttribute('title')).toBe(
      'Changed from the default',
    );
    await act(async () => button('Reset this section').click());
    expect(ui.preferences.get().density).toBe('comfortable');
    expect(generalTab().getAttribute('data-changed')).toBeNull();
  });

  it('shows which scope is edited and previews the defaults for new charts', async () => {
    const parent = new UiPreferencesStore();
    const preferences = new UiPreferencesStore({ parent });
    const { ui } = await open({ preferences });
    const group = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Editing"]')!;
    const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    // Drawn with the interface's own radio style, like its checkboxes.
    expect(radios.every((r) => r.classList.contains('mc-ui-radio'))).toBe(true);
    expect(radios.map((r) => r.labels![0]!.textContent)).toEqual([
      'This chart',
      'Default for new charts',
    ]);
    expect(radios[0]!.checked).toBe(true);
    await act(async () => radios[1]!.click());
    expect(ui.settings.scope).toBe('defaults');
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      'New charts start with these settings',
    );
    await choose(densitySelect(), 'compact');
    await act(async () => button('OK').click());
    expect(parent.get().density).toBe('compact');
    // This chart had no settings of its own, so it follows the defaults it just saved.
    expect(ui.preferences.get().density).toBe('compact');
  });

  it('draws every checkbox with the interface checkbox style', async () => {
    await open();
    let seen = 0;
    for (const tab of tabs()) {
      await act(async () => tab.click());
      const boxes = [...panel().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      seen += boxes.length;
      expect(
        boxes.filter((b) => !b.classList.contains('mc-ui-check')).map((b) => b.id || b.name),
        tab.textContent ?? '',
      ).toEqual([]);
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('has no scope choice without defaults for new charts', async () => {
    await open();
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
  });

  it('shows developer sections and fields where they asked, without hidden built-in ones', async () => {
    let flag = false;
    const { ui } = await open({ settings: { hidden: ['shortcuts', 'general/density'] } });
    await act(async () => {
      ui.settings.register({
        id: 'app',
        label: 'My app',
        order: 150,
        fields: () => [
          {
            kind: 'toggle',
            id: 'flag',
            label: 'Flag',
            value: () => flag,
            set: (v) => (flag = v),
            defaultValue: () => false,
          },
        ],
      });
      ui.settings.register({
        id: 'general',
        label: 'General',
        fields: () => [
          { kind: 'toggle', id: 'extra', label: 'Extra', value: () => true, set: () => undefined },
        ],
      });
    });
    expect(tabNames()).toEqual([
      'General',
      'Symbol',
      'My app',
      'Appearance',
      'Chart area',
      'Scales and time',
      'Legend',
      'Header',
      'Sidebar',
      'Context menu',
      'Language',
    ]);
    expect(panel().textContent).toContain('Extra');
    expect(select('Toolbar density')).toBeUndefined();
    await act(async () => tabs()[2]!.click());
    const checkbox = panel().querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => checkbox.click());
    expect(flag).toBe(true);
    expect(tabs()[2]!.getAttribute('data-changed')).toBe('true');
  });
});

describe('canvas settings in the dialog', () => {
  /** A text field of the open section by its label or accessible name. */
  const field = (name: string) =>
    [...panel().querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find(
      (i) =>
        [...(i.labels ?? [])].some((l) => l.textContent === name) ||
        i.getAttribute('aria-label') === name,
    );
  const names = (ui: ChartUi) => ui.colorPresets.list().map((p) => p.name);
  async function press(target: Element, key: string) {
    await act(async () =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })),
    );
  }

  it('applies, saves, renames and deletes colour presets, with undo and Cancel', async () => {
    const { ui } = await open({}, 'en', 'canvas');
    expect(button('Use the preset Dark').getAttribute('aria-pressed')).toBe('true');
    // The built-in presets cannot be renamed or deleted.
    expect(button('Delete Dark')).toBeUndefined();
    expect(button('Rename Light')).toBeUndefined();
    await act(async () => button('Use the preset Light').click());
    expect(ui.preferences.get().theme).toBe('light');
    expect(button('Use the preset Light').getAttribute('aria-pressed')).toBe('true');

    await type(field('Save the current colours as') as HTMLInputElement, 'Bright');
    await act(async () => button('Save').click());
    expect(names(ui)).toEqual(['Dark', 'Light', 'Bright']);
    expect(panel().textContent).toContain('Saved as Bright.');

    await act(async () => button('Rename Bright').click());
    const rename = field('New name for Bright') as HTMLInputElement;
    expect(document.activeElement).toBe(rename);
    await type(rename, 'Day');
    await press(rename, 'Enter');
    expect(names(ui)).toEqual(['Dark', 'Light', 'Day']);
    // The keyboard user stays where they were.
    expect(document.activeElement).toBe(button('Rename Day'));

    await act(async () => button('Delete Day').click());
    expect(names(ui)).toEqual(['Dark', 'Light']);
    expect(document.activeElement).toBe(button('Use the preset Light'));
    await act(async () => button('Undo').click());
    expect(names(ui)).toEqual(['Dark', 'Light', 'Day']);

    await act(async () => button('Cancel').click());
    expect(names(ui)).toEqual(['Dark', 'Light']);
    expect(ui.preferences.get().theme).toBeNull();
  });

  it('imports a preset file and says what it added', async () => {
    const { ui } = await open({}, 'en', 'canvas');
    const input = panel().querySelector<HTMLInputElement>(
      'input[type="file"][aria-label="Import presets"]',
    )!;
    const json = JSON.stringify({
      type: 'market-chart-color-presets',
      version: 1,
      presets: [
        { name: 'From file', theme: 'dark', canvas: { gridColor: '#123456' } },
        { name: '' },
      ],
    });
    Object.defineProperty(input, 'files', {
      value: [new File([json], 'presets.json')],
      configurable: true,
    });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
    expect(names(ui)).toEqual(['Dark', 'Light', 'From file']);
    expect(panel().textContent).toContain('Presets added: 1. Entries that could not be used: 1.');

    Object.defineProperty(input, 'files', {
      value: [new File(['not json'], 'x.json')],
      configurable: true,
    });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
    expect(panel().textContent).toContain('This file could not be read as colour presets.');
  });

  it('does not read a file too large to import, for presets and for all preferences', async () => {
    const { ui } = await open({}, 'en', 'canvas');
    const huge = (): File => {
      const file = new File(['{}'], 'big.json');
      Object.defineProperty(file, 'size', { value: 2_000_000_000 });
      Object.defineProperty(file, 'text', { value: vi.fn(async () => '{}') });
      return file;
    };
    const pick = async (input: HTMLInputElement, file: File) => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
      await flush();
    };
    const presets = huge();
    await pick(
      panel().querySelector<HTMLInputElement>('input[type="file"][aria-label="Import presets"]')!,
      presets,
    );
    expect(presets.text).not.toHaveBeenCalled();
    expect(panel().textContent).toContain('This file could not be read as colour presets.');

    const all = huge();
    const before = JSON.stringify(ui.preferences.get());
    await pick(
      document.querySelector<HTMLInputElement>(
        '[role="dialog"] input[type="file"]:not([aria-label])',
      )!,
      all,
    );
    expect(all.text).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      'These preferences could not be imported',
    );
    expect(JSON.stringify(ui.preferences.get())).toBe(before);
    // A message from Import gets a row of its own instead of the space left between the buttons.
    const status = document.querySelector('.mc-ui-dialog-foot [role="status"]')!;
    expect(status.textContent).toBe(
      'These preferences could not be imported: the file is too large',
    );
    expect(status.hasAttribute('data-message')).toBe(true);
    expect(UI_CSS).toContain(
      '.mc-ui-dialog-foot > .mc-ui-grow[data-message] { flex-basis: 100%; order: 1; }',
    );
  });

  it('applies the watermark text when the field is left, not while typing', async () => {
    const { ui } = await open({}, 'en', 'canvas');
    await choose(select('Watermark')!, 'text');
    const area = field('Watermark text') as HTMLTextAreaElement;
    expect(area.tagName).toBe('TEXTAREA');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(area, 'Hello\nWorld');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(ui.chart.options().watermark.text).toBe('');
    await act(async () => area.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(ui.chart.options().watermark).toMatchObject({ visible: true, text: 'Hello\nWorld' });
  });
});
