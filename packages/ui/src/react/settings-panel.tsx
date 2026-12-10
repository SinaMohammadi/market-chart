import { useEffect, useId, useRef, useState } from 'react';
import type { ChartUi } from '../chart-ui.js';
import type { ToolbarItem, ToolbarLocation } from '../layout.js';
import { foldText } from '../menu.js';
import { MAX_UI_PREFERENCES_SIZE } from '../preferences.js';
import { contextMenuGroups, shortcutRows } from '../settings.js';
import type { SettingsSession } from '../settings.js';
import type { ContextTargetKind, HeaderSection } from '../types.js';
import type {
  ResolvedSettingsField,
  ResolvedSettingsSection,
  SettingsListField,
} from '../extensions.js';
import { downloadFile, formatShortcut, readFileText, shortcutKeyOf } from '../util.js';
import { ColorField, NumberField } from './color-field.js';
import { Icon } from './icon.js';
import { ColorPresetList } from './color-presets.js';
import { TextField } from './text-field.js';
import { usePreferences, useUiVersion } from './hooks.js';

export type SettingsCategory =
  | 'general'
  | 'series'
  | 'appearance'
  | 'canvas'
  | 'scales'
  | 'legend'
  | 'header'
  | 'sidebar'
  | 'contextMenu'
  | 'language'
  | 'shortcuts';

export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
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
];

/** Records a key combination as `Mod+Shift+K` style text. */
function comboOf(event: React.KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.metaKey) parts.push('Meta');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  // The physical letter when the character does not name it (Alt+B gives "∫" on macOS).
  const key = shortcutKeyOf(event);
  parts.push(key.length === 1 ? key.toUpperCase() : key);
  return parts.join('+');
}

/** Runs a change through the open settings session (one undo step), or directly without one. */
function edit(ui: ChartUi, key: string, apply: () => void, throttle = false): void {
  const session = ui.settings.session;
  if (session) session.change(key, apply, { throttle });
  else apply();
}

/** The sections shown for a search, and the one whose settings are shown. */
export function visibleSections(
  ui: ChartUi,
  category: string,
  query: string,
): { sections: readonly ResolvedSettingsSection[]; active: ResolvedSettingsSection | null } {
  const sections = query.trim() ? ui.settings.search(query) : ui.settings.list();
  return { sections, active: sections.find((s) => s.id === category) ?? sections[0] ?? null };
}

export interface SettingsPanelProps {
  readonly ui: ChartUi;
  /** A built-in category or the id of a registered section (`ui.settings.register`). */
  readonly category: SettingsCategory | (string & {});
  readonly onCategory: (category: SettingsCategory | (string & {})) => void;
  /** The settings search (default: none). */
  readonly query?: string;
  readonly onQuery?: (query: string) => void;
}

