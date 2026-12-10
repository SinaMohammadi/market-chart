import type { ContextMenuEvent, Unsubscribe } from '@market-chart/core';
import type { AnyTranslationKey } from '@market-chart/i18n';
import type { ChartUi } from './chart-ui.js';
import type { Choice, ContextTarget } from './types.js';
import type { KeyLike } from './util.js';

/**
 * An optional part of the interface (symbol search, price actions, order ticket, or a package such as
 * `@market-chart/trading`). Features are installed explicitly, so an application that does not use one neither
 * runs nor bundles it. `install` returns its cleanup.
 */
export interface ChartUiFeature {
  readonly id: string;
  install(ui: ChartUi): (() => void) | undefined;
}

/**
 * Resolves what a context-menu event points at before the built-in resolution (drawings, indicators, data
 * points). Return null to let the next resolver (and finally the built-in one) decide.
 */
export type TargetResolver = (event: ContextMenuEvent) => ContextTarget | null;

/**
 * Runs before the context menu opens. Return true when the request was handled (for example a touch
 * long-press that opens the price-action menu instead).
 */
export type ContextMenuInterceptor = (event: ContextMenuEvent, target: ContextTarget) => boolean;

/** Keyboard handler of a feature; runs after action shortcuts. Return true when the key was used. */
export type KeyHandler = (event: KeyLike) => boolean;

/**
 * Who a setting applies to: this chart, or the defaults that new charts start with (offered when the chart's
 * preference store has a `parent`).
 */
export type SettingsScope = 'chart' | 'defaults';

/** What every setting may add: a default (for the "changed" mark and section reset) and search words. */
export interface SettingsFieldCommon<T> {
  readonly id: string;
  readonly label: AnyTranslationKey | string;
  readonly description?: AnyTranslationKey | string;
  value(): T;
  set(value: T): void;
  disabled?(): boolean;
  /** The default value: settings that differ from it are marked, and "Reset this section" sets it. */
  defaultValue?(): T;
  /** Resets the setting when setting `defaultValue()` is not the way to do it. */
  reset?(): void;
  /**
   * Whether the setting differs from its default, when comparing `value()` with `defaultValue()` is not the
   * way to tell (for example a style that is either the user's own or the application's).
   */
  changed?(): boolean;
  /** More words (translation keys or text) the settings search finds this setting by. */
  readonly keywords?: readonly (AnyTranslationKey | string)[];
  /** Scopes the setting is shown in (default: those of its section). */
  readonly scopes?: readonly SettingsScope[];
}

/**
 * A colour setting: `#rgb`, `#rrggbb`, `rgb()` or `rgba()` (see `isColor`). Renderers offer a picker, a
 * colour code, an opacity slider and the recent colours, and never pass anything else to `set`.
 */
export type ColorSettingsField = {
  readonly kind: 'color';
  /**
   * For a text colour (or the background of text): the colour on the other side. When the contrast between
   * the two is below `minimumContrast` (default 4.5), the setting warns that the text may be hard to read.
   */
  contrastWith?(): string | null;
  readonly minimumContrast?: number;
} & SettingsFieldCommon<string>;

/** A number setting; with `slider`, a range slider whose live preview is limited to one change per frame. */
export type NumberSettingsField = {
  readonly kind: 'number';
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly slider?: boolean;
} & SettingsFieldCommon<number>;

/**
 * A text setting, applied when the user leaves the field or presses Enter (Ctrl/⌘+Enter with `multiline`).
 * The setting cleans what it is given; renderers show the text with `textContent` or as a field value.
 */
export type TextSettingsField = {
  readonly kind: 'text';
  readonly maxLength?: number;
  /** Up to a few lines (a text area). */
  readonly multiline?: boolean;
} & SettingsFieldCommon<string>;

/** One setting of a registered settings section (a switch, a select, a colour, a number or a text). */
export type SettingsField =
  | ({ readonly kind: 'toggle' } & SettingsFieldCommon<boolean>)
  | ({ readonly kind: 'select'; options(): readonly Choice[] } & SettingsFieldCommon<string>)
  | ColorSettingsField
  | NumberSettingsField
  | TextSettingsField
  | {
      readonly kind: 'heading';
      readonly id: string;
      readonly label: AnyTranslationKey | string;
      readonly scopes?: readonly SettingsScope[];
    };

