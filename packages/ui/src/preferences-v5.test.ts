import { describe, expect, it } from 'vitest';
import { createMemoryStorage, createSyncedStorage } from '@market-chart/persistence';
import {
  MAX_COLOR_PRESETS,
  MAX_DRAWING_TOOL_PREFERENCES_SIZE,
  MAX_EXTENSION_PREFERENCES_SIZE,
  MAX_FAVORITE_SYMBOLS,
  MAX_MENU_ENTRIES,
  MAX_MENU_TARGETS,
  MAX_PREFERENCE_ENTRIES,
  MAX_RECENT_COLORS,
  MAX_RECENT_SYMBOLS,
  MAX_SERIES_STYLE_TYPES,
  MAX_UI_PREFERENCES_SIZE,
  MAX_WATERMARK_TEXT,
  UiPreferencesStore,
  defaultUiPreferences,
  validateUiPreferences,
} from './index.js';
import type { UiPreferences } from './index.js';

/** Preferences as version 0.7.0 stored them (version 4), with values that differ from the defaults. */
const V4 = {
  version: 4,
  revision: 7,
  savedAt: 1_700_000_000_000,
  locale: 'fa',
  direction: 'rtl',
  numerals: 'latn',
  localDigits: true,
  theme: 'light',
  density: 'compact',
  header: { visible: false },
  sidebar: { position: 'end', mode: 'floating' },
  actions: { 'header.compare': { visible: false } },
  contextMenu: { hidden: ['point.inspect'] },
  shortcuts: { 'chart.resetView': 'Alt+Shift+R' },
  legend: {
    visible: false,
    fields: {
      date: true,
      time: false,
      timestamp: true,
      open: true,
      high: true,
      low: true,
      close: true,
      change: false,
      volume: false,
      indicators: true,
    },
  },
  symbols: { mode: 'modal', favorites: ['SYN:ABC'], recent: ['SYN:XYZ'] },
  trade: { confirmOrders: false, axisButton: false },
  extensions: { trading: { size: 3 } },
  drawingTools: { version: 1, favorites: ['ray'], styles: {}, templates: {} },
};

/** The settings added in version 5 (items 1 to 6), each valid. */
const NEW_SETTINGS = {
  seriesStyle: {
    byType: { candlestick: { upColor: '#00ff00' } },
    lastPrice: {},
    priceSource: 'close',
  },
  recentColors: ['#112233', 'rgba(1, 2, 3, 0.5)'],
  canvas: { background: '#101010', watermarkText: 'hello' },
  colorPresets: [{ id: 'mine', name: 'Mine', theme: 'dark', canvas: { background: '#000000' } }],
  scales: { priceScaleMode: 'logarithmic', clock: '12' },
  legend: { mode: 'hover', style: { upColor: '#0000ff' } },
  contextMenu: {
    hidden: ['point.inspect'],
    hiddenIn: { chart: ['chart.theme'] },
    order: { priceAxis: ['axis.invert', 'axis.resetScale'] },
  },
} as const;

/** Storage that keeps what it is given as it is, like an older version's storage. */
const rawStorage = () =>
  createMemoryStorage<UiPreferences>({ validate: (raw) => raw as UiPreferences });

const withoutCounters = (p: UiPreferences) => {
  const { revision: _r, savedAt: _s, ownSettings: _o, ...rest } = p;
  return rest;
};

