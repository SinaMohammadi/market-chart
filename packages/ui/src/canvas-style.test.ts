// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart, darkTheme } from '@market-chart/core';
import type { ChartApi } from '@market-chart/core';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import {
  COLOR_PRESET_FILE_TYPE,
  ChartUi,
  MAX_COLOR_PRESETS,
  MAX_PRESET_JSON,
  UiPreferencesStore,
  canvasOverrides,
  cleanCanvasStyle,
  validateUiPreferences,
} from './index.js';
import type { ChartUiOptions, ResolvedSettingsField, ResolvedSettingsSection } from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let ui: ChartUi | null = null;

// SIMULATED data only.
const bars = generateBars({ count: 120, interval: HOUR, seed: 5, startPrice: 100 });

beforeEach(() => {
  restore = installCanvasMock();
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { autoSize: false, width: 800, height: 400 });
  chart.addSeries('candlestick').setData(bars);
  chart.render();
});

afterEach(() => {
  ui?.destroy();
  ui = null;
  if (!chart.destroyed) chart.destroy();
  container.remove();
  restore();
});

function create(options: ChartUiOptions = {}): ChartUi {
  ui = new ChartUi(chart, { i18n: createI18n({ locale: 'en' }), ...options });
  return ui;
}

const section = (u: ChartUi, id = 'canvas'): ResolvedSettingsSection | undefined =>
  u.settings.list().find((s) => s.id === id);
const field = (u: ChartUi, id: string): ResolvedSettingsField =>
  section(u)!.fields.find((f) => f.id === id)!;

describe('canvas preferences', () => {
  it('keep good values and drop bad ones one by one', () => {
    const style = cleanCanvasStyle({
      background: '#101820',
      gridColor: 'url(https://example.invalid/x.png)',
      textColor: 'red',
      crosshairColor: 'rgba(1, 2, 3, 0.5)',
      borderColor: 'rgb(1,2,3); background: url(x)',
      textSize: 14,
      crosshairWidth: 9,
      marginTop: 12.5,
      marginRight: 10,
      gridStyle: 'wavy',
      crosshairStyle: 'dotted',
      watermark: 'text',
      watermarkText: 'Line one\u202e\nLine two\nthree\nfour',
      outline: 'yes',
      backgroundMode: 'gradient',
      somethingElse: 1,
    });
    expect(style).toEqual({
      backgroundMode: 'gradient',
      background: '#101820',
      crosshairColor: 'rgba(1, 2, 3, 0.5)',
      crosshairStyle: 'dotted',
      textSize: 14,
      watermark: 'text',
      watermarkText: 'Line one\nLine two\nthree',
      marginRight: 10,
    });
  });

  it('are part of version 5: older data gains an empty canvas style and no presets', () => {
    const p = validateUiPreferences({ version: 4, theme: 'light' });
    expect(p.canvas).toEqual({});
    expect(p.colorPresets).toEqual([]);
    const q = validateUiPreferences({
      version: 5,
      canvas: { textColor: '#ffffff', gridColor: 'expression(alert(1))' },
      colorPresets: [
        { id: 'a1', name: 'Night', theme: 'dark', canvas: { background: '#000000' } },
        { id: 'a1', name: 'Same id', theme: 'dark', canvas: {} },
        { id: 'dark', name: 'Built-in id', theme: 'dark', canvas: {} },
        { id: 'b2', name: '', theme: 'dark', canvas: {} },
        { id: 'c3', name: 'Odd theme', theme: 'sepia', canvas: {} },
      ],
    });
    expect(q.canvas).toEqual({ textColor: '#ffffff' });
    expect(q.colorPresets).toEqual([
      { id: 'a1', name: 'Night', theme: 'dark', canvas: { background: '#000000' } },
    ]);
  });
});

