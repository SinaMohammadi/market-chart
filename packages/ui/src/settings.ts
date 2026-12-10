import { EventEmitter } from '@market-chart/core';
import type { Unsubscribe } from '@market-chart/core';
import type { ChartUi } from './chart-ui.js';
import type {
  ResolvedSettingsField,
  ResolvedSettingsSection,
  SettingsField,
  SettingsListField,
  SettingsListName,
  SettingsScope,
  SettingsSection,
} from './extensions.js';
import { foldText } from './menu.js';
import { LEGEND_FIELDS, lookPart, mergePreferences, ownPart } from './preferences.js';
import { seriesStyleSection } from './series-settings.js';
import { canvasSection } from './canvas-settings.js';
import { scalesSection } from './scale-settings.js';
import { legendFields } from './legend-settings.js';
import type { UiPreferences, UiPreferencesPatch, UiPreferencesStore } from './preferences.js';
import type { ActionContext, ContextTargetKind, UiAction } from './types.js';

/** The built-in sections, in their default order. */
export const BUILT_IN_SETTINGS_SECTIONS = [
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
] as const;

export type BuiltInSettingsSection = (typeof BUILT_IN_SETTINGS_SECTIONS)[number];

/** Built-in sections apply to both scopes; registered ones to this chart unless they say otherwise. */
const BOTH: readonly SettingsScope[] = ['chart', 'defaults'];
const CHART_ONLY: readonly SettingsScope[] = ['chart'];

/** Most undo steps kept by one settings session. */
export const MAX_SETTINGS_UNDO = 100;
/** Changes of one setting closer together than this are one undo step (a slider drag, quick typing). */
const COALESCE_MS = 1000;

export interface SettingsOptions {
  /** Section ids, or `section/field` ids, to leave out of the settings. */
  readonly hidden?: readonly string[];
  /** Section ids listed first, in this order; the others follow in their usual order. */
  readonly order?: readonly string[];
}

/** What the settings model needs from the chart interface that is not public. */
export interface SettingsHost {
  /** The chart's theme when the interface was created (what "no theme chosen" looks like). */
  initialThemeName(): 'dark' | 'light';
  initialCrosshair(): 'normal' | 'magnet' | 'hidden';
  report(error: unknown, where: string): void;
}

// ───────────────────────── list contents (shared with renderers) ─────────────────────────

/** Context-menu targets in the order the "Context menu" section lists them, with their heading keys. */
export const CONTEXT_MENU_TARGETS: readonly (readonly [ContextTargetKind, string])[] = [
  ['chart', 'menuTarget.chart'],
  ['candlestick', 'menuTarget.candlestick'],
  ['series', 'menuTarget.series'],
  ['indicator', 'menuTarget.indicator'],
  ['drawing', 'menuTarget.drawing'],
  ['priceAxis', 'menuTarget.priceAxis'],
  ['timeAxis', 'menuTarget.timeAxis'],
  ['pane', 'menuTarget.pane'],
  ['legend', 'menuTarget.legend'],
  ['order', 'target.order'],
  ['position', 'target.position'],
  ['alert', 'target.alert'],
  ['marker', 'target.marker'],
];

export interface ContextMenuGroup {
  readonly kind: ContextTargetKind;
  readonly label: string;
  readonly actions: readonly { readonly action: UiAction; readonly label: string }[];
}

/**
 * Context-menu actions by target, in the order each target's menu shows them (an action offered on several
 * targets is listed under each), labels translated.
 */
export function contextMenuGroups(ui: ChartUi): ContextMenuGroup[] {
  const groups: ContextMenuGroup[] = [];
  for (const [kind, label] of CONTEXT_MENU_TARGETS) {
    const actions = ui.contextMenu
      .order(kind)
      .map((id) => ui.actions.get(id))
      .filter((a): a is UiAction => a !== undefined);
    if (!actions.length) continue;
    groups.push({
      kind,
      label: ui.translate(label),
      actions: actions.map((action) => ({
        action,
        label:
          typeof action.label === 'function'
            ? action.description
              ? ui.translate(action.description, { value: '…', price: '…' })
              : action.id
            : ui.translate(action.label, { value: '…', price: '…', count: 1, index: 1 }),
      })),
    });
  }
  return groups;
}

