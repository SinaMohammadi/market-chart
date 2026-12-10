// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '@market-chart/core';
import type { ChartApi } from '@market-chart/core';
import { createMemoryStorage } from '@market-chart/persistence';
import { HOUR, generateBars, installCanvasMock } from '@market-chart/testing';
import { createI18n } from '@market-chart/i18n';
import {
  ChartUi,
  UiPreferencesStore,
  defaultUiPreferences,
  validateUiPreferences,
} from './index.js';
import type { ChartUiOptions, ResolvedSettingsSection, UiPreferences } from './index.js';

let restore: () => void = () => undefined;
let container: HTMLDivElement;
let chart: ChartApi;
let ui: ChartUi | null = null;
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
  vi.useRealTimers();
});

function create(options: ChartUiOptions = {}): ChartUi {
  ui = new ChartUi(chart, options);
  return ui;
}

const ids = (sections: readonly ResolvedSettingsSection[]) => sections.map((s) => s.id);
const fieldIds = (section: ResolvedSettingsSection | undefined) =>
  section?.fields.map((f) => f.id) ?? [];
const plain = (p: UiPreferences) => {
  const { revision: _r, savedAt: _s, ...rest } = p;
  return rest;
};

/** A storage adapter that counts saves. */
function countingStorage() {
  const inner = createMemoryStorage<UiPreferences>({ validate: validateUiPreferences });
  const saves: UiPreferences[] = [];
  return {
    saves,
    adapter: {
      ...inner,
      save: async (id: string, state: UiPreferences) => {
        saves.push(state);
        await inner.save(id, state);
      },
    },
  };
}