describe('canvas style on the chart', () => {
  it('leaves the chart exactly as the application set it by default', () => {
    const options = chart.options();
    const spy = vi.spyOn(chart, 'setStyleOverrides');
    const u = create();
    expect(spy).not.toHaveBeenCalled();
    expect(chart.styleOverrides()).toEqual({});
    expect(chart.theme()).toBe(darkTheme);
    expect(chart.options().grid).toBe(options.grid);
    expect(chart.options().layout).toBe(options.layout);
    expect(u.preferences.get().canvas).toEqual({});
  });

  it('maps every setting onto the chart and takes it away again', () => {
    const u = create();
    u.preferences.update({
      canvas: {
        background: '#101820',
        gridVertical: false,
        gridStyle: 'dashed',
        gridColor: '#223344',
        crosshairColor: '#556677',
        crosshairWidth: 2,
        crosshairStyle: 'solid',
        textColor: '#eeeeee',
        textSize: 14,
        separatorColor: '#334455',
        separatorWidth: 3,
        borderColor: '#445566',
        outline: true,
        outlineWidth: 2,
        watermark: 'text',
        watermarkText: 'Hello',
        watermarkSize: 64,
        marginTop: 20,
        marginBottom: 5,
        marginRight: 8,
      },
    });
    const theme = chart.theme();
    expect(theme.background).toBe('#101820');
    expect(theme.gridColor).toBe('#223344');
    expect(theme.crosshairColor).toBe('#556677');
    expect(theme.textColor).toBe('#eeeeee');
    expect(theme.paneSeparatorColor).toBe('#334455');
    expect(theme.borderColor).toBe('#445566');
    const o = chart.options();
    expect(o.grid.vertLines).toMatchObject({ visible: false, style: 'dashed' });
    expect(o.grid.horzLines).toMatchObject({ visible: true, style: 'dashed' });
    expect(o.crosshair.horzLine).toMatchObject({ width: 2, style: 'solid' });
    expect(o.layout.fontSize).toBe(14);
    expect(o.layout.border).toEqual({ visible: true, color: null, width: 2 });
    expect(o.panes.separatorHeight).toBe(3);
    expect(o.watermark).toMatchObject({ visible: true, text: 'Hello', fontSize: 64 });
    expect(o.rightPriceScale.scaleMargins).toEqual({ top: 0.2, bottom: 0.05 });
    expect(chart.timeScale().rightOffset()).toBe(8);

    u.preferences.update({ canvas: {} });
    expect(chart.styleOverrides()).toEqual({});
    expect(chart.theme()).toEqual(darkTheme);
    expect(chart.options().layout.fontSize).toBe(12);
  });

  it('draws a gradient from the background colour when its ends are not set', () => {
    expect(
      canvasOverrides({ backgroundMode: 'gradient', gradientBottom: '#000000' }, darkTheme),
    ).toEqual({
      layout: { backgroundGradient: { top: darkTheme.background, bottom: '#000000' } },
    });
  });

  it('shows the symbol and interval as the watermark and follows them', () => {
    let symbol = 'AAA';
    const u = create({
      capabilities: {
        symbol: { value: () => symbol, set: (s) => (symbol = s) },
        timeframe: { value: () => '1h', options: ['1h'], set: () => undefined },
      },
    });
    u.preferences.update({ canvas: { watermark: 'symbol' } });
    expect(chart.options().watermark).toMatchObject({ visible: true, text: 'AAA\n1h' });
    symbol = 'BBB';
    chart.series()[0]!.setData(bars.slice(0, 60));
    expect(chart.options().watermark.text).toBe('BBB\n1h');
  });

  it('reports a value the chart refuses and keeps the rest of the interface working', () => {
    chart.applyOptions({ rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.7 } } });
    const errors: unknown[] = [];
    const u = create();
    u.on('notify', (e) => errors.push(e));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    u.preferences.update({ canvas: { marginTop: 40 } });
    expect(errors).toHaveLength(1);
    expect(chart.styleOverrides()).toEqual({});
  });
});