/** The built-in lists of the settings dialog (header and sidebar actions, context menu, shortcuts). */
export type SettingsListName = 'header' | 'sidebar' | 'contextMenu' | 'shortcuts' | 'colorPresets';

/** A built-in list shown as one setting (renderers draw it; `ui.settings` resets and searches it). */
export interface SettingsListField {
  readonly kind: 'list';
  readonly id: string;
  readonly label: AnyTranslationKey | string;
  readonly list: SettingsListName;
  /** Translated names of the list's entries (the search finds the list by them). */
  items(): readonly string[];
  changed(): boolean;
  reset(): void;
  readonly scopes?: readonly SettingsScope[];
}

/** A setting as `ui.settings.list()` returns it: a registered field or a built-in list. */
export type ResolvedSettingsField = SettingsField | SettingsListField;

/** An extra settings category, described as data so any renderer can show it. */
export interface SettingsSection {
  readonly id: string;
  readonly label: AnyTranslationKey | string;
  /** Position among the sections; the built-in ones are 100, 200 … 800 (default 1000: after them). */
  readonly order?: number;
  fields(): readonly SettingsField[];
  /**
   * Scopes the section is shown in. Default `['chart']`: settings that are not saved in the interface
   * preferences cannot be kept as defaults for new charts.
   */
  readonly scopes?: readonly SettingsScope[];
  /** Extra work for "Reset this section" (fields with a `defaultValue` or `reset` are reset anyway). */
  reset?(): void;
  /**
   * For settings kept outside the interface preferences: lets the settings dialog undo them and bring them
   * back on Cancel. `capture` is called when the dialog opens and after each change.
   */
  readonly state?: { capture(): unknown; restore(state: unknown): void };
}

/** A section as `ui.settings.list()` returns it: built-in and registered parts merged, labels translated. */
export interface ResolvedSettingsSection {
  readonly id: string;
  readonly label: string;
  readonly builtin: boolean;
  readonly fields: readonly ResolvedSettingsField[];
}

/** A button of an object-tree row. Labels are already translated. */
export interface ObjectTreeItemAction {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  /** Toggle buttons (show/hide) report their state. */
  readonly pressed?: boolean;
  readonly danger?: boolean;
  run(): void | Promise<void>;
}

/** A row of a registered object-tree section. Texts are shown as plain text. */
export interface ObjectTreeItem {
  readonly id: string;
  readonly label: string;
  /** Secondary text (price, quantity, status). */
  readonly detail?: string;
  readonly color?: string;
  readonly hidden?: boolean;
  readonly selected?: boolean;
  /** Activating the row (click, Enter). */
  select?(): void;
  /** Keyboard focus entered or left the row (e.g. to highlight the object on the chart). */
  focus?(focused: boolean): void;
  readonly actions?: readonly ObjectTreeItemAction[];
}

/** Extra object-tree section (orders, positions, alerts…), described as data. */
export interface ObjectTreeSection {
  readonly id: string;
  readonly label: AnyTranslationKey | string;
  readonly order?: number;
  items(): readonly ObjectTreeItem[];
  /** Called when the items change (renderers re-read `items`, at most once per frame). */
  subscribe?(onChange: () => void): Unsubscribe;
}

/**
 * An ordered list of registrations; `register` returns the removal. Several registrations may share an id
 * (e.g. the order ticket and `@market-chart/trading` both add to the "trading" settings category); renderers
 * show them as one category, in registration order.
 */
export class SectionList<T extends { readonly id: string; readonly order?: number }> {
  private items: T[] = [];
  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  register(item: T): Unsubscribe {
    this.items = [...this.items.filter((i) => i !== item), item];
    this.onChange();
    return () => {
      if (!this.items.includes(item)) return;
      this.items = this.items.filter((i) => i !== item);
      this.onChange();
    };
  }

  list(): readonly T[] {
    return [...this.items].sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000));
  }

  clear(): void {
    this.items = [];
  }
}