describe('settings model', () => {
  it('describes the built-in sections as data, in their usual order', () => {
    const ui = create();
    expect(ids(ui.settings.list())).toEqual([
      'general',
      'series',
      'appearance',
      'canvas',
      'scales',
      'legend',
      'header',
      'sidebar',
      'contextMenu',
      'language',
      'shortcuts',
    ]);
    const appearance = ui.settings.list().find((s) => s.id === 'appearance')!;
    expect(appearance.label).toBe('Appearance');
    expect(appearance.builtin).toBe(true);
    expect(fieldIds(appearance)).toEqual(['theme', 'crosshair', 'density']);
    const header = ui.settings.list().find((s) => s.id === 'header')!;
    expect(header.fields).toEqual([expect.objectContaining({ kind: 'list', list: 'header' })]);
  });

  it('lets developers add sections and fields, hide built-in ones and change the order', () => {
    const ui = create({ settings: { hidden: ['shortcuts'], order: ['language'] } });
    let flag = false;
    ui.settings.register({
      id: 'app',
      label: 'My app',
      order: 650,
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
    // Fields registered under a built-in id join that section.
    ui.settings.register({
      id: 'appearance',
      label: 'Appearance',
      fields: () => [
        { kind: 'toggle', id: 'glow', label: 'Glow', value: () => true, set: () => undefined },
      ],
    });
    expect(ids(ui.settings.list())).toEqual([
      'language',
      'general',
      'series',
      'appearance',
      'canvas',
      'scales',
      'legend',
      'header',
      'sidebar',
      'contextMenu',
      'app',
    ]);
    expect(fieldIds(ui.settings.list().find((s) => s.id === 'appearance'))).toEqual([
      'theme',
      'crosshair',
      'density',
      'glow',
    ]);
    ui.settings.hide('appearance/crosshair');
    ui.settings.hide('legend');
    ui.settings.setOrder(['app', 'general']);
    expect(ids(ui.settings.list())).toEqual([
      'app',
      'general',
      'series',
      'appearance',
      'canvas',
      'scales',
      'header',
      'sidebar',
      'contextMenu',
      'language',
    ]);
    expect(fieldIds(ui.settings.list().find((s) => s.id === 'appearance'))).toEqual([
      'theme',
      'density',
      'glow',
    ]);
    ui.settings.hide('legend', false);
    expect(ids(ui.settings.list())).toContain('legend');
  });

  it('searches settings by name in the current language', () => {
    const ui = create();
    const found = ui.settings.search('text direction');
    expect(ids(found)).toEqual(['language']);
    expect(fieldIds(found[0])).toEqual(['direction']);
    // A section name matches the whole section.
    expect(fieldIds(ui.settings.search('SCALES AND')[0]).length).toBeGreaterThan(5);
    // Lists match their items (the header list has a "Screenshot" action).
    expect(ids(ui.settings.search('screenshot'))).toEqual(
      expect.arrayContaining(['header', 'shortcuts']),
    );
    expect(ui.settings.search('no such setting')).toEqual([]);
    ui.i18n.setLocale('fa');
    const fa = ui.settings.search(ui.i18n.t('direction.label'));
    expect(fieldIds(fa.find((s) => s.id === 'language'))).toEqual(['direction']);
    expect(ui.settings.search('direction')).toEqual([]);
  });

  it('marks settings that differ from the default and resets one section', () => {
    const ui = create();
    const general = () => ui.settings.list().find((s) => s.id === 'general')!;
    const density = () => general().fields.find((f) => f.id === 'density')!;
    expect(ui.settings.isChanged(density())).toBe(false);
    expect(ui.settings.sectionChanged('general')).toBe(false);
    ui.preferences.update({ density: 'compact', legend: { visible: false } });
    expect(ui.settings.isChanged(density())).toBe(true);
    expect(ui.settings.sectionChanged('general')).toBe(true);
    expect(ui.settings.sectionChanged('legend')).toBe(true);
    expect(ui.settings.sectionChanged('language')).toBe(false);
    ui.contextMenu.setHidden('chart.resetView', true);
    expect(ui.settings.sectionChanged('contextMenu')).toBe(true);
    ui.settings.resetSection('legend');
    expect(ui.preferences.get().legend.visible).toBe(true);
    // Other sections keep their changes.
    expect(ui.preferences.get().density).toBe('compact');
    ui.settings.resetSection('contextMenu');
    expect(ui.preferences.get().contextMenu.hidden).toEqual([]);
    const headerId = ui.actions.list('header')[0]!.id;
    ui.setActionVisible(headerId, false);
    ui.preferences.update({ shortcuts: { [headerId]: 'Ctrl+Shift+K' } });
    expect(ui.settings.sectionChanged('header')).toBe(true);
    expect(ui.settings.sectionChanged('shortcuts')).toBe(true);
    ui.settings.resetSection('header');
    expect(ui.preferences.get().actions[headerId]).toBeUndefined();
    expect(ui.settings.sectionChanged('header')).toBe(false);
    ui.settings.resetSection('shortcuts');
    expect(ui.preferences.get().shortcuts).toEqual({});
  });
});

describe('settings session (live preview, cancel, OK, undo)', () => {
  it('cancel brings everything back, including the theme and crosshair, and saves nothing', async () => {
    const storage = countingStorage();
    const preferences = new UiPreferencesStore({ storage: storage.adapter, debounceMs: 0 });
    const ui = create({ preferences });
    const before = plain(ui.preferences.get());
    const theme = chart.options().theme;
    const session = ui.settings.begin();
    expect(ui.settings.session).toBe(session);
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.change('theme', () => ui.preferences.update({ theme: 'light' }));
    session.change('crosshair', () => chart.applyOptions({ crosshair: { mode: 'magnet' } }));
    // Live: the chart shows the changes at once.
    expect(chart.theme().name).toBe('light');
    expect(chart.options().crosshair.mode).toBe('magnet');
    await new Promise((r) => setTimeout(r, 20));
    expect(storage.saves).toHaveLength(0);
    session.cancel();
    expect(plain(ui.preferences.get())).toEqual(before);
    expect(chart.options().theme).toEqual(theme);
    expect(chart.options().crosshair.mode).toBe('normal');
    expect(ui.settings.session).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(storage.saves).toHaveLength(0);
  });

  it('OK keeps the changes and saves them once', async () => {
    const storage = countingStorage();
    const preferences = new UiPreferencesStore({ storage: storage.adapter, debounceMs: 0 });
    const ui = create({ preferences });
    const session = ui.settings.begin();
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.change('sidebar', () => ui.preferences.update({ sidebar: { position: 'end' } }));
    session.commit();
    await new Promise((r) => setTimeout(r, 20));
    expect(storage.saves).toHaveLength(1);
    expect(storage.saves[0]!.density).toBe('compact');
    expect(storage.saves[0]!.sidebar.position).toBe('end');
  });

  it('undoes and redoes inside the dialog; quick changes of one setting are one step', () => {
    vi.useFakeTimers();
    const ui = create();
    const session = ui.settings.begin();
    expect(session.canUndo).toBe(false);
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.change('legend', () => ui.preferences.update({ legend: { visible: false } }));
    session.change('legend', () => ui.preferences.update({ legend: { visible: true } }));
    session.change('legend', () => ui.preferences.update({ legend: { visible: false } }));
    expect(session.canUndo).toBe(true);
    session.undo();
    expect(ui.preferences.get().legend.visible).toBe(true);
    expect(ui.preferences.get().density).toBe('compact');
    expect(session.canRedo).toBe(true);
    session.undo();
    expect(ui.preferences.get().density).toBe('comfortable');
    expect(session.canUndo).toBe(false);
    session.redo();
    session.redo();
    expect(ui.preferences.get().legend.visible).toBe(false);
    // A new change after undo drops the redo steps.
    session.undo();
    vi.advanceTimersByTime(2000);
    session.change('sidebar', () => ui.preferences.update({ sidebar: { position: 'end' } }));
    expect(session.canRedo).toBe(false);
    // Changes of the same setting more than a second apart are separate steps.
    session.change('density', () => ui.preferences.update({ density: 'comfortable' }));
    vi.advanceTimersByTime(1500);
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.undo();
    expect(ui.preferences.get().density).toBe('comfortable');
    session.cancel();
  });

  it('throttles live preview to one change per frame and adds no step when nothing changed', () => {
    const ui = create();
    const session = ui.settings.begin();
    const listener = vi.fn();
    const off = ui.preferences.on('change', listener);
    const frames: FrameRequestCallback[] = [];
    const raf = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb) => frames.push(cb));
    for (const density of ['compact', 'comfortable', 'compact'] as const)
      session.change('density', () => ui.preferences.update({ density }), { throttle: true });
    expect(listener).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    frames.shift()!(0);
    expect(listener).toHaveBeenCalledOnce();
    expect(ui.preferences.get().density).toBe('compact');
    // Setting the same value again changes nothing: no event, no undo step.
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    expect(listener).toHaveBeenCalledOnce();
    session.undo();
    expect(session.canUndo).toBe(false);
    raf.mockRestore();
    off();
    session.cancel();
  });

  it('resets a section and restores all defaults as single undo steps', () => {
    const ui = create();
    ui.preferences.update({
      legend: { visible: false, fields: { open: false } },
      density: 'compact',
    });
    const session = ui.settings.begin();
    session.resetSection('legend');
    expect(ui.preferences.get().legend).toEqual(defaultUiPreferences().legend);
    session.undo();
    expect(ui.preferences.get().legend.visible).toBe(false);
    expect(ui.preferences.get().legend.fields.open).toBe(false);
    session.restoreDefaults();
    expect(plain(ui.preferences.get())).toEqual(plain(defaultUiPreferences()));
    session.undo();
    expect(ui.preferences.get().density).toBe('compact');
    session.cancel();
  });
});