describe('colour presets', () => {
  it('start with the built-in dark and light presets, which cannot be renamed or deleted', () => {
    const u = create();
    expect(u.colorPresets.list().map((p) => [p.id, p.name, p.builtIn])).toEqual([
      ['dark', 'Dark', true],
      ['light', 'Light', true],
    ]);
    expect(u.colorPresets.current()).toBe('dark');
    expect(u.colorPresets.rename('dark', 'Mine')).toBe(false);
    expect(u.colorPresets.remove('light')).toBe(false);
    expect(u.colorPresets.list()).toHaveLength(2);
  });

  it('save, apply, rename and delete', () => {
    const u = create();
    u.preferences.update({ canvas: { background: '#000000', textColor: '#ffffff' } });
    const night = u.colorPresets.save('  Night\u202e  shift ')!;
    expect(night).toMatchObject({ name: 'Night shift', theme: 'dark', builtIn: false });
    expect(night.canvas).toEqual({ background: '#000000', textColor: '#ffffff' });
    expect(u.colorPresets.current()).toBe(night.id);
    expect(u.colorPresets.save('Night')!.name).toBe('Night');
    expect(u.colorPresets.save('Night')!.name).toBe('Night (2)');
    expect(u.colorPresets.save('   ')).toBeNull();

    expect(u.colorPresets.apply('light')).toBe(true);
    expect(u.preferences.get().theme).toBe('light');
    expect(u.preferences.get().canvas).toEqual({});
    expect(chart.theme().background).toBe('#ffffff');
    expect(u.colorPresets.apply(night.id)).toBe(true);
    expect(u.preferences.get().theme).toBe('dark');
    expect(chart.theme().background).toBe('#000000');

    expect(u.colorPresets.rename(night.id, 'Dark')).toBe(true);
    expect(u.colorPresets.list().find((p) => p.id === night.id)!.name).toBe('Dark (2)');
    expect(u.colorPresets.remove(night.id)).toBe(true);
    expect(u.colorPresets.list().map((p) => p.name)).toEqual([
      'Dark',
      'Light',
      'Night',
      'Night (2)',
    ]);
    expect(u.colorPresets.apply('nope')).toBe(false);
  });

  it(`keep at most ${MAX_COLOR_PRESETS} saved presets`, () => {
    const u = create();
    for (let i = 0; i < MAX_COLOR_PRESETS; i++) expect(u.colorPresets.save(`P${i}`)).not.toBeNull();
    expect(u.colorPresets.save('One more')).toBeNull();
    expect(u.colorPresets.list()).toHaveLength(MAX_COLOR_PRESETS + 2);
  });

  it('export and import as JSON, checked like stored preferences', () => {
    const u = create();
    u.preferences.update({ canvas: { gridColor: '#123456' } });
    const saved = u.colorPresets.save('Grid')!;
    const json = u.colorPresets.exportJson();
    const file = JSON.parse(json) as { type: string; presets: unknown[] };
    expect(file.type).toBe(COLOR_PRESET_FILE_TYPE);
    expect(file.presets).toEqual([
      { name: 'Grid', theme: 'dark', canvas: { gridColor: '#123456' } },
    ]);

    const result = u.colorPresets.importJson(
      JSON.stringify({
        type: COLOR_PRESET_FILE_TYPE,
        version: 1,
        presets: [
          ...file.presets,
          { name: 'Odd', theme: 'light', canvas: { background: 'url(x)', textColor: '#000000' } },
          { name: '', theme: 'dark', canvas: {} },
          'not a preset',
        ],
      }),
    );
    expect(result.skipped).toBe(2);
    expect(result.added.map((p) => [p.name, p.theme, p.canvas])).toEqual([
      ['Grid (2)', 'dark', { gridColor: '#123456' }],
      ['Odd', 'light', { textColor: '#000000' }],
    ]);
    expect(new Set(u.colorPresets.list().map((p) => p.id)).size).toBe(5);
    expect(result.added[0]!.id).not.toBe(saved.id);

    expect(() => u.colorPresets.importJson('{')).toThrow(/not JSON/);
    expect(() => u.colorPresets.importJson('{"presets": []}')).toThrow(/not a colour preset file/);
    expect(() => u.colorPresets.importJson(' '.repeat(MAX_PRESET_JSON + 1))).toThrow(/too large/);
    expect(u.colorPresets.list()).toHaveLength(5);
  });

  it('belong to the chart: restoring the defaults or following a parent keeps them', () => {
    const parent = new UiPreferencesStore();
    const preferences = new UiPreferencesStore({ parent });
    const u = create({ preferences });
    u.preferences.update({ canvas: { textColor: '#ffffff' } });
    u.colorPresets.save('Mine');
    expect(preferences.followsParent).toBe(false);
    preferences.followParent();
    expect(u.colorPresets.list().map((p) => p.name)).toEqual(['Dark', 'Light', 'Mine']);
    expect(u.preferences.get().canvas).toEqual({});
  });
});

