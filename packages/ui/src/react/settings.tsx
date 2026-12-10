import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { ChartUi } from '../chart-ui.js';
import type { SettingsSession } from '../settings.js';
import { Dialog } from './dialog.js';
import { useThemeName, useUiVersion } from './hooks.js';
import type { SettingsCategory } from './settings-panel.js';

// The settings UI is the largest part of the interface and rarely opened: load it on demand.
const SettingsPanel = lazy(() => import('./settings-panel.js'));
const SettingsFooter = lazy(() =>
  import('./settings-panel.js').then((m) => ({ default: m.SettingsFooter })),
);

export interface ChartSettingsProps {
  readonly ui: ChartUi | null;
  readonly open: boolean;
  /** Called after OK, Cancel, Escape or the close button (the changes are already kept or undone). */
  readonly onClose: () => void;
  readonly category?: SettingsCategory | (string & {});
}

const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    (target instanceof HTMLInputElement &&
      !['checkbox', 'radio', 'button', 'range', 'color'].includes(target.type)) ||
    target instanceof HTMLTextAreaElement);

/**
 * Settings dialog: sections at the side (with search), every change shown on the chart at once. OK keeps the
 * changes and saves them; Cancel, Escape and the close button bring back everything as it was when the dialog
 * opened. Undo and redo inside the dialog; "Reset this section", "Restore defaults", export and import. When the
 * preferences have a `parent` store, the user chooses between this chart and the defaults for new charts.
 * Closing it by setting `open` to false keeps the changes.
 */
export function ChartSettings({
  ui,
  open,
  onClose,
  category: initial = 'general',
}: ChartSettingsProps) {
  useUiVersion(ui);
  const theme = useThemeName(ui);
  const [category, setCategory] = useState<SettingsCategory | (string & {})>(initial);
  const [lastInitial, setLastInitial] = useState(initial);
  const [query, setQuery] = useState('');
  const session = useRef<SettingsSession | null>(null);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    setCategory(initial);
  }
  useEffect(() => {
    if (!ui || !open) return;
    const started = ui.settings.begin();
    session.current = started;
    setQuery('');
    // Closed by the application (open → false) or unmounted: the changes are kept, as before sessions.
    return () => {
      started.commit();
      session.current = null;
    };
  }, [ui, open]);
  if (!ui) return null;
  const close = (keep: boolean): void => {
    const s = session.current ?? ui.settings.session;
    if (keep) s?.commit();
    else s?.cancel();
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={() => close(false)}
      title={ui.i18n.t('settings.title')}
      direction={ui.direction}
      lang={ui.i18n.locale}
      theme={theme}
      closeLabel={ui.i18n.t('common.close')}
      closeOnBackdrop={false}
      onKeyDown={(e) => {
        const s = ui.settings.session;
        if (!s || !(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return;
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) s.undo();
        else if ((key === 'z' && e.shiftKey) || key === 'y') s.redo();
        else return;
        e.preventDefault();
      }}
      footer={
        <Suspense fallback={null}>
          <SettingsFooter
            ui={ui}
            category={category}
            query={query}
            onOk={() => close(true)}
            onCancel={() => close(false)}
          />
        </Suspense>
      }
    >
      <Suspense fallback={<div className="mc-ui-panel" aria-busy="true" />}>
        <SettingsPanel
          ui={ui}
          category={category}
          onCategory={setCategory}
          query={query}
          onQuery={setQuery}
        />
      </Suspense>
    </Dialog>
  );
}