/** The settings content (loaded lazily by `<ChartSettings>`). */
export default function SettingsPanel({
  ui,
  category,
  onCategory,
  query = '',
  onQuery,
}: SettingsPanelProps) {
  useUiVersion(ui);
  usePreferences(ui);
  const t = ui.i18n.t.bind(ui.i18n);
  const id = useId();
  const tabs = useRef<HTMLDivElement | null>(null);
  const { sections, active } = visibleSections(ui, category, query);
  const session = ui.settings.session;
  // On narrow screens the sections scroll sideways: keep the chosen one in view.
  const activeId = active?.id;
  useEffect(() => {
    tabs.current
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);
  const select = (index: number): void => {
    const section = sections[index];
    if (!section) return;
    onCategory(section.id);
    tabs.current?.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
  };
  return (
    <div className="mc-ui-dialog-body mc-ui-settings">
      <div className="mc-ui-settings-side">
        <input
          className="mc-ui-field"
          type="search"
          aria-label={t('settings.search')}
          placeholder={t('settings.searchPlaceholder')}
          value={query}
          onChange={(e) => onQuery?.(e.target.value)}
        />
        <div
          ref={tabs}
          className="mc-ui-tabs"
          role="tablist"
          aria-label={t('settings.sections')}
          aria-orientation="vertical"
          onKeyDown={(e) => {
            const index = sections.findIndex((s) => s.id === active?.id);
            const last = sections.length - 1;
            const next =
              e.key === 'ArrowDown'
                ? index >= last
                  ? 0
                  : index + 1
                : e.key === 'ArrowUp'
                  ? index <= 0
                    ? last
                    : index - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? last
                      : -1;
            if (next < 0) return;
            e.preventDefault();
            select(next);
          }}
        >
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`${id}-tab-${s.id}`}
              aria-controls={`${id}-panel`}
              aria-selected={s.id === active?.id}
              aria-describedby={ui.settings.sectionChanged(s.id) ? `${id}-changed` : undefined}
              data-changed={ui.settings.sectionChanged(s.id) ? 'true' : undefined}
              tabIndex={s.id === active?.id ? 0 : -1}
              className="mc-ui-btn mc-ui-tab"
              onClick={() => onCategory(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span id={`${id}-changed`} hidden>
          {t('settings.changed')}
        </span>
      </div>
      <div
        className="mc-ui-panel"
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={active ? `${id}-tab-${active.id}` : undefined}
      >
        {session && session.scopes.length > 1 ? <ScopeChoice ui={ui} session={session} /> : null}
        {active ? (
          <SectionFields ui={ui} section={active} query={query} />
        ) : (
          <p className="mc-ui-hint">{t('common.noResults')}</p>
        )}
      </div>
    </div>
  );
}

/** "This chart" or "Default for new charts". */
function ScopeChoice({ ui, session }: { ui: ChartUi; session: SettingsSession }) {
  const t = ui.i18n.t.bind(ui.i18n);
  const name = useId();
  return (
    <>
      <div className="mc-ui-scope" role="radiogroup" aria-label={t('settings.scope')}>
        <span className="mc-ui-row-label" aria-hidden="true">
          {t('settings.scope')}
        </span>
        {session.scopes.map((scope) => (
          <span key={scope} className="mc-ui-scope-option">
            <input
              type="radio"
              className="mc-ui-radio"
              id={`${name}-${scope}`}
              name={name}
              checked={session.scope === scope}
              onChange={() => session.setScope(scope)}
            />
            <label htmlFor={`${name}-${scope}`}>{t(`settings.scope.${scope}`)}</label>
          </span>
        ))}
      </div>
      {session.scope === 'defaults' ? (
        <p className="mc-ui-hint" role="note">
          {t('settings.scope.defaultsHint')}
        </p>
      ) : null}
    </>
  );
}

/** The settings of one section, drawn by kind. */
function SectionFields({
  ui,
  section,
  query,
}: {
  ui: ChartUi;
  section: ResolvedSettingsSection;
  query: string;
}) {
  const t = ui.i18n.t.bind(ui.i18n);
  const q = foldText(query.trim());
  // Lists show only the matching entries, unless their section or own name matched.
  const listFilter = (field: SettingsListField): string =>
    !q || foldText(section.label).includes(q) || foldText(ui.translate(field.label)).includes(q)
      ? ''
      : query.trim();
  const changedLabel = t('settings.changed');
  return (
    <>
      {section.fields.map((field: ResolvedSettingsField) => {
        const key = `${section.id}/${field.id}`;
        if (field.kind === 'heading')
          return (
            <h3 key={key} className="mc-ui-h">
              {ui.translate(field.label)}
            </h3>
          );
        if (field.kind === 'list') {
          const filter = listFilter(field);
          if (field.list === 'header' || field.list === 'sidebar')
            return <ToolbarList key={key} ui={ui} location={field.list} filter={filter} />;
          if (field.list === 'contextMenu')
            return <ContextMenuList key={key} ui={ui} filter={filter} />;
          if (field.list === 'colorPresets')
            return (
              <ColorPresetList
                key={key}
                ui={ui}
                filter={filter}
                edit={(k, apply) => edit(ui, `${section.id}/${k}`, apply)}
              />
            );
          return <ShortcutList key={key} ui={ui} filter={filter} />;
        }
        const changed = ui.settings.isChanged(field);
        const disabled = field.disabled?.() ?? false;
        const description = field.description ? ui.translate(field.description) : undefined;
        if (field.kind === 'color') {
          const remember = (value: string): void => {
            field.set(value);
            ui.settings.rememberColor(value);
          };
          return (
            <ColorField
              key={key}
              ui={ui}
              label={ui.translate(field.label)}
              value={field.value()}
              disabled={disabled}
              changed={changed}
              changedLabel={changedLabel}
              {...(description ? { description } : {})}
              contrastWith={field.contrastWith?.() ?? null}
              {...(field.minimumContrast ? { minimumContrast: field.minimumContrast } : {})}
              onPreview={(value) => edit(ui, key, () => field.set(value), true)}
              onCommit={(value) => edit(ui, key, () => remember(value))}
            />
          );
        }
        if (field.kind === 'number')
          return (
            <NumberField
              key={key}
              label={ui.translate(field.label)}
              value={field.value()}
              {...(field.min !== undefined ? { min: field.min } : {})}
              {...(field.max !== undefined ? { max: field.max } : {})}
              {...(field.step !== undefined ? { step: field.step } : {})}
              slider={field.slider ?? false}
              format={(n) => ui.i18n.formatNumber(n)}
              disabled={disabled}
              changed={changed}
              changedLabel={changedLabel}
              {...(description ? { description } : {})}
              onPreview={(value) => edit(ui, key, () => field.set(value), true)}
              onCommit={(value) => edit(ui, key, () => field.set(value))}
            />
          );
        if (field.kind === 'text')
          return (
            <TextField
              key={key}
              label={ui.translate(field.label)}
              value={field.value()}
              {...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {})}
              multiline={field.multiline ?? false}
              disabled={disabled}
              changed={changed}
              changedLabel={changedLabel}
              {...(description ? { description } : {})}
              onCommit={(value) => edit(ui, key, () => field.set(value))}
            />
          );
        if (field.kind === 'toggle')
          return (
            <Toggle
              key={key}
              label={ui.translate(field.label)}
              checked={field.value()}
              disabled={disabled}
              changed={changed}
              changedLabel={changedLabel}
              {...(description ? { description } : {})}
              onChange={(value) => edit(ui, key, () => field.set(value))}
            />
          );
        return (
          <Choice
            key={key}
            label={ui.translate(field.label)}
            value={field.value()}
            disabled={disabled}
            changed={changed}
            changedLabel={changedLabel}
            {...(description ? { description } : {})}
            options={field
              .options()
              .map((o) => [o.value, ui.translate(o.label, o.labelValues)] as const)}
            onChange={(value) => edit(ui, key, () => field.set(value))}
          />
        );
      })}
    </>
  );
}

/** The mark of a setting that differs from its default (a dot, named for screen readers). */
function ChangedMark({ label }: { label: string }) {
  return <span className="mc-ui-changed" role="img" aria-label={label} title={label} />;
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
  changed = false,
  changedLabel = '',
  description,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  changed?: boolean;
  changedLabel?: string;
  description?: string;
}) {
  const id = useId();
  return (
    <div className="mc-ui-row" data-changed={changed ? 'true' : undefined}>
      <input
        id={id}
        type="checkbox"
        className="mc-ui-check"
        checked={checked}
        disabled={disabled}
        aria-describedby={description ? `${id}-d` : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
      {changed ? <ChangedMark label={changedLabel} /> : null}
      {description ? (
        <p id={`${id}-d`} className="mc-ui-hint mc-ui-row-hint">
          {description}
        </p>
      ) : null}
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
  disabled,
  changed = false,
  changedLabel = '',
  description,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
  disabled?: boolean;
  changed?: boolean;
  changedLabel?: string;
  description?: string;
}) {
  const id = useId();
  return (
    <div className="mc-ui-row" data-changed={changed ? 'true' : undefined}>
      <label htmlFor={id}>{label}</label>
      {changed ? <ChangedMark label={changedLabel} /> : null}
      <select
        id={id}
        className="mc-ui-field"
        value={value}
        disabled={disabled}
        aria-describedby={description ? `${id}-d` : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {description ? (
        <p id={`${id}-d`} className="mc-ui-hint mc-ui-row-hint">
          {description}
        </p>
      ) : null}
    </div>
  );
}

const matches = (filter: string) => {
  const q = foldText(filter);
  return (label: string): boolean => !q || foldText(label).includes(q);
};

/** Header or sidebar actions: visibility, order (buttons and drag and drop), section and location. */
function ToolbarList({
  ui,
  location,
  filter,
}: {
  ui: ChartUi;
  location: ToolbarLocation;
  filter: string;
}) {
  const t = ui.i18n.t.bind(ui.i18n);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const shown = matches(filter);
  const items = ui.placements().filter((i) => i.location === location);
  const sections: readonly (HeaderSection | null)[] =
    location === 'header' ? ['left', 'center', 'right'] : [null];
  const key = `${location}/list`;
  const row = (item: ToolbarItem, list: readonly ToolbarItem[], index: number) => {
    const label = ui.label(item.action) || item.action.id;
    if (!shown(label)) return null;
    return (
      <li
        key={item.action.id}
        className="mc-ui-list-item"
        draggable
        data-dragging={dragging === item.action.id ? 'true' : undefined}
        data-drop={over === item.action.id && dragging !== item.action.id ? 'true' : undefined}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', item.action.id);
          setDragging(item.action.id);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOver(null);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(item.action.id);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData('text/plain');
          setDragging(null);
          setOver(null);
          if (id && id !== item.action.id)
            edit(ui, key, () => ui.moveAction(id, { location, section: item.section, index }));
        }}
      >
        <input
          type="checkbox"
          className="mc-ui-check"
          aria-label={`${t('settings.visible')}: ${label}`}
          checked={item.visible}
          onChange={(e) =>
            edit(ui, `${key}/${item.action.id}`, () =>
              ui.setActionVisible(item.action.id, e.target.checked),
            )
          }
        />
        <Icon name={item.action.icon} direction={ui.direction} />
        <span className="mc-ui-menu-label">{label}</span>
        {location === 'header' ? (
          <select
            className="mc-ui-field"
            aria-label={`${t('settings.location')}: ${label}`}
            value={item.section}
            onChange={(e) =>
              edit(ui, key, () =>
                ui.moveAction(item.action.id, {
                  location: 'header',
                  section: e.target.value as HeaderSection,
                }),
              )
            }
          >
            <option value="left">{t('settings.section.left')}</option>
            <option value="center">{t('settings.section.center')}</option>
            <option value="right">{t('settings.section.right')}</option>
          </select>
        ) : null}
        {item.movable.length > 1 ? (
          <select
            className="mc-ui-field"
            aria-label={`${t('settings.location')}: ${label}`}
            value={item.location}
            onChange={(e) =>
              edit(ui, key, () =>
                ui.moveAction(item.action.id, { location: e.target.value as ToolbarLocation }),
              )
            }
          >
            {item.movable.map((l) => (
              <option key={l} value={l}>
                {t(`settings.location.${l}`)}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="mc-ui-btn"
          aria-label={`${t('settings.moveUp')}: ${label}`}
          disabled={index === 0}
          onClick={() => edit(ui, key, () => ui.shiftAction(item.action.id, -1))}
        >
          ↑
        </button>
        <button
          type="button"
          className="mc-ui-btn"
          aria-label={`${t('settings.moveDown')}: ${label}`}
          disabled={index === list.length - 1}
          onClick={() => edit(ui, key, () => ui.shiftAction(item.action.id, 1))}
        >
          ↓
        </button>
      </li>
    );
  };
  return (
    <>
      {filter ? null : <p className="mc-ui-hint">{t('settings.dragHint')}</p>}
      {sections.map((section) => {
        const list = section ? items.filter((i) => i.section === section) : items;
        const rows = list.map((item, i) => row(item, list, i)).filter((r) => r !== null);
        if (!rows.length) return null;
        return (
          <section key={section ?? 'all'}>
            {section ? <h3 className="mc-ui-h">{t(`settings.section.${section}`)}</h3> : null}
            <ul className="mc-ui-list">{rows}</ul>
          </section>
        );
      })}
    </>
  );
}

function ContextMenuList({ ui, filter }: { ui: ChartUi; filter: string }) {
  const t = ui.i18n.t.bind(ui.i18n);
  const prefs = ui.preferences.get();
  const shown = matches(filter);
  const id = useId();
  const groups = contextMenuGroups(ui);
  /** Ticking an entry the user hid from every menu (older preferences) shows it here only. */
  const setShown = (kind: ContextTargetKind, actionId: string, visible: boolean) => {
    if (!visible) {
      ui.contextMenu.setHidden(actionId, true, kind);
      return;
    }
    if (prefs.contextMenu.hidden.includes(actionId)) {
      ui.contextMenu.setHidden(actionId, false);
      for (const group of groups)
        if (group.kind !== kind && group.actions.some((a) => a.action.id === actionId))
          ui.contextMenu.setHidden(actionId, true, group.kind);
    }
    ui.contextMenu.setHidden(actionId, false, kind);
  };
  return (
    <>
      <p className="mc-ui-hint">{t('settings.contextMenuHint')}</p>
      {groups.map((group) => {
        const actions = group.actions.filter((a) => shown(a.label) || shown(group.label));
        if (!actions.length) return null;
        const last = group.actions.length - 1;
        return (
          <section key={group.kind}>
            <h3 className="mc-ui-h">{group.label}</h3>
            <ul className="mc-ui-list">
              {actions.map(({ action, label }) => {
                const index = group.actions.findIndex((a) => a.action.id === action.id);
                const key = `contextMenu/${group.kind}`;
                const inputId = `${id}-${group.kind}-${action.id}`;
                return (
                  <li key={action.id} className="mc-ui-list-item">
                    <input
                      type="checkbox"
                      className="mc-ui-check"
                      id={inputId}
                      checked={!ui.contextMenu.isHidden(action.id, group.kind)}
                      onChange={(e) =>
                        edit(ui, `${key}/${action.id}`, () =>
                          setShown(group.kind, action.id, e.target.checked),
                        )
                      }
                    />
                    <Icon name={action.icon} direction={ui.direction} />
                    <label className="mc-ui-menu-label" htmlFor={inputId}>
                      {label}
                    </label>
                    <button
                      type="button"
                      className="mc-ui-btn"
                      aria-label={`${t('settings.moveUp')}: ${label}`}
                      disabled={index <= 0}
                      onClick={() =>
                        edit(ui, key, () => ui.contextMenu.moveEntry(group.kind, action.id, -1))
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="mc-ui-btn"
                      aria-label={`${t('settings.moveDown')}: ${label}`}
                      disabled={index >= last}
                      onClick={() =>
                        edit(ui, key, () => ui.contextMenu.moveEntry(group.kind, action.id, 1))
                      }
                    >
                      ↓
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function ShortcutList({ ui, filter }: { ui: ChartUi; filter: string }) {
  const t = ui.i18n.t.bind(ui.i18n);
  const [recording, setRecording] = useState<string | null>(null);
  const shown = matches(filter);
  const rows = shortcutRows(ui).filter(({ label }) => shown(label));
  const shortcuts = ui.preferences.get().shortcuts;
  return (
    <ul className="mc-ui-list">
      {rows.map(({ action, label }) => {
        const raw = ui.rawShortcut(action);
        return (
          <li key={action.id} className="mc-ui-list-item">
            <span className="mc-ui-menu-label">{label}</span>
            <button
              type="button"
              className="mc-ui-btn mc-ui-kbd"
              aria-label={`${t('settings.shortcut')}: ${label}`}
              aria-pressed={recording === action.id}
              onClick={() => setRecording(recording === action.id ? null : action.id)}
              onKeyDown={(e) => {
                if (recording !== action.id) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setRecording(null);
                  return;
                }
                const combo = comboOf(e);
                if (!combo) return;
                edit(ui, `shortcuts/${action.id}`, () =>
                  ui.preferences.update({ shortcuts: { ...shortcuts, [action.id]: combo } }),
                );
                setRecording(null);
              }}
            >
              {recording === action.id ? '…' : raw ? formatShortcut(raw) : t('settings.noShortcut')}
            </button>
            {action.id in shortcuts ? (
              <button
                type="button"
                className="mc-ui-btn"
                aria-label={`${t('common.reset')}: ${label}`}
                onClick={() => {
                  const { [action.id]: _removed, ...next } = shortcuts;
                  edit(ui, `shortcuts/${action.id}`, () =>
                    ui.preferences.update({ shortcuts: next }),
                  );
                }}
              >
                <Icon name="reset" />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export interface SettingsFooterProps {
  readonly ui: ChartUi;
  /** The section shown (for "Reset this section"). */
  readonly category?: string;
  readonly query?: string;
  /** OK: keep the changes. Without it the footer has no OK and Cancel buttons. */
  readonly onOk?: () => void;
  readonly onCancel?: () => void;
}

/**
 * Footer actions: restore defaults, reset this section, export and import, save status, undo and redo,
 * Cancel and OK.
 */
export function SettingsFooter({
  ui,
  category = '',
  query = '',
  onOk,
  onCancel,
}: SettingsFooterProps) {
  const t = ui.i18n.t.bind(ui.i18n);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  useUiVersion(ui);
  usePreferences(ui);
  const status = ui.preferences.status;
  const session = ui.settings.session;
  const { active } = visibleSections(ui, category, query);
  return (
    <>
      {confirming ? (
        <>
          <span role="alert">{t('settings.restoreConfirm')}</span>
          <button type="button" className="mc-ui-btn" onClick={() => setConfirming(false)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="mc-ui-btn mc-ui-primary"
            onClick={() => {
              if (session) session.restoreDefaults();
              else ui.preferences.reset();
              setConfirming(false);
            }}
          >
            {t('settings.restoreDefaults')}
          </button>
        </>
      ) : (
        <button type="button" className="mc-ui-btn" onClick={() => setConfirming(true)}>
          <Icon name="reset" />
          {t('settings.restoreDefaults')}
        </button>
      )}
      <button
        type="button"
        className="mc-ui-btn"
        disabled={!active || !ui.settings.sectionChanged(active.id)}
        onClick={() => {
          if (!active) return;
          if (session) session.resetSection(active.id);
          else ui.settings.resetSection(active.id);
        }}
      >
        {t('settings.resetSection')}
      </button>
      <button
        type="button"
        className="mc-ui-btn"
        onClick={() =>
          downloadFile(
            'chart-preferences.json',
            new Blob([ui.preferences.exportJson()], { type: 'application/json' }),
            ui.capabilities,
          )
        }
      >
        <Icon name="download" />
        {t('settings.export')}
      </button>
      <button type="button" className="mc-ui-btn" onClick={() => file.current?.click()}>
        <Icon name="folder" />
        {t('settings.import')}
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (!chosen) return;
          try {
            const text = await readFileText(chosen, MAX_UI_PREFERENCES_SIZE);
            edit(ui, 'import', () => ui.preferences.importJson(text));
            setMessage(t('settings.imported'));
          } catch (error) {
            setMessage(
              t('settings.importError', {
                reason: error instanceof Error ? error.message : String(error),
              }),
            );
          }
        }}
      />
      <span
        className="mc-ui-grow"
        role="status"
        aria-live="polite"
        data-message={message === null ? undefined : ''}
      >
        {message ??
          (status === 'saving'
            ? t('settings.saving')
            : status === 'saved'
              ? t('settings.saved')
              : status === 'error'
                ? t('settings.notSaved')
                : '')}
      </span>
      {session ? (
        <span className="mc-ui-foot-group">
          <button
            type="button"
            className="mc-ui-btn"
            aria-label={t('settings.undo')}
            title={t('settings.undo')}
            disabled={!session.canUndo}
            onClick={() => session.undo()}
          >
            <Icon name="undo" direction={ui.direction} />
          </button>
          <button
            type="button"
            className="mc-ui-btn"
            aria-label={t('settings.redo')}
            title={t('settings.redo')}
            disabled={!session.canRedo}
            onClick={() => session.redo()}
          >
            <Icon name="redo" direction={ui.direction} />
          </button>
        </span>
      ) : null}
      {onCancel || onOk ? (
        <span className="mc-ui-foot-group">
          {onCancel ? (
            <button type="button" className="mc-ui-btn" onClick={onCancel}>
              {t('common.cancel')}
            </button>
          ) : null}
          {onOk ? (
            <button type="button" className="mc-ui-btn mc-ui-primary" onClick={onOk}>
              {t('common.ok')}
            </button>
          ) : null}
        </span>
      ) : null}
    </>
  );
}
