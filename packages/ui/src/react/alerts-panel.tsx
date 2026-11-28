import { useEffect, useId, useState } from 'react';
import { formatPrice, formatTime, mainSeries } from '../builtins/helpers.js';
import { ALERT_CONDITIONS } from '../alerts.js';
import type { AlertCondition, AlertFilter, ChartAlert } from '../alerts.js';
import type { ChartUi } from '../chart-ui.js';
import { parseLocalNumber } from '../util.js';
import { useUiVersion } from './hooks.js';
import { Icon } from './icon.js';

interface Draft {
  readonly id: string;
  readonly price: string;
  readonly condition: AlertCondition;
  readonly message: string;
}

/**
 * The Alerts panel of the `alertsManager()` feature: the application's alerts with their status, filtered by
 * all / active / triggered, with edit, pause/resume and remove (after a confirmation). Application texts are
 * shown as plain text.
 */
export function AlertsPanel({ ui }: { ui: ChartUi }) {
  useUiVersion(ui);
  const manager = ui.alerts!;
  const [, setTick] = useState(0);
  useEffect(() => manager.on('change', () => setTick((n) => n + 1)), [manager]);
  const t = ui.i18n.t.bind(ui.i18n);
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formId = useId();
  const context = ui.context();
  const series = mainSeries(context);
  const price = (value: number) => formatPrice(context, value, series);

  if (!manager.available)
    return (
      <div className="mc-ui-side-panel" role="region" aria-label={t('alerts.title')}>
        <h3 className="mc-ui-h">{t('alerts.title')}</h3>
        <p className="mc-ui-hint">{t('alerts.unavailable')}</p>
      </div>
    );

  const counts = manager.counts();
  const alerts = manager.list(filter);

  const save = async () => {
    if (!draft) return;
    const value = parseLocalNumber(draft.price);
    if (!Number.isFinite(value)) {
      setError(t('alerts.invalidPrice'));
      return;
    }
    const problem = await manager.update(draft.id, {
      price: value,
      condition: draft.condition,
      message: draft.message,
    });
    if (problem) setError(t(problem));
    else {
      setDraft(null);
      setError(null);
    }
  };

  const row = (a: ChartAlert) => {
    const editing = draft?.id === a.id;
    const label = `${t(`alerts.condition.${a.condition}`)} ${price(a.price)}`;
    return (
      <li key={a.id} className="mc-ui-alert" data-status={a.status}>
        <div className="mc-ui-alert-main">
          <span className="mc-ui-menu-label" title={label}>
            {label}
          </span>
          <span className="mc-ui-badge" data-status={a.status}>
            {t(`alerts.status.${a.status}`)}
          </span>
        </div>
        {a.message ? <div className="mc-ui-alert-message">{a.message}</div> : null}
        {a.status === 'triggered' && a.triggeredAt ? (
          <div className="mc-ui-hint">
            {t('alerts.triggeredAt', { time: formatTime(context, a.triggeredAt) })}
          </div>
        ) : null}
        {editing ? (
          <form
            className="mc-ui-alert-form"
            aria-label={t('alerts.edit')}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor={`${formId}-price`}>{t('alerts.price')}</label>
            <input
              id={`${formId}-price`}
              className="mc-ui-field"
              inputMode="decimal"
              value={draft.price}
              aria-invalid={error ? true : undefined}
              onChange={(e) => setDraft({ ...draft, price: e.target.value })}
            />
            <label htmlFor={`${formId}-condition`}>{t('alerts.condition')}</label>
            <select
              id={`${formId}-condition`}
              className="mc-ui-field"
              value={draft.condition}
              onChange={(e) => setDraft({ ...draft, condition: e.target.value as AlertCondition })}
            >
              {ALERT_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {t(`alerts.condition.${c}`)}
                </option>
              ))}
            </select>
            <label htmlFor={`${formId}-message`}>{t('alerts.message')}</label>
            <input
              id={`${formId}-message`}
              className="mc-ui-field"
              maxLength={200}
              value={draft.message}
              onChange={(e) => setDraft({ ...draft, message: e.target.value })}
            />
            {error ? (
              <div className="mc-ui-error" role="alert">
                {error}
              </div>
            ) : null}
            <div className="mc-ui-alert-actions">
              <button type="submit" className="mc-ui-btn mc-ui-primary">
                {t('alerts.save')}
              </button>
              <button
                type="button"
                className="mc-ui-btn"
                onClick={() => {
                  setDraft(null);
                  setError(null);
                }}
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        ) : confirming === a.id ? (
          <div className="mc-ui-alert-actions" role="group" aria-label={t('alerts.removeConfirm')}>
            <span>{t('alerts.removeConfirm')}</span>
            <button
              type="button"
              className="mc-ui-btn mc-ui-danger"
              onClick={() => {
                setConfirming(null);
                void manager.remove(a.id);
              }}
            >
              {t('alerts.remove')}
            </button>
            <button type="button" className="mc-ui-btn" onClick={() => setConfirming(null)}>
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="mc-ui-alert-actions">
            {manager.canEdit ? (
              <>
                <button
                  type="button"
                  className="mc-ui-btn"
                  aria-label={`${t('alerts.edit')}: ${label}`}
                  title={t('alerts.edit')}
                  onClick={() => {
                    setError(null);
                    setDraft({
                      id: a.id,
                      price: String(a.price),
                      condition: a.condition,
                      message: a.message ?? '',
                    });
                  }}
                >
                  <Icon name="edit" />
                </button>
                {a.status === 'active' ? (
                  <button
                    type="button"
                    className="mc-ui-btn"
                    aria-label={`${t('alerts.pause')}: ${label}`}
                    title={t('alerts.pause')}
                    onClick={() => void manager.pause(a.id)}
                  >
                    <Icon name="eye" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mc-ui-btn"
                    aria-label={`${t('alerts.resume')}: ${label}`}
                    title={t('alerts.resume')}
                    onClick={() => void manager.resume(a.id)}
                  >
                    <Icon name="bell" />
                  </button>
                )}
              </>
            ) : null}
            {manager.canRemove ? (
              <button
                type="button"
                className="mc-ui-btn"
                aria-label={`${t('alerts.remove')}: ${label}`}
                title={t('alerts.remove')}
                onClick={() => setConfirming(a.id)}
              >
                <Icon name="trash" />
              </button>
            ) : null}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="mc-ui-side-panel" role="region" aria-label={t('alerts.title')}>
      <h3 className="mc-ui-h">{t('alerts.title')}</h3>
      <div className="mc-ui-alert-filters" role="tablist" aria-label={t('alerts.title')}>
        {(['all', 'active', 'triggered'] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className="mc-ui-btn"
            onClick={() => setFilter(f)}
          >
            {t(`alerts.filter.${f}`)} ({counts[f]})
          </button>
        ))}
      </div>
      <ul className="mc-ui-list" role="tabpanel">
        {alerts.length ? alerts.map(row) : <li className="mc-ui-hint">{t('alerts.empty')}</li>}
      </ul>
    </div>
  );
}