describe('the Chart area settings section', () => {
  it('is called Chart area in English, Persian and Arabic, and keeps its id and preferences key', () => {
    const names = (['en', 'fa', 'ar'] as const).map((locale) => {
      const label = section(create({ i18n: createI18n({ locale }) }))!.label;
      ui?.destroy();
      return label;
    });
    expect(names).toEqual(['Chart area', 'ناحیه نمودار', 'منطقة الرسم البياني']);
    expect(section(create())!.id).toBe('canvas');
    expect('canvas' in create().preferences.get()).toBe(true);
  });

  it('comes after Appearance and holds the presets, colours, sizes, watermark and margins', () => {
    const u = create();
    const order = u.settings.list().map((s) => s.id);
    expect(order.indexOf('canvas')).toBe(order.indexOf('appearance') + 1);
    const fields = section(u)!.fields.map((f) => f.id);
    for (const id of [
      'colorPresets',
      'canvas.backgroundMode',
      'canvas.background',
      'canvas.gridVertical',
      'canvas.gridHorizontal',
      'canvas.gridColor',
      'canvas.crosshairColor',
      'canvas.crosshairLabelText',
      'canvas.textColor',
      'canvas.textSize',
      'canvas.separatorColor',
      'canvas.borderColor',
      'canvas.outline',
      'canvas.watermark',
      'canvas.marginTop',
      'canvas.marginRight',
    ])
      expect(fields).toContain(id);
    // Gradient ends and the watermark's own text appear only when they are used.
    expect(fields).not.toContain('canvas.gradientTop');
    expect(fields).not.toContain('canvas.watermarkText');
    u.preferences.update({ canvas: { backgroundMode: 'gradient', watermark: 'text' } });
    const more = section(u)!.fields.map((f) => f.id);
    expect(more).toContain('canvas.gradientTop');
    expect(more).toContain('canvas.watermarkText');
    expect(more).not.toContain('canvas.background');
  });

  it('shows what the chart shows, warns about hard-to-read text, and resets the section but not the presets', () => {
    const u = create();
    const text = field(u, 'canvas.textColor');
    if (text.kind !== 'color') throw new Error('expected a colour field');
    expect(text.value()).toBe(darkTheme.textColor);
    expect(text.contrastWith?.()).toBe(darkTheme.background);
    expect(u.settings.isChanged(text)).toBe(false);
    text.set('#1a1a1a');
    text.set('javascript:alert(1)');
    expect(u.preferences.get().canvas.textColor).toBe('#1a1a1a');
    expect(u.settings.isChanged(field(u, 'canvas.textColor'))).toBe(true);
    const size = field(u, 'canvas.textSize');
    if (size.kind !== 'number') throw new Error('expected a number field');
    expect(size.value()).toBe(12);
    u.colorPresets.save('Kept');
    u.settings.resetSection('canvas');
    expect(u.preferences.get().canvas).toEqual({});
    expect(u.colorPresets.list().map((p) => p.name)).toContain('Kept');
  });

  it('is found by the search', () => {
    const u = create();
    expect(u.settings.search('watermark').map((s) => s.id)).toEqual(['canvas']);
    expect(u.settings.search('Dusk').map((s) => s.id)).toEqual([]);
    u.colorPresets.save('Dusk');
    expect(u.settings.search('Dusk').map((s) => s.id)).toEqual(['canvas']);
  });
});
