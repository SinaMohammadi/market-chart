import { useEffect, useId, useRef, useState } from 'react';
import type { ChartUi } from '../chart-ui.js';
import { MAX_COLOR_PRESETS, MAX_PRESET_JSON, MAX_PRESET_NAME } from '../canvas-preferences.js';
import { downloadFile, readFileText } from '../util.js';
import { Icon } from './icon.js';

export interface ColorPresetListProps {
  readonly ui: ChartUi;
  /** Shows only presets whose names contain this (the settings search). */
  readonly filter?: string;
  /** Runs a change as one undoable step of the settings session (or at once without one). */
  readonly edit: (key: string, apply: () => void) => void;
}

/**
 * The colour presets of the Chart area settings: apply one, save the current colours under a name, rename or
 * delete saved ones (the built-in dark and light presets cannot be), and export or import them as JSON.
 */
export function ColorPresetList({ ui, filter = '', edit }: ColorPresetListProps) {
  const t = (key: string, values?: Record<string, string | number>): string =>
    ui.translate(key, values);
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // Where keyboard focus goes after an input or a row it was in goes away (rename done, preset deleted).
  const [focusTo, setFocusTo] = useState<{
    readonly id: string;
    readonly part: 'apply' | 'rename';
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusTo) return;
    box.current
      ?.querySelector<HTMLElement>(`[data-preset="${focusTo.id}"] [data-part="${focusTo.part}"]`)
      ?.focus();
    setFocusTo(null);
  }, [focusTo]);
  const all = ui.colorPresets.list();
  const query = filter.trim().toLocaleLowerCase();
  const shown = query ? all.filter((p) => p.name.toLocaleLowerCase().includes(query)) : all;
  const current = ui.colorPresets.current();
  const saved = all.filter((p) => !p.builtIn);
  const full = saved.length >= MAX_COLOR_PRESETS;

  const save = (): void => {
    if (!name.trim() || full) return;
    edit('colorPresets/save', () => {
      const preset = ui.colorPresets.save(name);
      setMessage(preset ? t('colorPreset.savedAs', { name: preset.name }) : null);
    });
    setName('');
  };
  /** Ends renaming; with `refocus` (Enter, Escape) focus goes back to the preset's rename button. */
  const rename = (presetId: string, refocus = false): void => {
    const old = all.find((p) => p.id === presetId);
    setRenaming(null);
    if (refocus) setFocusTo({ id: presetId, part: 'rename' });
    if (!old || !draft.trim() || draft === old.name) return;
    edit('colorPresets/rename', () => void ui.colorPresets.rename(presetId, draft));
  };

  return (
    <div ref={box} className="mc-ui-presets" role="group" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`} className="mc-ui-h">
        {t('settings.colorPresets')}
      </h3>
      <ul className="mc-ui-list">
        {shown.map((preset) => (
          <li
            key={preset.id}
            className="mc-ui-list-item mc-ui-preset"
            data-preset={preset.id}
            data-current={preset.id === current || undefined}
          >
            {renaming === preset.id ? (
              <input
                className="mc-ui-field mc-ui-preset-name"
                autoFocus
                dir="auto"
                maxLength={MAX_PRESET_NAME}
                aria-label={t('colorPreset.newName', { name: preset.name })}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => rename(preset.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    rename(preset.id, true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setRenaming(null);
                    setFocusTo({ id: preset.id, part: 'rename' });
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="mc-ui-btn mc-ui-preset-apply"
                data-part="apply"
                aria-pressed={preset.id === current}
                aria-label={t('colorPreset.apply', { name: preset.name })}
                onClick={() =>
                  edit('colorPresets/apply', () => void ui.colorPresets.apply(preset.id))
                }
              >
                <span
                  className="mc-ui-preset-swatch"
                  data-theme={preset.theme}
                  aria-hidden="true"
                />
                <span className="mc-ui-menu-label" dir="auto">
                  {preset.name}
                </span>
                {preset.id === current ? (
                  <span className="mc-ui-hint">{t('colorPreset.current')}</span>
                ) : null}
              </button>
            )}
            {preset.builtIn ? (
              <span className="mc-ui-hint">{t('colorPreset.builtIn')}</span>
            ) : renaming === preset.id ? null : (
              <>
                <button
                  type="button"
                  className="mc-ui-btn"
                  aria-label={t('colorPreset.renameNamed', { name: preset.name })}
                  data-part="rename"
                  title={t('colorPreset.rename')}
                  onClick={() => {
                    setDraft(preset.name);
                    setRenaming(preset.id);
                  }}
                >
                  <Icon name="pencil" />
                </button>
                <button
                  type="button"
                  className="mc-ui-btn"
                  aria-label={t('colorPreset.deleteNamed', { name: preset.name })}
                  title={t('colorPreset.delete')}
                  onClick={() => {
                    // Focus goes to the preset above (there is always one: the built-in ones come first).
                    const above = all[all.findIndex((p) => p.id === preset.id) - 1];
                    edit('colorPresets/delete', () => void ui.colorPresets.remove(preset.id));
                    if (above) setFocusTo({ id: above.id, part: 'apply' });
                    setMessage(t('colorPreset.deleted', { name: preset.name }));
                  }}
                >
                  <Icon name="trash" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="mc-ui-preset-save">
        <label htmlFor={`${id}-n`} className="mc-ui-row-label">
          {t('colorPreset.saveAs')}
        </label>
        <input
          id={`${id}-n`}
          className="mc-ui-field"
          dir="auto"
          maxLength={MAX_PRESET_NAME}
          value={name}
          disabled={full}
          aria-describedby={full ? `${id}-f` : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            }
          }}
        />
        <button type="button" className="mc-ui-btn" disabled={full || !name.trim()} onClick={save}>
          {t('colorPreset.save')}
        </button>
      </div>
      {full ? (
        <p id={`${id}-f`} className="mc-ui-hint">
          {t('colorPreset.full', { count: ui.i18n.formatNumber(MAX_COLOR_PRESETS) })}
        </p>
      ) : null}
      <div className="mc-ui-preset-files">
        <button
          type="button"
          className="mc-ui-btn"
          disabled={saved.length === 0}
          onClick={() =>
            downloadFile(
              'color-presets.json',
              new Blob([ui.colorPresets.exportJson()], { type: 'application/json' }),
              ui.capabilities,
            )
          }
        >
          <Icon name="download" />
          {t('colorPreset.export')}
        </button>
        <button type="button" className="mc-ui-btn" onClick={() => file.current?.click()}>
          <Icon name="folder" />
          {t('colorPreset.import')}
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label={t('colorPreset.import')}
          onChange={async (e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            let text: string;
            try {
              text = await readFileText(chosen, MAX_PRESET_JSON);
            } catch {
              setMessage(t('colorPreset.importError'));
              return;
            }
            edit('colorPresets/import', () => {
              try {
                const result = ui.colorPresets.importJson(text);
                const added = t('colorPreset.imported', {
                  count: ui.i18n.formatNumber(result.added.length),
                });
                setMessage(
                  result.skipped
                    ? `${added} ${t('colorPreset.skipped', { count: ui.i18n.formatNumber(result.skipped) })}`
                    : added,
                );
              } catch {
                setMessage(t('colorPreset.importError'));
              }
            });
          }}
        />
      </div>
      <p className="mc-ui-hint" role="status" aria-live="polite">
        {message ?? ''}
      </p>
    </div>
  );
}