/** Actions that can have a keyboard shortcut, with their labels (those with a shortcut first). */
export function shortcutRows(ui: ChartUi): { readonly action: UiAction; readonly label: string }[] {
  // Price actions need a price: they are listed (with a sample price) when their shortcuts are switched on.
  const priceActions = ui.priceActions;
  const sample = priceActions?.options.shortcuts ? priceActions.sample() : null;
  const contextOf = (a: UiAction) =>
    a.priceAction ? (sample ? ui.context(null, 'shortcut', sample) : null) : ui.context();
  return ui.actions
    .list()
    .map((a) => ({ action: a, context: a.run ? contextOf(a) : null }))
    .filter(
      (e): e is { action: UiAction; context: ActionContext } =>
        e.context !== null && ui.isAvailable(e.action, e.context),
    )
    .map(({ action, context }) => ({ action, label: ui.label(action, context) || action.id }))
    .sort((a, b) => Number(!ui.rawShortcut(a.action)) - Number(!ui.rawShortcut(b.action)));
}

// ───────────────────────── built-in sections ─────────────────────────

/** A built-in section: like a registered one, but it may contain the built-in lists. */
export type BuiltInSection = Omit<SettingsSection, 'fields'> & {
  fields(): readonly ResolvedSettingsField[];
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The built-in sections as data, reading and writing the chart's preferences. */
function builtInSections(ui: ChartUi, host: SettingsHost, model: SettingsModel): BuiltInSection[] {
  const prefs = (): UiPreferences => ui.preferences.get();
  const update = (patch: UiPreferencesPatch): void => void ui.preferences.update(patch);
  const base = (): UiPreferences => model.defaults();
  /** A preference shown as a switch or a select; its default is the same value in the scope's defaults. */
  function toggle(
    id: string,
    label: string,
    read: (p: UiPreferences) => boolean,
    write: (value: boolean) => UiPreferencesPatch,
    disabled?: () => boolean,
  ): SettingsField {
    return {
      kind: 'toggle',
      id,
      label,
      value: () => read(prefs()),
      defaultValue: () => read(base()),
      set: (value) => update(write(value)),
      ...(disabled ? { disabled } : {}),
    };
  }
  function select(
    id: string,
    label: string,
    options: () => readonly (readonly [string, string])[],
    read: (p: UiPreferences) => string,
    write: (value: string) => UiPreferencesPatch,
  ): SettingsField {
    return {
      kind: 'select',
      id,
      label,
      options: () => options().map(([value, l]) => ({ value, label: l })),
      value: () => read(prefs()),
      defaultValue: () => read(base()),
      set: (value) => update(write(value)),
    };
  }
  const t = (key: string): string => ui.translate(key);
  const legend = legendFields(ui, model);
  const density = select(
    'density',
    'settings.density',
    () => [
      ['comfortable', t('density.comfortable')],
      ['compact', t('density.compact')],
    ],
    (p) => p.density,
    (v) => ({ density: v as UiPreferences['density'] }),
  );
  const sidebarMode = select(
    'sidebarMode',
    'settings.sidebarMode',
    () =>
      (['expanded', 'collapsed', 'floating', 'hidden'] as const).map((m) => [
        m,
        t(`sidebarMode.${m}`),
      ]),
    (p) => p.sidebar.mode,
    (v) => ({ sidebar: { mode: v as UiPreferences['sidebar']['mode'] } }),
  );
  const crosshair = (): string => ui.chart.options().crosshair.mode;

  /** Placements of the actions that can be shown in one toolbar. */
  const toolbarList = (location: 'header' | 'sidebar'): SettingsListField => {
    const ids = (): string[] => ui.actions.list(location).map((a) => a.id);
    return {
      kind: 'list',
      id: location,
      label: location === 'header' ? 'settings.header' : 'settings.sidebar',
      list: location,
      items: () =>
        ui
          .placements()
          .filter((i) => i.location === location)
          .map((i) => ui.label(i.action) || i.action.id),
      changed: () => {
        const p = prefs().actions;
        const d = base().actions;
        return ids().some((id) => !same(p[id], d[id]));
      },
      reset: () => {
        const own = new Set(ids());
        const d = base().actions;
        // This toolbar's placements come from the defaults; the other toolbar's stay.
        const kept = Object.entries(prefs().actions).filter(([id]) => !own.has(id));
        const defaults = Object.entries(d).filter(([id]) => own.has(id));
        update({ actions: Object.fromEntries([...kept, ...defaults]) });
      },
    };
  };
  const list = (
    id: SettingsListName,
    label: string,
    items: () => readonly string[],
    read: (p: UiPreferences) => unknown,
    reset: () => UiPreferencesPatch,
  ): SettingsListField => ({
    kind: 'list',
    id,
    label,
    list: id,
    items,
    changed: () => !same(read(prefs()), read(base())),
    reset: () => update(reset()),
  });

  return [
    seriesStyleSection(ui, model, { toggle, select }),
    canvasSection(ui, model),
    scalesSection(ui, model, { toggle, select }),
    {
      id: 'general',
      label: 'settings.general',
      order: 100,
      scopes: BOTH,
      fields: () => [
        toggle(
          'showHeader',
          'settings.showHeader',
          (p) => p.header.visible,
          (visible) => ({ header: { visible } }),
        ),
        density,
        sidebarMode,
      ],
    },
    {
      id: 'appearance',
      label: 'settings.appearance',
      order: 200,
      scopes: BOTH,
      fields: () => [
        select(
          'theme',
          'settings.theme',
          () => [
            ['dark', t('theme.dark')],
            ['light', t('theme.light')],
          ],
          (p) => p.theme ?? host.initialThemeName(),
          (theme) => ({ theme }),
        ),
        {
          // A chart option, not a preference: this chart only.
          kind: 'select',
          id: 'crosshair',
          label: 'settings.crosshair',
          scopes: CHART_ONLY,
          options: () =>
            (['normal', 'magnet', 'hidden'] as const).map((m) => ({
              value: m,
              label: t(`crosshair.${m}`),
            })),
          value: crosshair,
          defaultValue: () => host.initialCrosshair(),
          set: (mode) =>
            ui.chart.applyOptions({ crosshair: { mode: mode as 'normal' | 'magnet' | 'hidden' } }),
        },
        density,
      ],
      state: {
        capture: crosshair,
        restore: (mode) => {
          if (typeof mode === 'string' && mode !== crosshair())
            ui.chart.applyOptions({ crosshair: { mode: mode as 'normal' } });
        },
      },
    },
    {
      id: 'legend',
      label: 'settings.legend',
      order: 300,
      scopes: BOTH,
      fields: () => [
        { kind: 'heading', id: 'legendSection', label: 'settings.legendSection' },
        toggle(
          'legend',
          'legend.show',
          (p) => p.legend.visible,
          (visible) => ({ legend: { visible } }),
        ),
        legend.mode,
        { kind: 'heading', id: 'legendValuesSection', label: 'settings.legendValuesSection' },
        ...LEGEND_FIELDS.map((field) =>
          toggle(
            `legend.${field}`,
            `legend.field.${field}`,
            (p) => p.legend.fields[field],
            (on) => ({ legend: { fields: { [field]: on } } }),
            () => !prefs().legend.visible,
          ),
        ),
        ...legend.colors,
        // The price labels are in the "Scales and time" section; the last-price ones in "Symbol".
      ],
    },
    {
      id: 'header',
      label: 'settings.header',
      order: 400,
      scopes: BOTH,
      fields: () => [toolbarList('header')],
    },
    {
      id: 'sidebar',
      label: 'settings.sidebar',
      order: 500,
      scopes: BOTH,
      fields: () => [
        select(
          'sidebarPosition',
          'settings.sidebarPosition',
          () => [
            ['start', t('position.start')],
            ['end', t('position.end')],
          ],
          (p) => p.sidebar.position,
          (v) => ({ sidebar: { position: v as 'start' | 'end' } }),
        ),
        sidebarMode,
        toolbarList('sidebar'),
      ],
    },
    {
      id: 'contextMenu',
      label: 'settings.contextMenu',
      order: 600,
      scopes: BOTH,
      fields: () => [
        list(
          'contextMenu',
          'settings.contextMenu',
          () => contextMenuGroups(ui).flatMap((g) => g.actions.map((a) => a.label)),
          (p) => ({
            hidden: [...p.contextMenu.hidden].sort(),
            hiddenIn: p.contextMenu.hiddenIn,
            order: p.contextMenu.order,
          }),
          () => ({ contextMenu: base().contextMenu }),
        ),
      ],
    },
    {
      id: 'language',
      label: 'settings.language',
      order: 700,
      scopes: BOTH,
      fields: () => [
        {
          kind: 'select',
          id: 'locale',
          label: 'language.label',
          options: () => [
            { value: '', label: t('language.auto') },
            ...ui.i18n
              .locales()
              .map((l) => ({ value: l.code, label: `${l.name} (${l.englishName})` })),
          ],
          value: () => prefs().locale ?? '',
          defaultValue: () => base().locale ?? '',
          set: (locale) => {
            if (!locale) {
              ui.i18n.setLocale('auto');
              update({ locale: ui.i18n.locale });
            } else update({ locale });
          },
          reset: () => update({ locale: base().locale }),
        },
        select(
          'direction',
          'direction.label',
          () => [
            ['auto', t('direction.auto')],
            ['ltr', t('direction.ltr')],
            ['rtl', t('direction.rtl')],
          ],
          (p) => p.direction,
          (v) => ({ direction: v as UiPreferences['direction'] }),
        ),
        toggle(
          'localDigits',
          'numbers.localDigits',
          (p) => p.localDigits,
          (localDigits) => ({ localDigits }),
        ),
        select(
          'calendar',
          'calendar.label',
          () =>
            (['gregory', 'persian', 'islamic-umalqura', 'islamic-civil'] as const).map((c) => [
              c,
              t(`calendar.${c}`),
            ]),
          (p) => p.calendar,
          (v) => ({ calendar: v as UiPreferences['calendar'] }),
        ),
        // The session time zone is in the "Scales and time" section.
      ],
    },
    {
      id: 'shortcuts',
      label: 'settings.shortcuts',
      order: 800,
      scopes: BOTH,
      fields: () => [
        list(
          'shortcuts',
          'settings.shortcuts',
          () => shortcutRows(ui).map((r) => r.label),
          (p) => p.shortcuts,
          () => ({ shortcuts: base().shortcuts }),
        ),
      ],
    },
  ];
}

// ───────────────────────── model ─────────────────────────

interface Part {
  readonly section: BuiltInSection;
  readonly builtin: boolean;
}

/**
 * The settings as data: built-in and registered sections merged by id, filtered by scope and by what the
 * developer hid, in order. Renderers draw `list()` or `search(query)`; the dialog edits through a session.
 */
export class SettingsModel {
  private readonly hidden: Set<string>;
  private order: readonly string[];
  private readonly builtins: BuiltInSection[];
  private current: SettingsSession | null = null;
  /** @internal The chart type whose style the "Symbol" section edits (null: the one on the chart). */
  styleTarget: string | null = null;

  constructor(
    private readonly ui: ChartUi,
    private readonly host: SettingsHost,
    private readonly registered: () => readonly SettingsSection[],
    private readonly onChange: () => void,
    options: SettingsOptions = {},
  ) {
    this.hidden = new Set(options.hidden ?? []);
    this.order = [...(options.order ?? [])];
    this.builtins = builtInSections(ui, host, this);
  }

  get session(): SettingsSession | null {
    return this.current;
  }

  /** The scope being edited: the open session's, else this chart. */
  get scope(): SettingsScope {
    return this.current?.scope ?? 'chart';
  }

  /** What "default" means in the current scope (the "changed" marks and resets compare with it). */
  defaults(): UiPreferences {
    const store = this.ui.preferences;
    return this.scope === 'defaults' && store.parent
      ? store.parent.getDefaults()
      : store.getDefaults();
  }

  hide(id: string, hidden = true): void {
    if (hidden === this.hidden.has(id)) return;
    if (hidden) this.hidden.add(id);
    else this.hidden.delete(id);
    this.onChange();
  }

  setOrder(ids: readonly string[]): void {
    this.order = [...ids];
    this.onChange();
  }

  list(): ResolvedSettingsSection[] {
    const scope = this.scope;
    const parts = new Map<string, Part[]>();
    const all: Part[] = [
      ...this.builtins.map((section) => ({ section, builtin: true })),
      ...this.registered().map((section) => ({ section, builtin: false })),
    ];
    for (const part of all) {
      const list = parts.get(part.section.id);
      if (list) list.push(part);
      else parts.set(part.section.id, [part]);
    }
    const sections: (ResolvedSettingsSection & { readonly rank: number })[] = [];
    for (const [id, list] of parts) {
      if (this.hidden.has(id)) continue;
      const fields: ResolvedSettingsField[] = [];
      for (const { section, builtin } of list) {
        const scopes = section.scopes ?? (builtin ? BOTH : CHART_ONLY);
        if (!scopes.includes(scope)) continue;
        let own: readonly ResolvedSettingsField[];
        try {
          own = section.fields();
        } catch (error) {
          this.host.report(error, `settings:${id}`);
          own = [];
        }
        for (const field of own) {
          if (this.hidden.has(`${id}/${field.id}`)) continue;
          if (field.scopes && !field.scopes.includes(scope)) continue;
          fields.push(field);
        }
      }
      if (!fields.some((f) => f.kind !== 'heading')) continue;
      const first = list[0]!;
      sections.push({
        id,
        label: this.ui.translate(first.section.label),
        builtin: list.some((p) => p.builtin),
        fields,
        rank: first.section.order ?? 1000,
      });
    }
    const explicit = (id: string): number => {
      const i = this.order.indexOf(id);
      return i < 0 ? Infinity : i;
    };
    return sections
      .map((s, index) => ({ s, index }))
      .sort(
        (a, b) => explicit(a.s.id) - explicit(b.s.id) || a.s.rank - b.s.rank || a.index - b.index,
      )
      .map(({ s: { rank: _rank, ...section } }) => section);
  }

  /** Sections and settings whose names (in the current language) contain `query`. */
  search(query: string): ResolvedSettingsSection[] {
    const q = foldText(query.trim());
    const sections = this.list();
    if (!q) return sections;
    const has = (text: string): boolean => foldText(text).includes(q);
    const out: ResolvedSettingsSection[] = [];
    for (const section of sections) {
      if (has(section.label)) {
        out.push(section);
        continue;
      }
      const fields: ResolvedSettingsField[] = [];
      let underHeading = false;
      for (const field of section.fields) {
        if (field.kind === 'heading') {
          underHeading = has(this.ui.translate(field.label));
          if (underHeading) fields.push(field);
          continue;
        }
        if (underHeading || this.matches(field, has)) fields.push(field);
      }
      if (fields.some((f) => f.kind !== 'heading')) out.push({ ...section, fields });
    }
    return out;
  }

  private matches(field: ResolvedSettingsField, has: (text: string) => boolean): boolean {
    if (field.kind === 'heading') return false;
    if (has(this.ui.translate(field.label))) return true;
    try {
      if (field.kind === 'list') return field.items().some(has);
      return (field.keywords ?? []).some((k) => has(this.ui.translate(k)));
    } catch (error) {
      this.host.report(error, `settings:${field.id}`);
      return false;
    }
  }

  /** Whether a setting differs from its default (settings without a known default never do). */
  isChanged(field: ResolvedSettingsField): boolean {
    try {
      if (field.kind === 'list') return field.changed();
      if (field.kind === 'heading') return false;
      if (field.changed) return field.changed();
      if (!field.defaultValue) return false;
      return field.value() !== field.defaultValue();
    } catch (error) {
      this.host.report(error, `settings:${field.id}`);
      return false;
    }
  }

  sectionChanged(id: string): boolean {
    const section = this.list().find((s) => s.id === id);
    return section ? section.fields.some((f) => this.isChanged(f)) : false;
  }

  /** Resets every setting of a section shown in the current scope (outside a session: no undo step). */
  resetSection(id: string): void {
    const section = this.list().find((s) => s.id === id);
    if (!section) return;
    for (const field of section.fields) {
      try {
        if (field.kind === 'heading') continue;
        if (field.kind === 'list') {
          if (field.changed()) field.reset();
        } else if (field.reset) {
          if (this.isChanged(field)) field.reset();
        } else if (field.defaultValue) {
          resetTo(field);
        }
      } catch (error) {
        this.host.report(error, `settings:${field.id}`);
      }
    }
    // A built-in section may keep values its visible settings do not show (the canvas's gradient ends…).
    try {
      this.builtins.find((s) => s.id === id)?.reset?.();
    } catch (error) {
      this.host.report(error, `settings:${id}`);
    }
    for (const part of this.registered().filter((s) => s.id === id)) {
      try {
        part.reset?.();
      } catch (error) {
        this.host.report(error, `settings:${id}`);
      }
    }
  }

  /** Starts a settings session (the dialog opened); returns the open one if there is one. */
  begin(): SettingsSession {
    if (this.current) return this.current;
    this.styleTarget = null;
    const providers = [...this.builtins, ...this.registered()]
      .map((s) => s.state)
      .filter((s): s is NonNullable<SettingsSection['state']> => !!s);
    this.current = new SettingsSession(this.ui.preferences, providers, this, this.host, () => {
      this.current = null;
      this.onChange();
    });
    this.onChange();
    return this.current;
  }

  /** @internal */
  sessionChanged(): void {
    this.onChange();
  }
}

function resetTo(field: Exclude<SettingsField, { kind: 'heading' }>): void {
  const d = field.defaultValue!();
  if (field.value() !== d) (field.set as (value: typeof d) => void)(d);
}

// ───────────────────────── session ─────────────────────────

interface Snapshot {
  readonly scope: SettingsScope;
  readonly chart: UiPreferences;
  readonly defaults: UiPreferences | null;
  readonly extras: readonly unknown[];
}

export interface SettingsSessionEvents {
  /** A change, an undo or redo, or a scope switch (renderers re-read `canUndo`, `scope`…). */
  change: { readonly scope: SettingsScope };
  /** The session ended (`commit` or `cancel`). */
  end: { readonly committed: boolean };
}

/**
 * One opening of the settings dialog. Changes show on the chart at once; saving waits until `commit` (OK), and
 * `cancel` brings back everything as it was when the session began. Keeps undo steps, and while the
 * "default for new charts" scope is chosen the chart previews those defaults.
 */
export class SettingsSession {
  readonly scopes: readonly SettingsScope[];
  private _scope: SettingsScope = 'chart';
  private readonly emitter = new EventEmitter<SettingsSessionEvents>();
  private readonly original: Snapshot;
  private readonly parentOriginal: UiPreferences | null;
  /** Whether the chart followed its parent when the session began. */
  private readonly following: boolean;
  private drafts: { chart: UiPreferences; defaults: UiPreferences | null };
  private history: Snapshot[];
  private index = 0;
  private lastKey: string | null = null;
  private lastTime = 0;
  private pending: { key: string; apply: () => void } | null = null;
  private frame: number | ReturnType<typeof setTimeout> | null = null;
  private frameIsTimer = false;
  /** Set while the session itself writes to the store (no undo step for that). */
  private quiet = false;
  private ended = false;
  private readonly release: () => void;
  private readonly offStore: Unsubscribe;

  constructor(
    private readonly store: UiPreferencesStore,
    private readonly providers: readonly NonNullable<SettingsSection['state']>[],
    private readonly model: SettingsModel,
    private readonly host: SettingsHost,
    private readonly onEnd: () => void,
  ) {
    const parent = store.parent;
    this.scopes = parent ? BOTH : CHART_ONLY;
    this.parentOriginal = parent ? parent.get() : null;
    this.following = store.followsParent;
    this.drafts = { chart: store.get(), defaults: this.parentOriginal };
    this.original = this.snapshot();
    this.history = [this.original];
    this.release = store.holdSaves();
    // Changes made outside `change()` (a toolbar button, another tab) are steps too.
    this.offStore = store.on('change', () => {
      if (!this.quiet) this.record(null);
    });
  }

  get scope(): SettingsScope {
    return this._scope;
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.history.length - 1;
  }

  get active(): boolean {
    return !this.ended;
  }

  on<K extends keyof SettingsSessionEvents>(
    event: K,
    listener: (payload: SettingsSessionEvents[K]) => void,
  ): Unsubscribe {
    return this.emitter.on(event, listener);
  }

  /**
   * Makes a change as one undo step. `key` names the setting: quick changes of one setting merge into one step.
   * With `throttle`, only the latest change per frame is applied (for sliders and colour pickers).
   */
  change(key: string, apply: () => void, options: { readonly throttle?: boolean } = {}): void {
    if (this.ended) return;
    if (options.throttle) {
      this.pending = { key, apply };
      if (this.frame === null) this.requestFrame();
      return;
    }
    this.flush();
    this.run(key, apply);
  }

  setScope(scope: SettingsScope): void {
    if (this.ended || scope === this._scope || !this.scopes.includes(scope)) return;
    this.flush();
    this.capture();
    this._scope = scope;
    this.apply(this.view());
    // Not a step of its own: the current step now remembers the new scope.
    this.history[this.index] = this.snapshot();
    this.emit();
  }

  undo(): void {
    this.flush();
    if (this.ended || !this.canUndo) return;
    this.index--;
    this.restore(this.history[this.index]!);
  }

  redo(): void {
    this.flush();
    if (this.ended || !this.canRedo) return;
    this.index++;
    this.restore(this.history[this.index]!);
  }

  /** "Reset this section" as one undo step. */
  resetSection(id: string): void {
    this.change(`reset:${id}`, () => this.model.resetSection(id));
  }

  /** "Restore defaults": every preference back to the scope's defaults, as one undo step. */
  restoreDefaults(): void {
    this.change('restoreDefaults', () => {
      const defaults = this.model.defaults();
      const current = this.store.get();
      this.store.replace(
        this._scope === 'defaults' ? { ...defaults, ...ownPart(current) } : defaults,
      );
    });
  }

  /** OK: keeps the changes and saves them (the defaults for new charts too, if they were edited). */
  commit(): void {
    if (this.ended) return;
    this.flush();
    this.capture();
    const parent = this.store.parent;
    if (
      parent &&
      this.drafts.defaults &&
      !same(plain(this.drafts.defaults), plain(this.parentOriginal!))
    )
      parent.replace(this.drafts.defaults);
    this.apply(this.drafts.chart);
    this.end(true);
  }

  /** Cancel: everything back to how it was when the session began; nothing is saved. */
  cancel(): void {
    if (this.ended) return;
    this.pending = null;
    this.flush();
    this.apply(this.original.chart);
    this.providers.forEach((p, i) => {
      try {
        p.restore(this.original.extras[i]);
      } catch (error) {
        this.host.report(error, 'settings');
      }
    });
    this.end(false);
  }

  /** Applies a throttled change now (before undo, OK, a scope switch…). */
  flush(): void {
    if (this.frame !== null) {
      if (this.frameIsTimer) clearTimeout(this.frame as ReturnType<typeof setTimeout>);
      else globalThis.cancelAnimationFrame?.(this.frame as number);
      this.frame = null;
    }
    const pending = this.pending;
    this.pending = null;
    if (pending) this.run(pending.key, pending.apply);
  }

  private requestFrame(): void {
    const raf = globalThis.requestAnimationFrame;
    const tick = (): void => {
      this.frame = null;
      this.flush();
    };
    if (typeof raf === 'function') {
      this.frameIsTimer = false;
      this.frame = raf.call(globalThis, tick);
    } else {
      this.frameIsTimer = true;
      this.frame = setTimeout(tick, 16);
    }
  }

  private run(key: string, apply: () => void): void {
    this.quiet = true;
    try {
      apply();
    } catch (error) {
      this.host.report(error, `settings:${key}`);
    } finally {
      this.quiet = false;
    }
    // Registered settings may keep their values outside the preferences (no undo step): renderers still
    // need to draw the new value and its "changed" mark.
    if (!this.record(key)) this.model.sessionChanged();
  }

  /** The current values into the draft of the scope being edited. */
  private capture(): void {
    const current = this.store.get();
    if (this._scope === 'chart') this.drafts = { ...this.drafts, chart: current };
    else {
      const own = this.drafts.defaults ?? current;
      this.drafts = {
        ...this.drafts,
        defaults: { ...current, ...ownPart(own) },
      };
    }
  }

  private snapshot(): Snapshot {
    return {
      scope: this._scope,
      chart: this.drafts.chart,
      defaults: this.drafts.defaults,
      extras: this.providers.map((p) => {
        try {
          return p.capture();
        } catch (error) {
          this.host.report(error, 'settings');
          return undefined;
        }
      }),
    };
  }

  /** Adds an undo step for the current values; false when nothing changed. */
  private record(key: string | null): boolean {
    if (this.ended) return false;
    this.capture();
    const next = this.snapshot();
    const last = this.history[this.index]!;
    if (same(stripped(next), stripped(last))) return false;
    this.history.length = this.index + 1;
    const now = Date.now();
    if (key !== null && key === this.lastKey && now - this.lastTime < COALESCE_MS && this.index > 0)
      this.history[this.index] = next;
    else {
      this.history.push(next);
      this.index++;
      if (this.history.length > MAX_SETTINGS_UNDO + 1) {
        this.history.shift();
        this.index--;
      }
    }
    this.lastKey = key;
    this.lastTime = now;
    this.emit();
    return true;
  }

  private restore(snapshot: Snapshot): void {
    this.lastKey = null;
    this._scope = snapshot.scope;
    this.drafts = { chart: snapshot.chart, defaults: snapshot.defaults };
    this.apply(this.view());
    this.providers.forEach((p, i) => {
      try {
        p.restore(snapshot.extras[i]);
      } catch (error) {
        this.host.report(error, 'settings');
      }
    });
    this.emit();
  }

  /** What the chart shows for the scope being edited. */
  private view(): UiPreferences {
    if (this._scope === 'chart' || !this.drafts.defaults) return this.drafts.chart;
    const own = this.drafts.chart;
    return mergePreferences(this.drafts.defaults, ownPart(own));
  }

  private apply(preferences: UiPreferences): void {
    this.quiet = true;
    try {
      this.store.replace(preferences);
    } finally {
      this.quiet = false;
    }
  }

  private emit(): void {
    this.emitter.emit('change', { scope: this._scope });
    this.model.sessionChanged();
  }

  private end(committed: boolean): void {
    this.ended = true;
    this.offStore();
    // Previewing the defaults wrote to the chart's store: a chart that followed them and kept its settings
    // as they were follows them again (and shows the defaults just saved).
    if (this.following && same(looks(this.store.get()), looks(this.original.chart)))
      this.store.followParent();
    this.release();
    this.emitter.emit('end', { committed });
    this.emitter.clear();
    this.onEnd();
  }
}

/** The settings without the chart's own data (symbols, drawing tools, recent colours) and save counters. */
function looks(p: UiPreferences): unknown {
  return lookPart(p);
}

function plain(p: UiPreferences): Omit<UiPreferences, 'revision' | 'savedAt'> {
  const { revision: _r, savedAt: _s, ...rest } = p;
  return rest;
}

/** A snapshot without the save counters (they change when the store saves, not when settings do). */
function stripped(s: Snapshot): unknown {
  return {
    scope: s.scope,
    chart: plain(s.chart),
    defaults: s.defaults ? plain(s.defaults) : null,
    extras: s.extras,
  };
}