describe('settings scopes', () => {
  it('a chart store with a parent starts from the defaults for new charts and resets to them', () => {
    const parent = new UiPreferencesStore();
    parent.update({ density: 'compact' });
    const store = new UiPreferencesStore({ parent });
    expect(store.parent).toBe(parent);
    expect(store.get().density).toBe('compact');
    // Untouched chart preferences follow the defaults (e.g. loaded later).
    parent.update({ sidebar: { position: 'end' } });
    expect(store.get().sidebar.position).toBe('end');
    store.update({ legend: { visible: false } });
    parent.update({ header: { visible: false } });
    expect(store.get().header.visible).toBe(true);
    store.reset();
    expect(store.get().density).toBe('compact');
    expect(store.get().header.visible).toBe(false);
    expect(store.get().legend.visible).toBe(true);
    store.destroy();
  });

  it('follows the defaults until the user changes a setting; symbols and drawing tools are its own', async () => {
    const parent = new UiPreferencesStore();
    const store = new UiPreferencesStore({ parent });
    // Start-up syncs (the drawing manager's tools, a recent symbol) are not the user's settings.
    store.update({ drawingTools: { favorites: ['trend-line'] } });
    store.update({ symbols: { recent: ['SYN:A'] } });
    parent.update({ theme: 'light' });
    expect(store.get().theme).toBe('light');
    expect(store.get().drawingTools).toEqual({ favorites: ['trend-line'] });
    expect(store.get().symbols.recent).toEqual(['SYN:A']);
    // Nothing stored for this chart: loading keeps following the defaults.
    expect(await store.load()).toBe(false);
    parent.update({ density: 'compact' });
    expect(store.get().density).toBe('compact');
    expect(store.get().drawingTools).toEqual({ favorites: ['trend-line'] });
    store.update({ legend: { visible: false } });
    parent.update({ density: 'comfortable' });
    expect(store.get().density).toBe('compact');
    store.destroy();
  });

  it('edits the defaults for new charts with a preview, and keeps this chart as it was', () => {
    const parent = new UiPreferencesStore();
    const preferences = new UiPreferencesStore({ parent });
    preferences.update({ sidebar: { position: 'end' } });
    const ui = create({ preferences });
    const session = ui.settings.begin();
    expect(session.scope).toBe('chart');
    expect(session.scopes).toEqual(['chart', 'defaults']);
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.setScope('defaults');
    // The chart previews the defaults for new charts.
    expect(ui.preferences.get().sidebar.position).toBe('start');
    expect(ui.preferences.get().density).toBe('comfortable');
    // In this scope "default" means the application's defaults, and chart-only settings are left out.
    expect(ui.settings.defaults()).toEqual(parent.getDefaults());
    expect(fieldIds(ui.settings.list().find((s) => s.id === 'appearance'))).toEqual([
      'theme',
      'density',
    ]);
    session.change('legend', () => ui.preferences.update({ legend: { visible: false } }));
    session.setScope('chart');
    expect(ui.preferences.get().sidebar.position).toBe('end');
    expect(ui.preferences.get().density).toBe('compact');
    expect(ui.preferences.get().legend.visible).toBe(true);
    session.commit();
    expect(parent.get().legend.visible).toBe(false);
    expect(parent.get().density).toBe('comfortable');
    expect(ui.preferences.get().density).toBe('compact');
    expect(ui.preferences.get().legend.visible).toBe(true);
  });

  it('remembers across saves whether a chart follows the defaults (preferences version 5)', async () => {
    const storage = createMemoryStorage<UiPreferences>({ validate: validateUiPreferences });
    const parent = new UiPreferencesStore();
    const first = new UiPreferencesStore({ storage, parent });
    first.update({ drawingTools: { favorites: ['ray'] } });
    await first.save();
    parent.update({ theme: 'light' });
    const again = new UiPreferencesStore({ storage, parent });
    expect(await again.load()).toBe(true);
    expect(again.followsParent).toBe(true);
    expect(again.get().theme).toBe('light');
    expect(again.get().drawingTools).toEqual({ favorites: ['ray'] });
    again.update({ density: 'compact' });
    expect(again.get().ownSettings).toBe(true);
    await again.save();
    const third = new UiPreferencesStore({ storage, parent });
    await third.load();
    expect(third.followsParent).toBe(false);
    // Version 4 preferences were the user's own settings.
    expect(validateUiPreferences({ version: 4, density: 'compact' })).toMatchObject({
      version: 5,
      ownSettings: true,
    });
    expect(defaultUiPreferences().ownSettings).toBe(false);
  });

  it('a chart that follows the defaults still follows them after the dialog edited them', () => {
    const parent = new UiPreferencesStore();
    const ui = create({ preferences: new UiPreferencesStore({ parent }) });
    expect(ui.preferences.followsParent).toBe(true);
    const session = ui.settings.begin();
    session.setScope('defaults');
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.commit();
    expect(ui.preferences.get().density).toBe('compact');
    expect(ui.preferences.followsParent).toBe(true);
    parent.update({ theme: 'light' });
    expect(ui.preferences.get().theme).toBe('light');
    // A chart with settings of its own can go back to following the defaults.
    ui.preferences.update({ legend: { visible: false } });
    expect(ui.preferences.followsParent).toBe(false);
    ui.preferences.followParent();
    expect(ui.preferences.get().legend.visible).toBe(true);
    expect(ui.preferences.followsParent).toBe(true);
  });

  it('cancel leaves the defaults for new charts untouched; one scope without a parent', () => {
    const parent = new UiPreferencesStore();
    const ui = create({ preferences: new UiPreferencesStore({ parent }) });
    const session = ui.settings.begin();
    session.setScope('defaults');
    session.change('density', () => ui.preferences.update({ density: 'compact' }));
    session.cancel();
    expect(parent.get().density).toBe('comfortable');
    expect(ui.preferences.get().density).toBe('comfortable');
    ui.destroy();
    const single = create();
    expect(single.settings.begin().scopes).toEqual(['chart']);
  });
});

describe('defaults look like before', () => {
  it('opening and closing the settings changes neither the chart nor the preferences', () => {
    const optionsBefore = JSON.stringify(chart.options());
    const ui = create({ i18n: createI18n({ locale: 'en' }) });
    const withUi = JSON.stringify(chart.options());
    const prefs = JSON.stringify(ui.preferences.get());
    ui.settings.begin().commit();
    ui.settings.begin().cancel();
    expect(JSON.stringify(chart.options())).toBe(withUi);
    expect(JSON.stringify(ui.preferences.get())).toBe(prefs);
    // Creating the interface only turns on the touch context menu, as before.
    const a = JSON.parse(optionsBefore);
    const b = JSON.parse(withUi);
    a.interaction.touchContextMenu = true;
    expect(b).toEqual(a);
  });
});