describe('preferences version 5', () => {
  it('migrates version 4: every stored value is kept and the new settings start at their defaults', async () => {
    const d = defaultUiPreferences();
    const p = validateUiPreferences(V4);
    expect(p).toMatchObject({
      version: 5,
      revision: 7,
      savedAt: V4.savedAt,
      locale: 'fa',
      direction: 'rtl',
      numerals: 'latn',
      localDigits: true,
      theme: 'light',
      density: 'compact',
      header: { visible: false },
      sidebar: { position: 'end', mode: 'floating' },
      actions: { 'header.compare': { visible: false } },
      shortcuts: { 'chart.resetView': 'Alt+Shift+R' },
      symbols: V4.symbols,
      trade: V4.trade,
      extensions: V4.extensions,
      drawingTools: V4.drawingTools,
      // Stored before "defaults for new charts" existed, so they are the user's own.
      ownSettings: true,
    });
    expect(p.legend).toEqual({ ...V4.legend, mode: 'always', style: {} });
    expect(p.contextMenu).toEqual({ hidden: ['point.inspect'], hiddenIn: {}, order: {} });
    expect(p.seriesStyle).toEqual(d.seriesStyle);
    expect(p.recentColors).toEqual([]);
    expect(p.canvas).toEqual({});
    expect(p.colorPresets).toEqual([]);
    expect(p.scales).toEqual({});

    // The same through a store loading what an older version saved.
    const storage = rawStorage();
    await storage.save('ui-preferences', V4 as unknown as UiPreferences);
    const loaded = new UiPreferencesStore({
      storage: {
        ...storage,
        load: async (id) => validateUiPreferences(await storage.load(id)),
      },
    });
    expect(await loaded.load()).toBe(true);
    expect(loaded.get()).toEqual(p);
    loaded.destroy();
  });

  it('drops bad values one by one in every new setting and keeps the rest', () => {
    const p = validateUiPreferences({
      version: 5,
      theme: 'light',
      seriesStyle: {
        byType: {
          candlestick: { upColor: '#00ff00', downColor: 'url(x)' },
          'bad type!': { upColor: '#ffffff' },
        },
        lastPrice: {},
        priceSource: 'nonsense',
      },
      recentColors: ['#112233', 'expression(1)', 'rgba(1, 2, 3, 0.5)', 42],
      canvas: { background: '#101010', gridColor: 'red', watermarkText: 'hello' },
      colorPresets: [
        NEW_SETTINGS.colorPresets[0],
        { id: 'bad id!', name: 'x', theme: 'dark', canvas: {} },
        'not a preset',
      ],
      scales: { priceScaleMode: 'logarithmic', scalePosition: 'top', clock: '12', invertScale: 1 },
      legend: { mode: 'sometimes', style: { upColor: '#0000ff', downColor: 'javascript:1' } },
      contextMenu: {
        hidden: ['point.inspect', 'bad id'],
        hiddenIn: { chart: ['chart.theme', 7], 'bad kind!': ['chart.theme'] },
        order: { priceAxis: ['axis.invert', 'axis.invert', 'axis.resetScale'], legend: 'x' },
      },
    });
    expect(p.theme).toBe('light');
    expect(p.seriesStyle).toEqual(NEW_SETTINGS.seriesStyle);
    expect(p.recentColors).toEqual(NEW_SETTINGS.recentColors);
    expect(p.canvas).toEqual(NEW_SETTINGS.canvas);
    expect(p.colorPresets).toEqual(NEW_SETTINGS.colorPresets);
    expect(p.scales).toEqual(NEW_SETTINGS.scales);
    expect(p.legend).toMatchObject({ mode: 'always', style: { upColor: '#0000ff' } });
    expect(p.legend.style).not.toHaveProperty('downColor');
    expect(p.contextMenu).toEqual(NEW_SETTINGS.contextMenu);
  });

  it('drops a value that is too long, too large or nested too deeply instead of the whole file', async () => {
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = [deep];
    const input = {
      version: 5,
      theme: 'light',
      canvas: { background: '#101010', watermarkText: 'x'.repeat(200_001) },
      extensions: { deep, ok: { a: 1 } },
      recentColors: Array(200_001).fill('#112233'),
      contextMenu: { hidden: ['chart.theme'] },
    };
    const p = validateUiPreferences(input);
    expect(p.theme).toBe('light');
    expect(p.canvas).toEqual({ background: '#101010' });
    expect(p.extensions['ok']).toEqual({ a: 1 });
    expect(p.recentColors).toEqual([]);
    expect(p.contextMenu.hidden).toEqual(['chart.theme']);

    // An imported file and a stored one are treated the same way.
    const store = new UiPreferencesStore({ autoSave: false });
    expect(store.importJson(JSON.stringify(input)).theme).toBe('light');
    const storage = createMemoryStorage<UiPreferences>({ validate: validateUiPreferences });
    await storage.save('ui-preferences', input as unknown as UiPreferences);
    const loaded = new UiPreferencesStore({ storage });
    expect(await loaded.load()).toBe(true);
    expect(loaded.get().canvas).toEqual({ background: '#101010' });
    store.destroy();
    loaded.destroy();
  });

  it('stays within its size limit with every list full, and an export always imports again', () => {
    const id = (prefix: string, i: number) => `${prefix}${i}.`.padEnd(120, 'x');
    const color = 'rgba(255, 255, 255, 0.5)';
    const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => id(prefix, i));
    const targets = (prefix: string) =>
      Object.fromEntries(
        Array.from({ length: MAX_MENU_TARGETS }, (_, t) => [
          `k${t}`,
          ids(prefix, MAX_MENU_ENTRIES),
        ]),
      );
    // Extension data that grows a lot when indented: numbers deep inside nested lists.
    let nested: unknown = Array(MAX_EXTENSION_PREFERENCES_SIZE / 2 - 100).fill(0);
    for (let i = 0; i < 28; i++) nested = [nested];
    const canvas = {
      background: color,
      gridColor: color,
      crosshairColor: color,
      textColor: color,
      borderColor: color,
      watermarkText: 'w'.repeat(MAX_WATERMARK_TEXT),
      watermarkColor: color,
    };
    const max = {
      version: 5,
      actions: Object.fromEntries(
        ids('a', MAX_PREFERENCE_ENTRIES).map((a) => [
          a,
          { visible: true, location: 'sidebar', section: 'center', group: id('g', 0), order: 1e9 },
        ]),
      ),
      shortcuts: Object.fromEntries(
        ids('s', MAX_PREFERENCE_ENTRIES).map((s) => [s, 'Mod+Shift+Alt+'.padEnd(40, 'K')]),
      ),
      contextMenu: {
        hidden: ids('h', MAX_PREFERENCE_ENTRIES),
        hiddenIn: targets('i'),
        order: targets('o'),
      },
      symbols: {
        mode: 'both',
        favorites: Array.from({ length: MAX_FAVORITE_SYMBOLS }, (_, i) => `F${i}:`.padEnd(64, 'S')),
        recent: Array.from({ length: MAX_RECENT_SYMBOLS }, (_, i) => `R${i}:`.padEnd(64, 'S')),
      },
      extensions: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`ext${i}`, nested])),
      drawingTools: {
        version: 1,
        favorites: Array(Math.floor((MAX_DRAWING_TOOL_PREFERENCES_SIZE - 40) / 10)).fill('ray-ray'),
      },
      seriesStyle: {
        byType: Object.fromEntries(
          Array.from({ length: MAX_SERIES_STYLE_TYPES }, (_, i) => [
            `type${i}`,
            { upColor: color, downColor: color, borderUpColor: color, borderDownColor: color },
          ]),
        ),
      },
      recentColors: Array.from({ length: MAX_RECENT_COLORS }, (_, i) => `rgba(${i}, 2, 3, 0.5)`),
      canvas,
      colorPresets: Array.from({ length: MAX_COLOR_PRESETS }, (_, i) => ({
        id: `p${i}`,
        name: `Preset ${i}`.padEnd(40, 'n'),
        theme: 'dark',
        canvas,
      })),
    };
    const p = validateUiPreferences(max);
    // Every list really is full.
    expect(Object.keys(p.contextMenu.order)).toHaveLength(MAX_MENU_TARGETS);
    expect(Object.keys(p.extensions)).toHaveLength(50);
    expect(p.drawingTools).not.toBeNull();
    expect(p.colorPresets).toHaveLength(MAX_COLOR_PRESETS);
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(MAX_UI_PREFERENCES_SIZE);

    const store = new UiPreferencesStore({ autoSave: false });
    store.replace(p);
    const text = store.exportJson();
    expect(text.length).toBeLessThanOrEqual(MAX_UI_PREFERENCES_SIZE);
    const other = new UiPreferencesStore({ autoSave: false });
    other.importJson(text);
    expect(withoutCounters(other.get())).toEqual(withoutCounters(p));
    // A small export stays readable (indented).
    expect(new UiPreferencesStore().exportJson()).toContain('\n  "version": 5');
    // A file larger than the limit is refused as a whole, before it is read.
    expect(() => other.importJson(' '.repeat(MAX_UI_PREFERENCES_SIZE + 1))).toThrow(/larger than/);
    store.destroy();
    other.destroy();
  });

  it('exports and imports every new setting', () => {
    const store = new UiPreferencesStore({ autoSave: false });
    store.update({ ...NEW_SETTINGS, seriesStyle: NEW_SETTINGS.seriesStyle } as never);
    const other = new UiPreferencesStore({ autoSave: false });
    other.importJson(store.exportJson());
    for (const key of Object.keys(NEW_SETTINGS) as (keyof typeof NEW_SETTINGS)[])
      expect(other.get()[key]).toEqual(store.get()[key]);
    expect(other.get().legend.mode).toBe('hover');
    store.destroy();
    other.destroy();
  });

  it('keeps the new settings in step on two devices through the synced storage', async () => {
    const remote = createMemoryStorage<UiPreferences>({ validate: validateUiPreferences });
    let clock = 1000;
    const now = () => (clock += 10);
    const device = () =>
      createSyncedStorage<UiPreferences>({
        local: createMemoryStorage<UiPreferences>({ validate: validateUiPreferences }),
        remote,
        now,
      });
    const deviceA = device();
    const deviceB = device();
    const a = new UiPreferencesStore({ storage: deviceA, autoSave: false, now });
    a.update({ density: 'compact' });
    await a.save();
    await deviceA.sync();
    await deviceB.sync('ui-preferences');
    const b = new UiPreferencesStore({ storage: deviceB, autoSave: false, now });
    expect(await b.load()).toBe(true);
    expect(b.get().density).toBe('compact');

    // Different new settings changed on each device, offline from each other.
    a.update({ canvas: { background: '#101010' } });
    await a.save();
    b.update({
      contextMenu: { order: { priceAxis: ['axis.invert'] } },
      legend: { mode: 'hover' },
    });
    await b.save();
    await deviceA.sync();
    await deviceB.sync();
    await deviceA.sync();

    for (const storage of [deviceA, deviceB]) {
      const check = new UiPreferencesStore({ storage, autoSave: false });
      expect(await check.load()).toBe(true);
      expect(check.get().canvas).toEqual({ background: '#101010' });
      expect(check.get().contextMenu.order).toEqual({ priceAxis: ['axis.invert'] });
      expect(check.get().legend.mode).toBe('hover');
      expect(check.get().density).toBe('compact');
      check.destroy();
    }
    a.destroy();
    b.destroy();
  });

  it('reads version 4 preferences that another device left on the server', async () => {
    const remote = rawStorage();
    await remote.save('ui-preferences', V4 as unknown as UiPreferences);
    const synced = createSyncedStorage<UiPreferences>({
      local: createMemoryStorage<UiPreferences>({ validate: validateUiPreferences }),
      remote: { ...remote, load: async (id) => validateUiPreferences(await remote.load(id)) },
    });
    await synced.sync('ui-preferences');
    const store = new UiPreferencesStore({ storage: synced, autoSave: false });
    expect(await store.load()).toBe(true);
    expect(store.get()).toMatchObject({ version: 5, locale: 'fa', canvas: {}, ownSettings: true });
    store.destroy();
  });
});
